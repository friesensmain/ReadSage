"""Static repository analysis.

Never executes repository code. Produces a JSON-serialisable profile that
drives the skill engine, documentation generation, verification and auditing.
"""

from __future__ import annotations

import json
import re
import tomllib
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import yaml

from app.core.security import detect_prompt_injection, redact_secrets, scan_secrets
from app.repository.constants import (
    LANGUAGE_COLORS,
    TEST_DIR_NAMES,
    language_for,
)
from app.repository.importer import is_probably_binary, walk_repository

MAX_PARSE_BYTES = 300_000

# --------------------------------------------------------------------------
# Framework knowledge base (name -> dependency signals / config files)
# --------------------------------------------------------------------------

_PY_FRAMEWORKS: dict[str, tuple[str, ...]] = {
    "FastAPI": ("fastapi",),
    "Flask": ("flask",),
    "Django": ("django",),
    "Starlette": ("starlette",),
    "Tornado": ("tornado",),
    "PyTorch": ("torch",),
    "TensorFlow": ("tensorflow",),
    "SQLAlchemy": ("sqlalchemy",),
    "Pydantic": ("pydantic",),
    "Celery": ("celery",),
    "Click": ("click",),
    "Typer": ("typer",),
    "Pytest": ("pytest",),
    "Streamlit": ("streamlit",),
    "LangChain": ("langchain", "langchain-core"),
}

_JS_FRAMEWORKS: dict[str, tuple[str, ...]] = {
    "React": ("react",),
    "Next.js": ("next",),
    "Vue": ("vue",),
    "Nuxt": ("nuxt",),
    "Angular": ("@angular/core",),
    "Svelte": ("svelte",),
    "Express": ("express",),
    "NestJS": ("@nestjs/core",),
    "Fastify": ("fastify",),
    "Koa": ("koa",),
    "Hono": ("hono",),
    "React Native": ("react-native",),
    "Expo": ("expo",),
    "Electron": ("electron",),
    "Vite": ("vite",),
    "Tailwind CSS": ("tailwindcss",),
    "Prisma": ("prisma", "@prisma/client"),
    "Drizzle ORM": ("drizzle-orm",),
    "Mongoose": ("mongoose",),
    "GraphQL": ("graphql", "@apollo/server"),
    "Vitest": ("vitest",),
    "Jest": ("jest",),
    "Playwright": ("@playwright/test", "playwright"),
    "TypeScript": ("typescript",),
    "Solid": ("solid-js",),
    "Astro": ("astro",),
    "Turborepo": ("turbo",),
    "Storybook": ("storybook",),
    "ESLint": ("eslint",),
}

_OTHER_FRAMEWORKS: dict[str, tuple[str, tuple[str, ...]]] = {
    # name: (ecosystem, dependency keys)
    "Spring Boot": ("java", ("spring-boot", "spring-boot-starter", "org.springframework.boot")),
    "Spring": ("java", ("spring-core", "spring-webmvc", "org.springframework")),
    "Quarkus": ("java", ("quarkus",)),
    "Micronaut": ("java", ("micronaut",)),
    "JUnit": ("java", ("junit", "org.junit")),
    "Ktor": ("kotlin", ("ktor",)),
    "Android SDK": ("kotlin", ("android", "appcompat", "androidx")),
    "Compose Multiplatform": ("kotlin", ("compose",)),
    "Actix Web": ("rust", ("actix-web",)),
    "Axum": ("rust", ("axum",)),
    "Rocket": ("rust", ("rocket",)),
    "Tokio": ("rust", ("tokio",)),
    "Serde": ("rust", ("serde",)),
    "Clap": ("rust", ("clap",)),
    "Gin": ("go", ("github.com/gin-gonic/gin",)),
    "Echo": ("go", ("github.com/labstack/echo",)),
    "Fiber": ("go", ("github.com/gofiber/fiber",)),
    "Chi": ("go", ("github.com/go-chi/chi",)),
    "Cobra": ("go", ("github.com/spf13/cobra",)),
    "Laravel": ("php", ("laravel/framework",)),
    "Symfony": ("php", ("symfony/",)),
    "Rails": ("ruby", ("rails",)),
    "Sinatra": ("ruby", ("sinatra",)),
    "Flutter": ("dart", ("flutter",)),
    "ASP.NET Core": ("dotnet", ("Microsoft.AspNetCore", "Microsoft.NET.Sdk.Web")),
    "Entity Framework Core": ("dotnet", ("Microsoft.EntityFrameworkCore",)),
    "xUnit": ("dotnet", ("xunit",)),
    "Qt": ("cpp", ("Qt", "Qt5", "Qt6")),
}

_API_HINTS = {"fastapi", "flask", "django", "express", "nestjs", "fastify", "koa", "hono", "spring boot", "gin", "echo", "fiber", "chi", "rails", "laravel", "sinatra", "actix web", "axum", "rocket", "asp.net core", "ktor", "starlette"}

_MANIFEST_NAMES = {
    "package.json", "pyproject.toml", "setup.py", "setup.cfg", "requirements.txt",
    "requirements-dev.txt", "Pipfile", "Cargo.toml", "go.mod", "pom.xml",
    "build.gradle", "build.gradle.kts", "composer.json", "Gemfile", "pubspec.yaml",
    "Package.swift", "Makefile", "CMakeLists.txt", "*.csproj",
}

_CONFIG_NAMES = {
    "tsconfig.json", "vite.config.ts", "vite.config.js", "next.config.js", "next.config.mjs",
    "next.config.ts", "webpack.config.js", "tailwind.config.js", "tailwind.config.ts",
    "postcss.config.js", "eslint.config.js", ".eslintrc.json", ".prettierrc", "prettier.config.js",
    "jest.config.js", "vitest.config.ts", "playwright.config.ts", "babel.config.js",
    "turbo.json", "nx.json", "pnpm-workspace.yaml", "lerna.json", "drizzle.config.ts",
    "prisma/schema.prisma", "alembic.ini", "pytest.ini", "tox.ini", "ruff.toml", "mypy.ini",
    "setuptools.cfg", "vercel.json", "netlify.toml", "fly.toml", "render.yaml", "Procfile",
    "app.yaml", "railway.json", "serverless.yml", "docker-compose.yml", "docker-compose.yaml",
    "compose.yml", "compose.yaml", "Dockerfile", "Makefile", "justfile", "Taskfile.yml",
    "openapi.yaml", "openapi.yml", "openapi.json", "swagger.yaml", "swagger.json",
}

_DOC_FILES = {
    "contributing.md", "changelog.md", "security.md", "code_of_conduct.md",
    "code-of-conduct.md", "authors.md", "hacking.md", "development.md",
}

_DEPLOY_FILES = {
    "vercel.json", "netlify.toml", "fly.toml", "render.yaml", "app.yaml", "railway.json",
    "Procfile", "serverless.yml", "kubernetes", "k8s", "helm", "charts", "terraform",
    "docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml", "Dockerfile",
}


def _read(root: Path, rel: str, max_bytes: int = MAX_PARSE_BYTES) -> str | None:
    path = root / rel
    try:
        if not path.is_file() or path.stat().st_size > max_bytes:
            return None
        raw = path.read_bytes()
    except OSError:
        return None
    if is_probably_binary(raw):
        return None
    return raw.decode("utf-8", errors="replace")


def _rel_paths(files: list[tuple[str, Path, int]]) -> list[str]:
    return [rel for rel, _, _ in files]


# --------------------------------------------------------------------------
# Manifest parsers
# --------------------------------------------------------------------------


def _parse_package_json(text: str, rel: str) -> dict[str, Any] | None:
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    deps = data.get("dependencies") or {}
    dev_deps = data.get("devDependencies") or {}
    peer = data.get("peerDependencies") or {}
    return {
        "path": rel,
        "kind": "npm",
        "name": data.get("name"),
        "description": data.get("description"),
        "version": data.get("version"),
        "license": data.get("license"),
        "scripts": data.get("scripts") or {},
        "dependencies": {**deps, **peer},
        "dev_dependencies": dev_deps,
        "package_manager": data.get("packageManager"),
        "engines": data.get("engines") or {},
        "bin": data.get("bin"),
        "main": data.get("main"),
        "private": bool(data.get("private")),
    }


def _parse_pyproject(text: str, rel: str) -> dict[str, Any] | None:
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError:
        return None
    project = data.get("project") or {}
    poetry = (data.get("tool") or {}).get("poetry") or {}
    deps: dict[str, str] = {}
    for item in project.get("dependencies") or []:
        m = re.match(r"^\s*([A-Za-z0-9_.\-\[\]]+)", str(item))
        if m:
            deps[m.group(1)] = str(item)
    for name, spec in ((poetry.get("dependencies") or {}).items()):
        if name.lower() == "python":
            continue
        deps[name] = str(spec)
    dev_deps: dict[str, str] = {}
    for group in (project.get("optional-dependencies") or {}).values():
        for item in group or []:
            m = re.match(r"^\s*([A-Za-z0-9_.\-\[\]]+)", str(item))
            if m:
                dev_deps[m.group(1)] = str(item)
    for name, spec in ((poetry.get("dev-dependencies") or {}).items()):
        dev_deps[name] = str(spec)
    for group in ((data.get("tool") or {}).get("poetry", {}).get("group") or {}).values():
        for name, spec in (group.get("dependencies") or {}).items():
            dev_deps[name] = str(spec)
    return {
        "path": rel,
        "kind": "pyproject",
        "name": project.get("name") or poetry.get("name"),
        "description": project.get("description") or poetry.get("description"),
        "version": project.get("version") or poetry.get("version"),
        "license": (project.get("license") or {}).get("text") if isinstance(project.get("license"), dict) else project.get("license") or poetry.get("license"),
        "scripts": project.get("scripts") or poetry.get("scripts") or {},
        "dependencies": deps,
        "dev_dependencies": dev_deps,
        "requires_python": project.get("requires-python") or poetry.get("dependencies", {}).get("python"),
        "build_backend": ((data.get("build-system") or {}).get("build-backend")),
    }


def _parse_requirements(text: str, rel: str) -> dict[str, Any]:
    deps: dict[str, str] = {}
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if not line or line.startswith("-"):
            continue
        m = re.match(r"^([A-Za-z0-9_.\-]+)(\[[^\]]+\])?\s*(.*)$", line)
        if m:
            deps[m.group(1)] = (m.group(3) or "").strip() or "*"
    return {"path": rel, "kind": "requirements", "dependencies": deps, "dev_dependencies": {}}


def _parse_cargo(text: str, rel: str) -> dict[str, Any] | None:
    try:
        data = tomllib.loads(text)
    except tomllib.TOMLDecodeError:
        return None
    pkg = data.get("package") or {}
    return {
        "path": rel,
        "kind": "cargo",
        "name": pkg.get("name"),
        "description": pkg.get("description"),
        "version": pkg.get("version"),
        "license": pkg.get("license"),
        "scripts": {},
        "dependencies": data.get("dependencies") or {},
        "dev_dependencies": data.get("dev-dependencies") or {},
        "bin": data.get("bin"),
        "workspace": data.get("workspace"),
    }


def _parse_go_mod(text: str, rel: str) -> dict[str, Any]:
    module = None
    deps: dict[str, str] = {}
    in_require = False
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("module "):
            module = stripped.split(None, 1)[1]
        elif stripped.startswith("require ("):
            in_require = True
        elif stripped == ")":
            in_require = False
        elif in_require:
            parts = stripped.split()
            if len(parts) >= 2:
                deps[parts[0]] = parts[1]
        elif stripped.startswith("require "):
            parts = stripped.split()
            if len(parts) >= 3:
                deps[parts[1]] = parts[2]
    return {"path": rel, "kind": "gomod", "name": module, "dependencies": deps, "dev_dependencies": {}}


def _parse_pom(text: str, rel: str) -> dict[str, Any]:
    deps: dict[str, str] = {}
    artifact = None
    description = None
    try:
        root = ET.fromstring(text)
        ns = ""
        if root.tag.startswith("{"):
            ns = root.tag.split("}")[0] + "}"
        if root.find(f"{ns}artifactId") is not None:
            artifact = root.findtext(f"{ns}artifactId")
        description = root.findtext(f"{ns}description")
        for dep in root.iter(f"{ns}dependency"):
            gid = dep.findtext(f"{ns}groupId") or ""
            aid = dep.findtext(f"{ns}artifactId") or ""
            ver = dep.findtext(f"{ns}version") or ""
            if aid:
                deps[f"{gid}:{aid}" if gid else aid] = ver
    except ET.ParseError:
        pass
    return {"path": rel, "kind": "maven", "name": artifact, "description": description, "dependencies": deps, "dev_dependencies": {}}


def _parse_composer(text: str, rel: str) -> dict[str, Any] | None:
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        return None
    return {
        "path": rel, "kind": "composer", "name": data.get("name"), "description": data.get("description"),
        "license": data.get("license"), "scripts": data.get("scripts") or {},
        "dependencies": data.get("require") or {}, "dev_dependencies": data.get("require-dev") or {},
    }


def _parse_gemfile(text: str, rel: str) -> dict[str, Any]:
    deps: dict[str, str] = {}
    for m in re.finditer(r"^\s*gem\s+['\"]([^'\"]+)['\"](?:\s*,\s*['\"]([^'\"]+)['\"])?", text, re.M):
        deps[m.group(1)] = m.group(2) or "*"
    return {"path": rel, "kind": "bundler", "dependencies": deps, "dev_dependencies": {}}


def _parse_pubspec(text: str, rel: str) -> dict[str, Any] | None:
    try:
        data = yaml.safe_load(text) or {}
    except yaml.YAMLError:
        return None
    if not isinstance(data, dict):
        return None
    return {
        "path": rel, "kind": "pub", "name": data.get("name"), "description": data.get("description"),
        "version": data.get("version"),
        "dependencies": data.get("dependencies") or {}, "dev_dependencies": data.get("dev_dependencies") or {},
    }


def _parse_setup_py(text: str, rel: str) -> dict[str, Any]:
    name = re.search(r"name\s*=\s*['\"]([^'\"]+)['\"]", text)
    desc = re.search(r"description\s*=\s*['\"]([^'\"]+)['\"]", text)
    install_requires = re.search(r"install_requires\s*=\s*\[([^\]]*)\]", text, re.S)
    deps: dict[str, str] = {}
    if install_requires:
        for item in re.findall(r"['\"]([^'\"]+)['\"]", install_requires.group(1)):
            m = re.match(r"^([A-Za-z0-9_.\-]+)", item)
            if m:
                deps[m.group(1)] = item
    return {"path": rel, "kind": "setup.py", "name": name.group(1) if name else None, "description": desc.group(1) if desc else None, "dependencies": deps, "dev_dependencies": {}}


# --------------------------------------------------------------------------
# Detection helpers
# --------------------------------------------------------------------------


def _detect_frameworks(manifests: list[dict[str, Any]], all_dep_names: set[str], files: list[str]) -> list[dict[str, Any]]:
    found: dict[str, dict[str, Any]] = {}

    def add(name: str, category: str, evidence: str) -> None:
        if name not in found:
            found[name] = {"name": name, "category": category, "evidence": evidence}

    lower_deps = {d.lower() for d in all_dep_names}
    for name, signals in _PY_FRAMEWORKS.items():
        for signal in signals:
            if signal in lower_deps:
                add(name, "python", f"dependency '{signal}'")
    for name, signals in _JS_FRAMEWORKS.items():
        for signal in signals:
            if signal in lower_deps:
                add(name, "javascript", f"dependency '{signal}'")
    for name, (category, signals) in _OTHER_FRAMEWORKS.items():
        for signal in signals:
            if any(signal.lower() in d for d in lower_deps):
                add(name, category, f"dependency '{signal}'")
                break

    # File-based signals
    fset = set(files)
    if any(f.endswith(".csproj") for f in files):
        add(".NET", "dotnet", "*.csproj project file")
    if "Package.swift" in fset:
        add("Swift Package Manager", "swift", "Package.swift")
    if "next.config.js" in fset or "next.config.mjs" in fset or "next.config.ts" in fset:
        add("Next.js", "javascript", "next.config.*")
    if "vite.config.ts" in fset or "vite.config.js" in fset:
        add("Vite", "tooling", "vite.config.*")
    if "manage.py" in fset:
        add("Django", "python", "manage.py")
    if "tailwind.config.js" in fset or "tailwind.config.ts" in fset:
        add("Tailwind CSS", "javascript", "tailwind.config.*")
    if "prisma/schema.prisma" in fset:
        add("Prisma", "javascript", "prisma/schema.prisma")
    if "Dockerfile" in fset or any(f.endswith("/Dockerfile") for f in files):
        add("Docker", "tooling", "Dockerfile")
    if "docker-compose.yml" in fset or "docker-compose.yaml" in fset or "compose.yml" in fset:
        add("Docker Compose", "tooling", "docker-compose.yml")
    if any(f.startswith(".github/workflows/") for f in files):
        add("GitHub Actions", "ci", ".github/workflows/")
    return sorted(found.values(), key=lambda x: (x["category"], x["name"].lower()))


def _detect_package_managers(manifests: list[dict[str, Any]], files: list[str], package_json: dict[str, Any] | None) -> list[str]:
    managers: list[str] = []
    kinds = {m["kind"] for m in manifests}
    if package_json or "package.json" in files:
        pm = (package_json or {}).get("package_manager") or ""
        fset = set(files)
        if pm.startswith("pnpm") or "pnpm-lock.yaml" in fset:
            managers.append("pnpm")
        elif pm.startswith("yarn") or "yarn.lock" in fset:
            managers.append("yarn")
        elif pm.startswith("bun") or "bun.lockb" in fset:
            managers.append("bun")
        else:
            managers.append("npm")
    if kinds & {"pyproject", "requirements", "setup.py"}:
        managers.append("pip")
        if any(m["path"].endswith("pyproject.toml") and (m.get("build_backend") or "").startswith("poetry") for m in manifests):
            managers[-1] = "poetry"
        elif "Pipfile" in files:
            managers.append("pipenv")
        elif "uv.lock" in files:
            managers[-1] = "uv"
    if "cargo" in kinds:
        managers.append("cargo")
    if "gomod" in kinds:
        managers.append("go modules")
    if "maven" in kinds:
        managers.append("maven")
    if "build.gradle" in files or "build.gradle.kts" in files:
        managers.append("gradle")
    if "composer" in kinds:
        managers.append("composer")
    if "bundler" in kinds:
        managers.append("bundler")
    if "pub" in kinds:
        managers.append("pub")
    if "Package.swift" in files:
        managers.append("swiftpm")
    if "*.csproj" in files or any(f.endswith(".csproj") for f in files):
        managers.append("nuget")
    return sorted(set(managers))


def _detect_env(root: Path, files: list[str]) -> dict[str, Any]:
    examples = [f for f in files if Path(f).name in {".env.example", ".env.sample", ".env.template", ".env.dist", "env.example"}]
    variables: list[dict[str, Any]] = []
    seen: set[str] = set()
    for ex in examples[:5]:
        text = _read(root, ex) or ""
        for line in text.splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            name = line.split("=", 1)[0].strip()
            if name.lower().startswith("export "):
                name = name[7:].strip()
            if re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", name) and name not in seen:
                seen.add(name)
                value = line.split("=", 1)[1].strip()
                variables.append({"name": name, "source": ex, "required": value == "", "has_example_value": bool(value) and value not in {'""', "''"}})

    referenced: set[str] = set()
    patterns = [
        re.compile(r"os\.environ\.get\(\s*['\"]([A-Z][A-Z0-9_]+)['\"]"),
        re.compile(r"os\.environ\[\s*['\"]([A-Z][A-Z0-9_]+)['\"]\s*\]"),
        re.compile(r"os\.getenv\(\s*['\"]([A-Z][A-Z0-9_]+)['\"]"),
        re.compile(r"process\.env\.([A-Z][A-Z0-9_]+)"),
        re.compile(r"process\.env\[\s*['\"]([A-Z][A-Z0-9_]+)['\"]\s*\]"),
        re.compile(r"import\.meta\.env\.(VITE_[A-Z0-9_]+)"),
        re.compile(r"os\.Getenv\(\s*\"([A-Z][A-Z0-9_]+)\""),
        re.compile(r"System\.getenv\(\s*\"([A-Z][A-Z0-9_]+)\""),
        re.compile(r"env::var\(\s*\"([A-Z][A-Z0-9_]+)\""),
    ]
    for rel, abs_path, size in walk_repository(root):
        if size > 150_000 or language_for(rel) not in {"Python", "JavaScript", "TypeScript", "Go", "Java", "Rust", "C#", "PHP", "Ruby"}:
            continue
        try:
            text = abs_path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for pattern in patterns:
            for match in pattern.finditer(text):
                referenced.add(match.group(1))
        if len(referenced) > 120:
            break
    known = {v["name"] for v in variables}
    undocumented = sorted(referenced - known)
    return {"examples": examples, "variables": variables, "referenced_in_code": sorted(referenced)[:120], "undocumented_in_examples": undocumented[:60]}


def _detect_docker(root: Path, files: list[str]) -> dict[str, Any]:
    dockerfiles = [f for f in files if Path(f).name in {"Dockerfile", "Containerfile"} or Path(f).name.startswith("Dockerfile.") or f.endswith(".Dockerfile")]
    composes = [f for f in files if Path(f).name in {"docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"}]
    services: list[str] = []
    ports: list[str] = []
    images: list[str] = []
    for compose in composes[:3]:
        text = _read(root, compose) or ""
        try:
            data = yaml.safe_load(text) or {}
            if isinstance(data, dict) and isinstance(data.get("services"), dict):
                for svc_name, svc in data["services"].items():
                    services.append(str(svc_name))
                    if isinstance(svc, dict):
                        if svc.get("image"):
                            images.append(str(svc["image"]))
                        for port in svc.get("ports") or []:
                            ports.append(str(port))
        except yaml.YAMLError:
            pass
    for df in dockerfiles[:3]:
        text = _read(root, df) or ""
        for line in text.splitlines():
            m = re.match(r"^\s*EXPOSE\s+(\d+)", line)
            if m:
                ports.append(m.group(1))
        images.extend(re.findall(r"(?m)^\s*FROM\s+([^\s]+)", text)[:3])
    return {
        "dockerfiles": dockerfiles,
        "compose_files": composes,
        "services": sorted(set(services)),
        "exposed_ports": sorted(set(ports)),
        "base_images": sorted(set(images)),
        "has_docker": bool(dockerfiles or composes),
    }


def _detect_ci(root: Path, files: list[str]) -> dict[str, Any]:
    workflows = [f for f in files if f.startswith(".github/workflows/") and f.endswith((".yml", ".yaml"))]
    providers: list[str] = []
    commands: list[str] = []
    if workflows:
        providers.append("GitHub Actions")
    if ".gitlab-ci.yml" in files:
        providers.append("GitLab CI")
    if any(f.startswith(".circleci/") for f in files):
        providers.append("CircleCI")
    if ".travis.yml" in files:
        providers.append("Travis CI")
    if "azure-pipelines.yml" in files:
        providers.append("Azure Pipelines")
    if "Jenkinsfile" in files:
        providers.append("Jenkins")
    for wf in workflows[:10]:
        text = _read(root, wf) or ""
        for m in re.finditer(r"^\s*-?\s*run:\s*(.+)$", text, re.M):
            cmd = m.group(1).strip()
            if len(cmd) >= 2 and cmd[0] == cmd[-1] and cmd[0] in "'\"":
                cmd = cmd[1:-1].strip()
            if cmd and cmd not in commands:
                commands.append(cmd[:160])
    return {"providers": providers, "workflows": workflows, "commands": commands[:40]}


def _detect_tests(root: Path, files: list[str], all_deps: set[str]) -> dict[str, Any]:
    frameworks: list[str] = []
    lower = {d.lower() for d in all_deps}
    if lower & {"pytest", "pytest-asyncio", "pytest-cov"} or any(Path(f).name.startswith("test_") and f.endswith(".py") for f in files) or any(f.endswith("_test.py") for f in files):
        frameworks.append("pytest")
    if "jest" in lower or "ts-jest" in lower:
        frameworks.append("Jest")
    if "vitest" in lower:
        frameworks.append("Vitest")
    if "mocha" in lower:
        frameworks.append("Mocha")
    if "@playwright/test" in lower:
        frameworks.append("Playwright")
    if "cypress" in lower:
        frameworks.append("Cypress")
    if "junit" in lower or "org.junit" in " ".join(lower) or any("org.junit" in d for d in lower):
        frameworks.append("JUnit")
    if "xunit" in lower:
        frameworks.append("xUnit")
    if any(f.endswith("_test.go") for f in files):
        frameworks.append("go test")
    if "rstest" in lower or any(f.endswith("_test.rs") for f in files):
        frameworks.append("cargo test")
    if "phpunit/phpunit" in lower:
        frameworks.append("PHPUnit")
    if "rspec" in lower:
        frameworks.append("RSpec")
    dirs = sorted({f.split("/", 1)[0] for f in files if "/" in f and f.split("/", 1)[0].lower() in TEST_DIR_NAMES})
    nested = sorted({"/".join(f.split("/")[:2]) for f in files if f.count("/") >= 2 and f.split("/")[1].lower() in TEST_DIR_NAMES})
    test_files = [f for f in files if re.search(r"(^|/)(test_[^/]+\.py|[^/]+_test\.(py|go|rs)|[^/]+\.(test|spec)\.(js|jsx|ts|tsx)|[^/]+Tests?\.(java|kt|cs))$", f)]
    return {
        "frameworks": frameworks,
        "directories": sorted(set(dirs + nested)),
        "file_count": len(test_files),
        "sample_files": test_files[:10],
    }


def _detect_license(root: Path, files: list[str]) -> dict[str, Any] | None:
    candidates = [f for f in files if f.count("/") <= 1 and Path(f).name.upper() in {"LICENSE", "LICENSE.MD", "LICENSE.TXT", "LICENCE", "COPYING", "COPYING.MD"}]
    for rel in candidates[:3]:
        text = _read(root, rel, 40_000) or ""
        spdx = None
        name = None
        checks = [
            ("MIT", "MIT License", ("Permission is hereby granted, free of charge",)),
            ("Apache-2.0", "Apache License 2.0", ("Apache License", "Version 2.0")),
            ("GPL-3.0", "GNU General Public License v3.0", ("GNU GENERAL PUBLIC LICENSE", "Version 3")),
            ("GPL-2.0", "GNU General Public License v2.0", ("GNU GENERAL PUBLIC LICENSE", "Version 2")),
            ("LGPL-3.0", "GNU Lesser General Public License v3.0", ("GNU LESSER GENERAL PUBLIC LICENSE", "Version 3")),
            ("AGPL-3.0", "GNU Affero General Public License v3.0", ("GNU AFFERO GENERAL PUBLIC LICENSE", "Version 3")),
            ("BSD-3-Clause", "BSD 3-Clause License", ("Redistribution and use in source and binary forms", "Neither the name")),
            ("BSD-2-Clause", "BSD 2-Clause License", ("Redistribution and use in source and binary forms",)),
            ("MPL-2.0", "Mozilla Public License 2.0", ("Mozilla Public License", "2.0")),
            ("Unlicense", "The Unlicense", ("This is free and unencumbered software released into the public domain",)),
            ("ISC", "ISC License", ("Permission to use, copy, modify, and/or distribute this software",)),
            ("BSL-1.0", "Boost Software License 1.0", ("Boost Software License",)),
        ]
        for spdx_id, full_name, needles in checks:
            if all(n.lower() in text.lower() for n in needles):
                if spdx_id == "BSD-3-Clause" and "Neither the name" not in text:
                    continue
                spdx, name = spdx_id, full_name
                break
        return {"file": rel, "spdx": spdx or "NOASSERTION", "name": name or "Unrecognised license text"}
    return None


def _detect_routes(root: Path, files: list[str]) -> list[dict[str, str]]:
    routes: list[dict[str, str]] = []
    seen: set[tuple[str, str, str]] = set()
    code_files = [f for f in files if growth_lang(f) in {"Python", "JavaScript", "TypeScript", "Java", "Kotlin", "Go", "Rust", "C#", "PHP", "Ruby"}]
    patterns: list[tuple[re.Pattern[str], str, int, int]] = [
        (re.compile(r"@\w+\.(get|post|put|delete|patch|api_route|route)\(\s*['\"]([^'\"]+)['\"]", re.I), "fastapi/flask", 1, 2),
        (re.compile(r"\b(?:app|router|server|fastify)\.(get|post|put|delete|patch|all)\(\s*['\"`]([^'\"`]+)['\"`]", re.I), "express/fastify", 1, 2),
        (re.compile(r"@(Get|Post|Put|Delete|Patch)Mapping\(\s*(?:value\s*=\s*)?['\"]([^'\"]+)['\"]"), "spring", 1, 2),
        (re.compile(r"@(Get|Post|Put|Delete|Patch)\(\s*['\"]([^'\"]*)['\"]\s*\)"), "nestjs", 1, 2),
        (re.compile(r"\.(GET|POST|PUT|DELETE|PATCH|HandleFunc)\(\s*\"([^\"]+)\""), "go", 1, 2),
        (re.compile(r"Route::(get|post|put|delete|patch)\(\s*['\"]([^'\"]+)['\"]", re.I), "laravel", 1, 2),
        (re.compile(r"\[Http(Get|Post|Put|Delete|Patch)\(\s*\"([^\"]*)\""), "aspnet", 1, 2),
        (re.compile(r"\.route\(\s*\"([^\"]+)\"\s*,\s*(get|post|put|delete|patch)\("), "axum", 2, 1),
    ]
    for rel in code_files:
        abs_path = root / rel
        try:
            if abs_path.stat().st_size > 200_000:
                continue
            text = abs_path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for pattern, fw, m_group, p_group in patterns:
            for match in pattern.finditer(text):
                method = match.group(m_group).upper()
                if method in {"ROUTE", "API_ROUTE"}:
                    method = "GET"
                full = match.group(p_group) or "/"
                key = (method, full, rel)
                if key in seen:
                    continue
                seen.add(key)
                routes.append({"method": method, "path": full, "file": rel, "framework": fw})
                if len(routes) >= 250:
                    return routes
    return routes


def growth_lang(path: str) -> str | None:
    return language_for(path)


_ENTRY_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"^\s*if __name__ == ['\"]__main__['\"]", re.M), "python_main_guard"),
    (re.compile(r"\bFastAPI\s*\("), "fastapi_app"),
    (re.compile(r"\bFlask\s*\(\s*__name__"), "flask_app"),
    (re.compile(r"^\s*app\s*=\s*(FastAPI|Flask|Starlette)\s*\(", re.M), "asgi_wsgi_app"),
    (re.compile(r"\buvicorn\.run\s*\("), "uvicorn_run"),
    (re.compile(r"^\s*def main\s*\(.*\)\s*:", re.M), "python_main_function"),
    (re.compile(r"^\s*func main\s*\(\s*\)", re.M), "go_main"),
    (re.compile(r"^\s*(pub\s+)?(async\s+)?fn main\s*\(", re.M), "rust_main"),
    (re.compile(r"\bpublic static void main\s*\("), "java_main"),
    (re.compile(r"\bstatic (async )?(Task|void) Main\s*\("), "csharp_main"),
    (re.compile(r"^\s*void main\s*\(", re.M), "dart_main"),
    (re.compile(r"^#!.*\bnode\b", re.M), "node_shebang"),
    (re.compile(r"\bcreateRoot\s*\(|\bReactDOM\.render\s*\(|\bcreateApp\s*\("), "frontend_bootstrap"),
    (re.compile(r"\bexpress\s*\(\s*\)|\bNestFactory\.create\s*\(|\bfastify\s*\(\s*\)"), "node_server"),
    (re.compile(r"^\s*if __name__ == ['\"]__main__['\"]", re.M), "python_main_guard"),
]


def _detect_entry_points(root: Path, files: list[str], manifests: list[dict[str, Any]]) -> list[str]:
    entries: list[str] = []
    candidates = (
        "main.py", "app.py", "wsgi.py", "asgi.py", "manage.py", "__main__.py",
        "index.js", "index.ts", "server.js", "server.ts", "app.js", "app.ts",
        "src/main.tsx", "src/main.ts", "src/index.tsx", "src/index.ts", "src/App.tsx",
        "src/app.py", "src/main.py", "cmd/main.go", "main.go", "Program.cs", "src/main.rs",
        "src/lib.rs", "lib/main.dart", "main.dart", "index.php", "artisan", "config.ru",
        "bin/cli.js",
    )
    for c in candidates:
        if c in files:
            entries.append(c)
    for manifest in manifests:
        b = manifest.get("bin")
        if isinstance(b, str) and b in files:
            entries.append(b)
        elif isinstance(b, dict):
            entries.extend(v for v in b.values() if isinstance(v, str) and v in files)
    # Content-based detection across source files.
    code_files = [
        f for f in files
        if growth_lang(f) in {"Python", "JavaScript", "TypeScript", "Go", "Rust", "Java", "Kotlin", "C#", "Dart"}
        and not f.startswith(("tests/", "test/", "docs/", "examples/"))
    ]
    for rel in code_files[:250]:
        abs_path = root / rel
        try:
            if abs_path.stat().st_size > 200_000:
                continue
            text = abs_path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for pattern, _kind in _ENTRY_PATTERNS:
            if pattern.search(text):
                entries.append(rel)
                break
    return sorted(dict.fromkeys(entries))[:20]


def _readme_info(root: Path, files: list[str]) -> dict[str, Any] | None:
    readmes = [f for f in files if f.count("/") == 0 and Path(f).name.lower() in {"readme.md", "readme.rst", "readme.txt", "readme"}]
    if not readmes:
        return None
    rel = sorted(readmes, key=lambda r: (not r.lower().endswith(".md"), len(r)))[0]
    text = _read(root, rel, 120_000) or ""
    headings: list[dict[str, Any]] = []
    title = None
    for m in re.finditer(r"^(#{1,4})\s+(.+?)\s*#*\s*$", text, re.M):
        level = len(m.group(1))
        heading = m.group(2).strip()
        headings.append({"level": level, "text": heading})
        if level == 1 and title is None:
            title = heading
    return {
        "path": rel,
        "bytes": len(text.encode("utf-8")),
        "line_count": text.count("\n") + 1 if text else 0,
        "headings": headings[:60],
        "title": title,
        "excerpt": redact_secrets(text)[0][:4000],
        "text": text,
    }


def _detect_apis(root: Path, files: list[str], routes: list[dict[str, str]]) -> dict[str, Any]:
    specs = [f for f in files if Path(f).name.lower() in {"openapi.json", "openapi.yaml", "openapi.yml", "swagger.json", "swagger.yaml", "swagger.yml"} or (f.lower().endswith((".yaml", ".yml", ".json")) and "openapi" in f.lower())][:10]
    spec_info: list[dict[str, Any]] = []
    for spec in specs:
        text = _read(root, spec, 400_000) or ""
        try:
            data = json.loads(text) if spec.endswith(".json") else yaml.safe_load(text)
            if isinstance(data, dict) and ("openapi" in data or "swagger" in data):
                spec_info.append({
                    "path": spec,
                    "title": (data.get("info") or {}).get("title"),
                    "version": (data.get("info") or {}).get("version"),
                    "path_count": len(data.get("paths") or {}),
                })
        except Exception:
            pass
    return {"specs": specs, "spec_info": spec_info, "routes": routes, "detected": bool(routes or specs)}


def _detect_secret_files(root: Path, files: list[str]) -> dict[str, Any]:
    count = 0
    flagged: list[str] = []
    injections: list[dict[str, str]] = []
    for rel, abs_path, size in walk_repository(root):
        if size > 250_000:
            continue
        try:
            text = abs_path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        findings = scan_secrets(text)
        if findings:
            count += len(findings)
            flagged.append(rel)
        if len(injections) < 20:
            hits = detect_prompt_injection(text)
            for hit in hits[:2]:
                injections.append({"path": rel, "pattern": hit})
    return {"redacted_count": count, "files_with_secrets": flagged[:30], "prompt_injection_flags": injections}


def _top_level_summary(files: list[str]) -> list[str]:
    top: dict[str, int] = {}
    for f in files:
        key = f.split("/", 1)[0] if "/" in f else f
        top[key] = top.get(key, 0) + 1
    return [f"{k}{'/' if any(f.startswith(k + '/') for f in files) else ''}" for k in sorted(top, key=lambda k: (-top[k], k.lower()))[:40]]


# --------------------------------------------------------------------------
# Main entry
# --------------------------------------------------------------------------


def analyze_repository(root: Path) -> dict[str, Any]:
    walk = walk_repository(root)
    files = _rel_paths(walk)
    file_set = set(files)
    total_bytes = sum(size for _, _, size in walk)

    # Languages (code only)
    lang_stats: dict[str, dict[str, int]] = {}
    for rel, _, size in walk:
        lang = language_for(rel)
        if not lang or lang in {"Markdown", "JSON", "YAML", "TOML", "XML", "reStructuredText", "Dockerfile", "Makefile"}:
            continue
        stat = lang_stats.setdefault(lang, {"files": 0, "bytes": 0})
        stat["files"] += 1
        stat["bytes"] += size
    code_bytes = sum(s["bytes"] for s in lang_stats.values()) or 1
    languages = [
        {
            "name": name,
            "files": s["files"],
            "bytes": s["bytes"],
            "percentage": round(s["bytes"] * 100 / code_bytes, 1),
            "color": LANGUAGE_COLORS.get(name, "#8b949e"),
        }
        for name, s in sorted(lang_stats.items(), key=lambda kv: -kv[1]["bytes"])
    ]

    # Manifests
    manifests: list[dict[str, Any]] = []
    for rel in files:
        name = Path(rel).name
        if rel.count("/") > 2:
            continue
        if name == "package.json" and rel.count("/") <= 2:
            text = _read(root, rel)
            parsed = _parse_package_json(text, rel) if text else None
            if parsed:
                manifests.append(parsed)
        elif name == "pyproject.toml":
            text = _read(root, rel)
            parsed = _parse_pyproject(text, rel) if text else None
            if parsed:
                manifests.append(parsed)
        elif name.startswith("requirements") and name.endswith(".txt"):
            text = _read(root, rel)
            if text is not None:
                parsed = _parse_requirements(text, rel)
                parsed["kind"] = "requirements-dev" if "dev" in name or "test" in name else "requirements"
                manifests.append(parsed)
        elif name == "setup.py":
            text = _read(root, rel)
            if text:
                manifests.append(_parse_setup_py(text, rel))
        elif name == "Cargo.toml":
            text = _read(root, rel)
            parsed = _parse_cargo(text, rel) if text else None
            if parsed:
                manifests.append(parsed)
        elif name == "go.mod":
            text = _read(root, rel)
            if text is not None:
                manifests.append(_parse_go_mod(text, rel))
        elif name == "pom.xml":
            text = _read(root, rel)
            if text:
                manifests.append(_parse_pom(text, rel))
        elif name in {"build.gradle", "build.gradle.kts"}:
            text = _read(root, rel) or ""
            deps = {m.group(1): m.group(2) for m in re.finditer(r"['\"]([A-Za-z0-9_.\-]+:[A-Za-z0-9_.\-]+):([^'\"]+)['\"]", text)}
            manifests.append({"path": rel, "kind": "gradle", "dependencies": deps, "dev_dependencies": {}})
        elif name == "composer.json":
            text = _read(root, rel)
            parsed = _parse_composer(text, rel) if text else None
            if parsed:
                manifests.append(parsed)
        elif name == "Gemfile":
            text = _read(root, rel)
            if text is not None:
                manifests.append(_parse_gemfile(text, rel))
        elif name == "pubspec.yaml":
            text = _read(root, rel)
            parsed = _parse_pubspec(text, rel) if text else None
            if parsed:
                manifests.append(parsed)

    package_json = next((m for m in manifests if m["kind"] == "npm" and m["path"] == "package.json"), None)
    if package_json is None:
        package_json = next((m for m in manifests if m["kind"] == "npm" and m["path"].endswith("package.json")), None)

    all_deps: dict[str, str] = {}
    dev_deps: dict[str, str] = {}
    for m in manifests:
        for k, v in (m.get("dependencies") or {}).items():
            all_deps.setdefault(str(k), str(v))
        for k, v in (m.get("dev_dependencies") or {}).items():
            dev_deps.setdefault(str(k), str(v))
    dependency_names = set(all_deps) | set(dev_deps)

    frameworks = _detect_frameworks(manifests, dependency_names, files)
    has_nested_packages = any(m["kind"] == "npm" and m["path"] != "package.json" for m in manifests)
    if has_nested_packages and "workspaces" in (_read(root, "package.json") or ""):
        frameworks.append({"name": "npm Workspaces", "category": "tooling", "evidence": "package.json workspaces"})

    package_managers = _detect_package_managers(manifests, files, package_json)
    build_tools: list[str] = []
    if package_json:
        script_blob = " ".join((package_json.get("scripts") or {}).values())
        for tool, signal in [("Vite", "vite"), ("Webpack", "webpack"), ("Next.js", "next"), ("tsup", "tsup"), ("esbuild", "esbuild"), ("Rollup", "rollup"), ("tsc", "tsc"), ("Babel", "babel")]:
            if signal in script_blob or any(Path(f).name.startswith(tool.lower() + ".config") for f in files):
                build_tools.append(tool)
    for m in manifests:
        if m.get("build_backend"):
            build_tools.append(str(m["build_backend"]).split(".")[0])
    if "Makefile" in file_set:
        build_tools.append("Make")
    if "CMakeLists.txt" in file_set:
        build_tools.append("CMake")
    if "build.gradle" in file_set or "build.gradle.kts" in file_set:
        build_tools.append("Gradle")
    if "pom.xml" in file_set:
        build_tools.append("Maven")
    build_tools = sorted(set(build_tools))

    # Scripts
    scripts: dict[str, Any] = {}
    if package_json:
        scripts["npm"] = package_json.get("scripts") or {}
    for m in manifests:
        if m["kind"] == "pyproject" and m.get("scripts"):
            scripts["python_console"] = list(m["scripts"].keys())
    makefile = _read(root, "Makefile") if "Makefile" in file_set else None
    if makefile:
        scripts["make"] = re.findall(r"^([A-Za-z0-9_\-]+):(?!=)", makefile, re.M)[:40]

    entry_points = _detect_entry_points(root, files, manifests)
    config_files = sorted(
        f for f in files
        if f.count("/") <= 2 and (Path(f).name in _CONFIG_NAMES or Path(f).name in _MANIFEST_NAMES or f.endswith(".csproj") or Path(f).name.startswith("Dockerfile"))
    )[:60]

    docker = _detect_docker(root, files)
    ci = _detect_ci(root, files)
    tests = _detect_tests(root, files, dependency_names)
    env = _detect_env(root, files)
    license_info = _detect_license(root, files)
    routes = _detect_routes(root, files)
    api = _detect_apis(root, files, routes)
    readme = _readme_info(root, files)

    doc_files: list[dict[str, Any]] = []
    for f in files:
        name = Path(f).name.lower()
        if name in _DOC_FILES or name == "license" or f.startswith("docs/") and f.endswith((".md", ".mdx", ".rst")) or (readme and f == readme["path"]):
            kind = name.replace(".md", "") if name in _DOC_FILES else ("license" if f == (license_info or {}).get("file") else ("readme" if readme and f == readme["path"] else "docs"))
            doc_files.append({"path": f, "kind": kind})
    doc_files = doc_files[:60]

    contribution_files = [f for f in files if Path(f).name.lower() in {"contributing.md", "contributing.rst", "hacking.md", ".github/contributing.md"}]
    security_files = [f for f in files if Path(f).name.lower() in {"security.md", ".github/security.md"}]
    deployment = sorted(f for f in files if f.count("/") <= 1 and (Path(f).name in _DEPLOY_FILES or f.startswith(("k8s/", "helm/", "charts/", "terraform/"))))[:30]
    changelog = [f for f in files if Path(f).name.lower() in {"changelog.md", "changes.md", "history.md"}]

    secret_info = _detect_secret_files(root, files)

    top_dirs = sorted({f.split("/", 1)[0] + "/" for f in files if "/" in f and f.count("/") <= 2})
    tree_preview = _top_level_summary(files) + [f"  {f}" for f in files if f in entry_points[:6]]

    # Repository name / description guesses (from manifests, never invented)
    guessed_name = None
    guessed_desc = None
    for m in manifests:
        if m.get("name") and not guessed_name:
            guessed_name = str(m["name"])
        if m.get("description") and not guessed_desc:
            guessed_desc = str(m["description"])
    if readme and readme.get("title"):
        guess = re.sub(r"[`*_~]", "", readme["title"]).strip()
        if guess and len(guess) < 80 and not guessed_name:
            guessed_name = guess

    # README evidence gets stored redacted, then removed to keep payload lean
    readme_public = None
    if readme:
        readme_public = {k: v for k, v in readme.items() if k != "text"}

    result: dict[str, Any] = {
        "repo": {
            "name": guessed_name,
            "description": guessed_desc,
            "file_count": len(files),
            "total_bytes": total_bytes,
            "top_level_dirs": top_dirs[:40],
            "top_level_entries": _top_level_summary(files),
            "readable_files": len(files),
            "has_git": (root / ".git").exists(),
        },
        "languages": languages,
        "primary_language": languages[0]["name"] if languages else None,
        "framework_names": [f["name"] for f in frameworks],
        "frameworks": frameworks,
        "package_managers": package_managers,
        "build_tools": build_tools,
        "manifests": [
            {k: v for k, v in m.items() if k not in {"dependencies", "dev_dependencies"}}
            | {
                "dependencies": sorted(str(k) for k in (m.get("dependencies") or {})),
                "dev_dependencies": sorted(str(k) for k in (m.get("dev_dependencies") or {})),
                "dependency_count": len(m.get("dependencies") or {}),
                "dev_dependency_count": len(m.get("dev_dependencies") or {}),
            }
            for m in manifests
        ],
        "dependency_names": sorted(dependency_names)[:200],
        "scripts": scripts,
        "entry_points": entry_points,
        "config_files": config_files,
        "docker": docker,
        "ci": ci,
        "tests": tests,
        "env": env,
        "license": license_info,
        "docs": {"readme": readme_public, "files": doc_files},
        "api": api,
        "contribution": {"files": contribution_files, "has_contributing": bool(contribution_files)},
        "security": {"files": security_files, "has_security_policy": bool(security_files), "has_dependabot": any(f.startswith(".github/dependabot") for f in files)},
        "changelog": {"files": changelog, "has_changelog": bool(changelog)},
        "deployment": {"files": deployment},
        "secrets": {"redacted_count": secret_info["redacted_count"], "files_with_secrets": secret_info["files_with_secrets"]},
        "prompt_injection_flags": secret_info["prompt_injection_flags"],
        "tree_preview": tree_preview[:60],
    }
    return result


def build_analysis_summary(analysis: dict[str, Any]) -> str:
    """One-paragraph human readable summary derived strictly from analysis data."""
    repo = analysis.get("repo", {})
    langs = analysis.get("languages", [])
    fws = analysis.get("framework_names", [])
    parts: list[str] = []
    lang_text = ", ".join(f"{lang['name']} ({lang['percentage']}%)" for lang in langs[:4]) or "no recognised source languages"
    parts.append(f"{repo.get('file_count', 0)} files across {len(repo.get('top_level_entries', []))} top-level entries, primarily {lang_text}.")
    if fws:
        parts.append("Detected frameworks and tooling: " + ", ".join(fws) + ".")
    if analysis.get("package_managers"):
        parts.append("Package managers: " + ", ".join(analysis["package_managers"]) + ".")
    lic = analysis.get("license")
    parts.append(f"License file: {lic['file']} ({lic['spdx']})." if lic else "No license file detected.")
    readme = (analysis.get("docs") or {}).get("readme")
    parts.append(f"Existing README: {readme['path']}." if readme else "No README present.")
    if analysis.get("api", {}).get("detected"):
        parts.append(f"API surface: {len(analysis['api'].get('routes', []))} route definition(s) detected.")
    if analysis.get("docker", {}).get("has_docker"):
        parts.append("Docker configuration present.")
    return " ".join(parts)
