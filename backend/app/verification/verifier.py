"""Static verification of documentation commands and claims.

Nothing here executes generated commands. Every check compares the document
against repository evidence already gathered by the analyzer (manifests,
scripts, Docker config, route definitions, the file tree) and classifies each
claim as:

    verified            evidence confirms the claim
    partially_verified  evidence is consistent but does not fully confirm it
    unverified          no evidence either way
    contradicted        evidence conflicts with the claim
"""

from __future__ import annotations

import re
import shlex
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

VERIFIED = "verified"
PARTIAL = "partially_verified"
UNVERIFIED = "unverified"
CONTRADICTED = "contradicted"

STATUS_RANK = {VERIFIED: 0, PARTIAL: 1, UNVERIFIED: 2, CONTRADICTED: 3}

SHELL_LANGS = {"", "bash", "sh", "shell", "zsh", "console", "terminal", "shellsession"}

_PATH_EXTENSIONS = (
    ".md", ".json", ".toml", ".py", ".ts", ".tsx", ".js", ".jsx", ".yaml", ".yml", ".txt",
    ".lock", ".env", ".cfg", ".ini", ".sql", ".go", ".rs", ".java", ".kt", ".rb", ".php",
    ".css", ".scss", ".html", ".vue", ".svelte", ".sh", ".ps1", ".cs", ".csproj", ".xml",
    ".gradle", ".dart", ".swift", ".mod", ".sum", ".png", ".jpg", ".svg", ".csv",
)
_PATH_FILENAMES = {
    "dockerfile", "makefile", "license", "licence", "procfile", "gemfile", "pipfile",
    "containerfile", "justfile", "cmakelists.txt", "codeowners",
}
_NON_PATH_TOKENS = {
    "http://", "https://", "e.g.", "i.e.", "etc.", "node.js", "next.js", "vue.js", "express.js",
    "react.js", "three.js", "d3.js", "socket.io", "asp.net",
}

# Technology vocabulary used to catch claims about tools the repo does not use.
TECH_VOCAB: dict[str, str] = {
    "react": "React", "vue": "Vue", "angular": "Angular", "svelte": "Svelte", "next.js": "Next.js",
    "nuxt": "Nuxt", "express": "Express", "nestjs": "NestJS", "fastify": "Fastify", "koa": "Koa",
    "hono": "Hono", "django": "Django", "flask": "Flask", "fastapi": "FastAPI", "starlette": "Starlette",
    "rails": "Rails", "laravel": "Laravel", "symfony": "Symfony", "spring boot": "Spring Boot",
    "spring": "Spring", "quarkus": "Quarkus", "gin": "Gin", "echo": "Echo", "fiber": "Fiber",
    "actix web": "Actix Web", "axum": "Axum", "rocket": "Rocket", "asp.net core": "ASP.NET Core",
    "tailwind css": "Tailwind CSS", "tailwind": "Tailwind CSS", "vite": "Vite", "webpack": "Webpack",
    "prisma": "Prisma", "drizzle": "Drizzle ORM", "mongoose": "Mongoose", "graphql": "GraphQL",
    "postgresql": "PostgreSQL", "postgres": "PostgreSQL", "mysql": "MySQL", "mongodb": "MongoDB",
    "redis": "Redis", "sqlite": "SQLite", "docker": "Docker", "docker compose": "Docker Compose",
    "kubernetes": "Kubernetes", "terraform": "Terraform", "jest": "Jest", "vitest": "Vitest",
    "pytest": "pytest", "playwright": "Playwright", "cypress": "Cypress", "storybook": "Storybook",
    "flutter": "Flutter", "react native": "React Native", "electron": "Electron", "celery": "Celery",
    "sqlalchemy": "SQLAlchemy", "pydantic": "Pydantic", "tensorflow": "TensorFlow", "pytorch": "PyTorch",
    "langchain": "LangChain", "streamlit": "Streamlit", "supabase": "Supabase", "firebase": "Firebase",
    "typescript": "TypeScript", "javascript": "JavaScript", "python": "Python", "rust": "Rust",
    "golang": "Go", "go": "Go", "java": "Java", "kotlin": "Kotlin", "swift": "Swift", "dart": "Dart",
    "php": "PHP", "ruby": "Ruby", "c++": "C++", "c#": "C#",
}

_CLAIM_VERBS = re.compile(
    r"\b(uses?|using|built (with|on)|powered by|written in|requires?|depends? on|based on|runs? on|leverag\w+|integrates? with|backend (is|uses)|frontend (is|uses))\b",
    re.I,
)

LICENSE_NAMES = {
    "MIT": ("MIT", "MIT License"),
    "Apache-2.0": ("Apache", "Apache 2", "Apache-2.0", "Apache License"),
    "GPL-3.0": ("GPL-3", "GPLv3", "GNU General Public License v3", "GNU GPL v3"),
    "GPL-2.0": ("GPL-2", "GPLv2", "GNU General Public License v2"),
    "AGPL-3.0": ("AGPL", "GNU Affero"),
    "LGPL-3.0": ("LGPL", "GNU Lesser"),
    "BSD-3-Clause": ("BSD 3-Clause", "BSD-3"),
    "BSD-2-Clause": ("BSD 2-Clause", "BSD-2"),
    "MPL-2.0": ("MPL-2.0", "Mozilla Public License"),
    "ISC": ("ISC License",),
    "Unlicense": ("Unlicense",),
}


@dataclass
class Claim:
    id: str
    type: str
    claim: str
    status: str
    evidence: str
    section: str = ""
    line: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "type": self.type,
            "claim": self.claim,
            "status": self.status,
            "evidence": self.evidence,
            "section": self.section,
            "line": self.line,
        }


@dataclass
class VerificationContext:
    analysis: dict[str, Any]
    files: set[str]
    dirs: set[str]
    root: Path | None = None
    _text_cache: dict[str, str | None] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self.npm_scripts: dict[str, str] = dict((self.analysis.get("scripts") or {}).get("npm") or {})
        self.make_targets: set[str] = set((self.analysis.get("scripts") or {}).get("make") or [])
        self.manifests: list[dict[str, Any]] = list(self.analysis.get("manifests") or [])
        self.pkg_json = next((m for m in self.manifests if m["kind"] == "npm" and str(m["path"]).endswith("package.json")), None)
        self.pyproject = next((m for m in self.manifests if m["kind"] == "pyproject"), None)
        self.requirements = [m for m in self.manifests if m["kind"] in {"requirements", "requirements-dev"}]
        self.frameworks = set(self.analysis.get("framework_names") or [])
        self.pms = set(self.analysis.get("package_managers") or [])
        self.deps: dict[str, str] = {}
        for m in self.manifests:
            for name in list(m.get("dependencies") or []) + list(m.get("dev_dependencies") or []):
                self.deps.setdefault(_norm_pkg(str(name)), str(name))
        for name in self.analysis.get("dependency_names") or []:
            self.deps.setdefault(_norm_pkg(str(name)), str(name))
        docker = self.analysis.get("docker") or {}
        self.dockerfiles = list(docker.get("dockerfiles") or [])
        self.compose_files = list(docker.get("compose_files") or [])
        self.routes = list((self.analysis.get("api") or {}).get("routes") or [])
        self.env_vars = {v["name"] for v in (self.analysis.get("env") or {}).get("variables", [])}
        self.env_vars |= set((self.analysis.get("env") or {}).get("referenced_in_code") or [])
        self.license = self.analysis.get("license")

    def read(self, rel: str, max_bytes: int = 120_000) -> str | None:
        if rel in self._text_cache:
            return self._text_cache[rel]
        text: str | None = None
        if self.root is not None:
            target = self.root / rel
            try:
                if target.is_file() and target.stat().st_size <= max_bytes:
                    raw = target.read_bytes()
                    if b"\x00" not in raw[:4096]:
                        text = raw.decode("utf-8", errors="ignore")
            except OSError:
                text = None
        self._text_cache[rel] = text
        return text

    def path_exists(self, raw: str) -> bool:
        p = raw.strip().strip("`'\"").replace("\\", "/")
        while p.startswith("./"):
            p = p[2:]
        p = p.rstrip("/")
        if not p:
            return False
        return p in self.files or p in self.dirs or p in self.analysis.get("framework_names", [])


def _norm_pkg(name: str) -> str:
    base = name.strip().lower()
    base = re.split(r"[\[<>=!~;\s]", base, maxsplit=1)[0]
    return base.replace("_", "-")


def _section_map(markdown: str) -> list[str]:
    """Section title for each line (nearest heading above)."""
    sections: list[str] = []
    current = ""
    in_fence = False
    fence_marker = ""
    for line in markdown.splitlines():
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            marker = stripped[:3]
            if not in_fence:
                in_fence = True
                fence_marker = marker
            elif marker == fence_marker:
                in_fence = False
            sections.append(current)
            continue
        if not in_fence:
            m = re.match(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$", line)
            if m:
                current = re.sub(r"[`*_~]", "", m.group(2)).strip()
        sections.append(current)
    return sections


def _strip_code_markers(text: str) -> str:
    return re.sub(r"[`*_]", "", text).strip()


# ---------------------------------------------------------------------------
# Command verification
# ---------------------------------------------------------------------------


def _split_command(cmd: str) -> list[str]:
    try:
        return shlex.split(cmd, posix=True)
    except ValueError:
        return cmd.split()


def _check_npm_like(tokens: list[str], ctx: VerificationContext, manager: str) -> tuple[str, str]:
    pj = ctx.pkg_json
    if pj is None:
        return CONTRADICTED, f"No package.json exists in this repository, so `{manager}` has nothing to run."
    scripts = ctx.npm_scripts
    args = [t for t in tokens[1:] if not t.startswith("-")]
    if not args:
        if manager in {"yarn", "pnpm", "bun"}:
            return VERIFIED, f"`{manager}` without arguments installs the dependencies declared in package.json."
        return PARTIAL, "package.json exists but the command has no subcommand."
    sub = args[0]
    if sub in {"install", "i", "ci", "add", "uninstall", "remove", "update", "upgrade", "init", "link", "audit", "outdated", "why", "ls", "list", "publish", "pack", "exec", "dlx", "create"}:
        if sub in {"add", "create", "dlx"} and len(args) < 2:
            return PARTIAL, f"`{manager} {sub}` is valid but incomplete."
        return VERIFIED, f"Valid {manager} command; package.json is present at {pj['path']}."
    if sub in {"run", "run-script"}:
        if len(args) < 2:
            return PARTIAL, "`run` without a script name."
        script = args[1]
        if script in scripts:
            return VERIFIED, f"Script '{script}' is defined in package.json: `{scripts[script]}`."
        if scripts:
            return CONTRADICTED, f"Script '{script}' is not defined in package.json. Available scripts: {', '.join(sorted(scripts))}."
        return CONTRADICTED, "package.json defines no scripts."
    if sub == "test":
        if "test" in scripts:
            return VERIFIED, f"Script 'test' is defined in package.json: `{scripts['test']}`."
        return UNVERIFIED, "No 'test' script is declared in package.json."
    if sub in {"start", "stop", "restart"}:
        if sub in scripts:
            return VERIFIED, f"Script '{sub}' is defined in package.json."
        return UNVERIFIED, f"No '{sub}' script is declared in package.json."
    # pnpm/yarn/bun shorthand: `pnpm dev` == `pnpm run dev`
    if manager in {"pnpm", "yarn", "bun"} and sub in scripts:
        return VERIFIED, f"Script '{sub}' is defined in package.json: `{scripts[sub]}`."
    if manager in {"pnpm", "yarn", "bun"}:
        return CONTRADICTED, f"Script '{sub}' is not defined in package.json. Available scripts: {', '.join(sorted(scripts)) or 'none'}."
    return UNVERIFIED, f"Unrecognised {manager} subcommand '{sub}'."


def _check_pip(tokens: list[str], ctx: VerificationContext) -> tuple[str, str]:
    # tokens start at "pip"
    rest = [t for t in tokens[1:] if not t.startswith("-")]
    if not rest:
        return PARTIAL, "pip command without arguments."
    sub = rest[0]
    if sub == "install":
        targets = [t for t in rest[1:] if t not in {"install"}]
        if not targets and "--requirement" not in tokens and "-r" not in tokens:
            return PARTIAL, "`pip install` without a target."
        has_python_project = bool(ctx.pyproject or ctx.requirements or "pip" in ctx.pms or any(f in ctx.files for f in {"setup.py", "setup.cfg", "Pipfile"}))
        if not has_python_project:
            return CONTRADICTED, "No Python packaging files (pyproject.toml, requirements.txt, setup.py) exist in the repository."
        # `-r file` / `--requirement file` references a requirements file that must exist.
        for idx, token in enumerate(tokens):
            if token in {"-r", "--requirement"} and idx + 1 < len(tokens):
                req_file = tokens[idx + 1].lstrip("./")
                if req_file not in ctx.files and req_file.lstrip("./") not in ctx.files:
                    return CONTRADICTED, f"Requirements file '{tokens[idx + 1]}' does not exist in the repository."
                return VERIFIED, f"Requirements file '{tokens[idx + 1]}' exists in the repository."
            if token.startswith("--requirement=") or (token.startswith("-r") and len(token) > 2):
                req_file = token.split("=", 1)[-1] if token.startswith("--requirement=") else token[2:]
                req_file = req_file.lstrip("./")
                if req_file not in ctx.files:
                    return CONTRADICTED, f"Requirements file '{req_file}' does not exist in the repository."
                return VERIFIED, f"Requirements file '{req_file}' exists in the repository."
        status = VERIFIED
        notes: list[str] = []
        for target in targets:
            t = target.strip("'\"")
            if t in {".", "./"} or t.startswith("."):
                base, _, extra = t.partition("[")
                if base in {".", "./"}:
                    if not (ctx.pyproject or "setup.py" in ctx.files or "setup.cfg" in ctx.files):
                        return CONTRADICTED, f"`pip install {t}` requires pyproject.toml or setup.py, neither was found."
                    notes.append("editable install matches pyproject.toml/setup.py")
                    if extra:
                        # Extras (e.g. ".[dev]") are not stored structurally; treat as partial.
                        status = PARTIAL if STATUS_RANK[PARTIAL] > STATUS_RANK[status] else status
                continue
            if t.startswith("-r") or t.startswith("--requirement"):
                continue
            if t in ctx.files:
                notes.append(f"{t} exists in the repository")
                continue
            base = _norm_pkg(t)
            if base in ctx.deps:
                notes.append(f"'{ctx.deps[base]}' is declared in the dependency manifests")
            elif base in {"pip", "setuptools", "wheel", "build", "uv"}:
                pass
            else:
                notes.append(f"'{t}' was not found in the declared dependencies")
                if STATUS_RANK[PARTIAL] > STATUS_RANK[status]:
                    status = PARTIAL
        return status, "; ".join(dict.fromkeys(notes)) or "pip install command is consistent with the Python project."

    if sub in {"freeze", "list", "show", "check", "download", "wheel"}:
        return (VERIFIED if (ctx.pyproject or ctx.requirements or "pip" in ctx.pms) else UNVERIFIED), f"`pip {sub}` on a Python project."
    return UNVERIFIED, f"Unrecognised pip subcommand '{sub}'."


def _check_pytest(ctx: VerificationContext) -> tuple[str, str]:
    tests = ctx.analysis.get("tests") or {}
    fws = set(tests.get("frameworks") or [])
    if "pytest" in fws:
        return VERIFIED, "pytest is detected in the repository's test configuration."
    if "pytest" in ctx.deps:
        return VERIFIED, "pytest is declared as a dependency."
    if tests.get("file_count"):
        return PARTIAL, "Test files exist but pytest is not declared as a dependency or configured."
    return UNVERIFIED, "No pytest configuration, dependency or test files were detected."


def _check_uvicorn(tokens: list[str], ctx: VerificationContext) -> tuple[str, str]:
    args = [t for t in tokens[1:] if not t.startswith("-")]
    if not args:
        return PARTIAL, "uvicorn command without an application target."
    target = args[0]
    if ":" not in target:
        return PARTIAL, "uvicorn usually targets `module:attribute`."
    module, _, attr = target.partition(":")
    mod_path = module.replace(".", "/")
    candidates = [f"{mod_path}.py", f"{mod_path}/__init__.py"]
    existing = next((c for c in candidates if c in ctx.files), None)
    if not existing:
        return CONTRADICTED, f"Application module '{module}' ({' or '.join(candidates)}) does not exist in the repository."
    text = ctx.read(existing)
    if text is None:
        return PARTIAL, f"Module {existing} exists; attribute `{attr}` could not be checked."
    attr_name = attr.split("(")[0].strip()
    if re.search(rf"(?m)^\s*{re.escape(attr_name)}\s*(:[^=]+)?=", text) or re.search(rf"\b{re.escape(attr_name)}\s*=\s*(FastAPI|Flask|Starlette|APIRouter)", text):
        return VERIFIED, f"`{module}:{attr}` resolves to {existing}, which defines `{attr}`."
    return PARTIAL, f"{existing} exists but no top-level `{attr}` assignment was found in it."


def _check_python(tokens: list[str], ctx: VerificationContext) -> tuple[str, str]:
    args = tokens[1:]
    is_python_project = bool(ctx.pyproject or ctx.requirements or "pip" in ctx.pms or any(f.endswith(".py") for f in ctx.files))
    if not args:
        return (PARTIAL, "Bare `python` invocation.") if is_python_project else (CONTRADICTED, "No Python files were found in the repository.")
    if args[0] in {"-m", "--module"} and len(args) > 1:
        module = args[1]
        if module == "pytest":
            return _check_pytest(ctx)
        if module == "pip":
            return _check_pip(["pip"] + args[2:], ctx)
        if module == "venv":
            return (VERIFIED if is_python_project else UNVERIFIED), "Standard-library venv module."
        if module == "uvicorn":
            return _check_uvicorn(["uvicorn"] + args[2:], ctx)
        if module == "http.server":
            return VERIFIED, "Standard-library static file server."
        if module == "build":
            return (VERIFIED if ctx.pyproject else PARTIAL), "`python -m build` uses pyproject.toml." if ctx.pyproject else "pyproject.toml was not found."
        mod_path = module.replace(".", "/")
        if f"{mod_path}.py" in ctx.files or f"{mod_path}/__init__.py" in ctx.files or f"{mod_path}/__main__.py" in ctx.files:
            return VERIFIED, f"Module '{module}' exists in the repository."
        return CONTRADICTED, f"Module '{module}' was not found in the repository."
    script = next((a for a in args if not a.startswith("-")), None)
    if script:
        if script in ctx.files:
            return VERIFIED, f"`{script}` exists in the repository."
        if script.endswith(".py"):
            return CONTRADICTED, f"`{script}` does not exist in the repository."
        if ctx.path_exists(script):
            return VERIFIED, f"`{script}` exists in the repository."
    return PARTIAL, "Python command could not be fully matched against repository files."


def _check_docker(tokens: list[str], ctx: VerificationContext) -> tuple[str, str]:
    if len(tokens) < 2:
        return PARTIAL, "Incomplete docker command."
    if tokens[1] == "compose":
        sub = tokens[2] if len(tokens) > 2 else ""
        if not ctx.compose_files:
            return CONTRADICTED, "No docker-compose.yml / compose.yml exists in the repository."
        if sub in {"up", "down", "start", "stop", "restart", "build", "logs", "ps", "exec", "run", "config", "pull", "images", ""}:
            services = set((ctx.analysis.get("docker") or {}).get("services") or [])
            # optional service name after the subcommand
            after = [t for t in tokens[3:] if not t.startswith("-")]
            if after and services and after[0] not in services:
                return CONTRADICTED, f"Service '{after[0]}' is not defined in {', '.join(ctx.compose_files)}. Defined services: {', '.join(sorted(services))}."
            return VERIFIED, f"{ctx.compose_files[0]} exists" + (f" with services: {', '.join(sorted(services))}." if services else ".")
        return PARTIAL, f"Unrecognised docker compose subcommand '{sub}'."
    if tokens[1] == "build":
        if not ctx.dockerfiles:
            return CONTRADICTED, "No Dockerfile was found in the repository."
        return VERIFIED, f"Dockerfile present: {ctx.dockerfiles[0]}."
    if tokens[1] in {"run", "pull", "push", "images", "ps", "exec", "logs", "stop", "rm", "tag", "login"}:
        if ctx.dockerfiles or ctx.compose_files:
            return PARTIAL, "Docker configuration exists; image names/arguments were not verified."
        return UNVERIFIED, "No Dockerfile or compose file was found."
    return PARTIAL, f"Unrecognised docker subcommand '{tokens[1]}'."


def _check_make(tokens: list[str], ctx: VerificationContext) -> tuple[str, str]:
    if "Makefile" not in ctx.files and "makefile" not in ctx.files:
        return CONTRADICTED, "No Makefile exists in the repository."
    targets = [t for t in tokens[1:] if not t.startswith("-") and "=" not in t]
    if not targets:
        return VERIFIED, "Makefile exists; default target invocation."
    target = targets[0]
    if target in ctx.make_targets:
        return VERIFIED, f"Target '{target}' is defined in the Makefile."
    if target in {".PHONY"}:
        return PARTIAL, "That is a Makefile directive, not a target."
    return CONTRADICTED, f"Target '{target}' is not defined in the Makefile. Defined targets: {', '.join(sorted(ctx.make_targets)) or 'none'}."


def _check_manifest_runner(tool: str, tokens: list[str], ctx: VerificationContext) -> tuple[str, str] | None:
    sub = tokens[1] if len(tokens) > 1 else ""
    if tool == "cargo":
        if "cargo" not in ctx.pms and not any(f.endswith("Cargo.toml") for f in ctx.files):
            return CONTRADICTED, "No Cargo.toml exists in the repository."
        if sub in {"build", "test", "run", "check", "fmt", "clippy", "doc", "bench", "install", "publish", "new", "init", "add"}:
            return VERIFIED, f"Cargo.toml exists; `cargo {sub}` is valid."
        return UNVERIFIED, f"Unrecognised cargo subcommand '{sub}'."
    if tool == "go":
        if "go.mod" not in ctx.files:
            return CONTRADICTED, "No go.mod exists in the repository."
        if sub in {"build", "test", "run", "mod", "get", "install", "vet", "fmt", "generate", "work"}:
            return VERIFIED, f"go.mod exists; `go {sub}` is valid."
        return UNVERIFIED, f"Unrecognised go subcommand '{sub}'."
    if tool == "dotnet":
        if not any(f.endswith((".csproj", ".sln")) for f in ctx.files):
            return CONTRADICTED, "No .csproj or .sln file exists in the repository."
        if sub in {"build", "run", "test", "restore", "publish", "watch", "add", "new"}:
            return VERIFIED, f".NET project file exists; `dotnet {sub}` is valid."
        return UNVERIFIED, f"Unrecognised dotnet subcommand '{sub}'."
    if tool == "mvn":
        if "pom.xml" not in ctx.files:
            return CONTRADICTED, "No pom.xml exists in the repository."
        return VERIFIED, "pom.xml exists; Maven command is valid."
    if tool in {"gradle", "gradlew"}:
        if "build.gradle" not in ctx.files and "build.gradle.kts" not in ctx.files:
            return CONTRADICTED, "No build.gradle or build.gradle.kts exists in the repository."
        if tool == "gradlew" and not any(f.endswith("gradlew") for f in ctx.files):
            return CONTRADICTED, "No Gradle wrapper script (gradlew) exists in the repository."
        return VERIFIED, "Gradle build file exists."
    if tool in {"bundle", "rails", "rake"}:
        if "Gemfile" not in ctx.files:
            return CONTRADICTED, "No Gemfile exists in the repository."
        return VERIFIED, "Gemfile exists; Ruby/Bundler command is valid."
    if tool == "composer":
        if "composer.json" not in ctx.files:
            return CONTRADICTED, "No composer.json exists in the repository."
        return VERIFIED, "composer.json exists."
    if tool == "flutter":
        if "pubspec.yaml" not in ctx.files:
            return CONTRADICTED, "No pubspec.yaml exists in the repository."
        return VERIFIED, "pubspec.yaml exists; Flutter command is valid."
    if tool == "dart":
        if "pubspec.yaml" not in ctx.files:
            return CONTRADICTED, "No pubspec.yaml exists in the repository."
        return VERIFIED, "pubspec.yaml exists; Dart command is valid."
    return None


def _check_endpoint_in_command(tokens: list[str], ctx: VerificationContext) -> tuple[str, str] | None:
    for tok in tokens:
        if tok.startswith(("http://localhost", "http://127.0.0.1", "https://localhost", "https://127.0.0.1", "http://0.0.0.0")):
            m = re.match(r"https?://[^/]+(/[^\s?#]*)?", tok)
            path = (m.group(1) if m and m.group(1) else "/").rstrip("/") or "/"
            return _match_route("GET", path, ctx)
    return None


def _match_route(method: str | None, path: str, ctx: VerificationContext) -> tuple[str, str]:
    if not ctx.routes:
        return UNVERIFIED, "No route definitions were detected in the repository."
    clean = path.split("?", 1)[0].rstrip("/") or "/"

    def pattern(route_path: str) -> re.Pattern[str]:
        p = re.sub(r"\{[^}]+\}", r"[^/]+", route_path)
        p = re.sub(r"<[^>]+>", r"[^/]+", p)
        p = re.sub(r":[A-Za-z_][A-Za-z0-9_]*", r"[^/]+", p)
        return re.compile("^" + p.rstrip("/") + "/?$")

    method_upper = (method or "GET").upper()
    path_matches = [r for r in ctx.routes if pattern(r["path"]).match(clean)]
    if not path_matches:
        return CONTRADICTED, f"No route matching '{clean}' was detected among {len(ctx.routes)} route definitions."
    exact_method = [r for r in path_matches if r["method"].upper() == method_upper]
    if exact_method:
        r = exact_method[0]
        parameterised = any(marker in r["path"] for marker in ("{", "<", ":"))
        if parameterised and r["path"].rstrip("/") != clean:
            return PARTIAL, (
                f"Concrete path '{clean}' fits the parameterised route {r['method']} {r['path']} in {r['file']}, "
                "but the example value itself is not verified."
            )
        return VERIFIED, f"Matches {r['method']} {r['path']} defined in {r['file']}."
    r = path_matches[0]
    return PARTIAL, f"Path matches {r['method']} {r['path']} in {r['file']}, but method {method_upper} was not verified."


def verify_command(command: str, ctx: VerificationContext) -> tuple[str, str]:
    raw = command.strip()
    if not raw or raw.startswith("#"):
        return VERIFIED, "Comment."
    # strip env assignments and leading $ / sudo
    tokens = _split_command(raw)
    while tokens and (re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", tokens[0]) or tokens[0] in {"sudo", "time", "exec"}):
        tokens = tokens[1:]
    if not tokens:
        return PARTIAL, "Empty command."
    head = tokens[0].rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    if head in {"cd", "export", "echo", "set", "unset", "source", "."}:
        if head == "cd":
            target = tokens[1] if len(tokens) > 1 else "."
            if target in {"..", "~", "-"} or ctx.path_exists(target):
                return VERIFIED, "Directory change to an existing path." if target not in {"..", "~", "-"} else "Shell navigation command."
            return UNVERIFIED, f"Directory '{target}' was not found in the repository snapshot."
        if head in {"source", "."}:
            target = tokens[1] if len(tokens) > 1 else ""
            if target.endswith(("activate", ".venv/bin/activate", "venv/bin/activate")):
                return (VERIFIED if any(f in ctx.files for f in {".venv/bin/activate", "venv/bin/activate"}) or bool(ctx.pyproject or ctx.requirements) else UNVERIFIED), "Activating a Python virtual environment is a standard step for Python projects."
            if ctx.path_exists(target):
                return VERIFIED, f"`{target}` exists in the repository."
            return UNVERIFIED, f"`{target}` was not found in the repository snapshot."
        if head == "export":
            for tok in tokens[1:]:
                name = tok.split("=", 1)[0]
                if name in ctx.env_vars:
                    return VERIFIED, f"{name} is a documented environment variable."
            return UNVERIFIED, "Exported variable is not listed in the repository's environment configuration."
        return VERIFIED, "Shell builtin."
    if head in {"cp", "copy", "mv", "mkdir", "touch", "ln"}:
        paths = [t for t in tokens[1:] if not t.startswith("-")]
        normalised = [p[2:] if p.startswith("./") else p for p in paths]
        if head == "cp" and len(paths) >= 2 and normalised[0] in ctx.files:
            return VERIFIED, f"Source file `{paths[0]}` exists in the repository."
        if head == "mkdir":
            return VERIFIED, "Creating a directory."
        return UNVERIFIED, "File operation references paths that could not be verified."
    if head == "git":
        sub = tokens[1] if len(tokens) > 1 else ""
        if sub == "clone":
            url = tokens[2] if len(tokens) > 2 else ""
            source = (ctx.analysis.get("repo") or {}).get("source_url")
            if source and url and (url.rstrip("/").removesuffix(".git") == str(source).rstrip("/").removesuffix(".git")):
                return VERIFIED, "Clone URL matches the project's source URL."
            if url and url.startswith(("http://", "https://", "git@")):
                return PARTIAL, "git clone URL is not the project's recorded source URL."
            return UNVERIFIED, "git clone without a recognisable URL."
        if sub in {"init", "status", "add", "commit", "push", "pull", "checkout", "switch", "branch", "log", "diff", "remote", "fetch", "tag", "stash", "rm"}:
            return VERIFIED, "Standard git command."
        return UNVERIFIED, f"Unrecognised git subcommand '{sub}'."
    if head in {"npm", "npx", "pnpm", "yarn", "bun", "bunx"}:
        if head in {"npx", "bunx"}:
            pkg = next((t for t in tokens[1:] if not t.startswith("-")), "")
            if pkg and (_norm_pkg(pkg) in ctx.deps or _norm_pkg(pkg).removeprefix("@") in ctx.deps):
                return VERIFIED, f"'{pkg}' is declared in the project's dependencies."
            if pkg and ctx.pkg_json is None:
                return CONTRADICTED, "No package.json exists in the repository, so Node tooling is not configured."
            return PARTIAL, f"`{head} {pkg}` downloads/executes a package not declared in dependencies." if pkg else PARTIAL
        return _check_npm_like(tokens, ctx, head)
    if head in {"pip", "pip3", "pipx"}:
        return _check_pip(["pip"] + tokens[1:], ctx)
    if head in {"pytest", "py.test"}:
        return _check_pytest(ctx)
    if head == "gunicorn":
        target = next((t for t in tokens[1:] if not t.startswith("-")), "")
        mod = target.split(":")[0] if target else ""
        if not mod:
            return PARTIAL, "gunicorn command without an application target."
        mod_file = f"{mod.replace('.', '/')}.py"
        if mod_file in ctx.files:
            return VERIFIED, f"{mod_file} exists in the repository."
        if mod.endswith(".wsgi") and "wsgi.py" in ctx.files:
            return VERIFIED, "wsgi.py exists in the repository."
        return CONTRADICTED, f"WSGI module '{mod}' ({mod_file}) was not found in the repository."
    if head == "uvicorn":
        return _check_uvicorn(tokens, ctx)
    if head in {"python", "python3", "py"}:
        return _check_python(tokens, ctx)
    if head in {"uv", "poetry", "pipenv", "pdm", "hatch", "rye"}:
        if not (ctx.pyproject or ctx.requirements or "Pipfile" in ctx.files):
            return CONTRADICTED, f"No Python project files exist for `{head}`."
        return VERIFIED, f"Python project files exist; `{head}` command is consistent."
    if head in {"flask", "fastapi", "django-admin", "celery", "streamlit", "alembic"}:
        fw = {"flask": "Flask", "fastapi": "FastAPI", "django-admin": "Django", "celery": "Celery", "streamlit": "Streamlit", "alembic": "SQLAlchemy"}[head]
        if fw in ctx.frameworks or fw.lower() in ctx.deps:
            return VERIFIED, f"{fw} is detected in the project."
        return CONTRADICTED, f"{fw} is not detected in the repository."
    if head in {"docker", "docker-compose", "podman"}:
        if head == "docker-compose":
            return _check_docker(["docker", "compose"] + tokens[1:], ctx)
        return _check_docker(tokens, ctx)
    if head in {"make", "gmake"}:
        return _check_make(tokens, ctx)
    runner_result = _check_manifest_runner(head, tokens, ctx)
    if runner_result is not None:
        return runner_result
    if head == "node":
        if not any(f.endswith((".js", ".mjs", ".cjs", ".ts")) for f in ctx.files):
            return CONTRADICTED, "No JavaScript files were found in the repository."
        script = next((t for t in tokens[1:] if not t.startswith("-")), None)
        if script and script in ctx.files:
            return VERIFIED, f"`{script}` exists in the repository."
        return PARTIAL, "Node command could not be fully matched against repository files."
    if head in {"tsc", "tsx", "ts-node"}:
        language_names = [lang["name"] for lang in (ctx.analysis.get("languages") or [])]
        if "TypeScript" in language_names:
            return VERIFIED, "TypeScript is detected in the repository."
        return UNVERIFIED, "TypeScript was not detected as a repository language."
    if head in {"deno"}:
        return (VERIFIED if "Deno" in ctx.frameworks else UNVERIFIED), "Deno runtime command."
    if head in {"curl", "http", "wget", "httpie"}:
        endpoint = _check_endpoint_in_command(tokens, ctx)
        if endpoint:
            return endpoint
        return UNVERIFIED, "HTTP client call without a local endpoint to verify."
    if head in {"husky", "pre-commit", "eslint", "prettier", "ruff", "mypy", "black", "flake8", "isort", "vitest", "jest", "playwright", "cypress", "storybook", "next", "vite", "nuxt", "ng", "expo", "react-native", "turbo", "nx", "lerna", "tsup", "esbuild"}:
        tool_map = {"eslint": "ESLint", "prettier": "Prettier", "ruff": "Ruff", "mypy": "Mypy", "vitest": "Vitest", "jest": "Jest", "playwright": "Playwright", "cypress": "Cypress", "storybook": "Storybook", "next": "Next.js", "vite": "Vite", "nuxt": "Nuxt", "ng": "Angular", "expo": "Expo", "react-native": "React Native", "turbo": "Turborepo", "nx": "Nx"}
        tool = tool_map.get(head)
        if head in {"ruff", "mypy"}:
            py_tool_cfg = any(f in ctx.files for f in {"pyproject.toml", "ruff.toml", "mypy.ini", "setup.cfg", "tox.ini", ".flake8"})
            if py_tool_cfg or head in ctx.deps:
                return VERIFIED, f"{head} configuration or dependency is present."
            return PARTIAL, f"{head} is a common Python tool but is not configured in this repository."
        if head in {"black", "flake8", "isort"}:
            return UNVERIFIED, f"{head} is not configured in this repository."
        if tool and (tool in ctx.frameworks or tool.lower() in ctx.deps or _norm_pkg(head) in ctx.deps):
            return VERIFIED, f"{tool or head} is declared or detected in the repository."
        if tool:
            return CONTRADICTED, f"{tool} is not detected in the repository's dependencies or configuration."
        return PARTIAL, f"`{head}` is not declared in the project's dependencies."
    if head in {"redis-server", "psql", "mysql", "mongod", "sqlite3", "nginx", "kubectl", "helm", "terraform", "aws", "gcloud", "az", "vercel", "netlify", "flyctl", "railway", "supabase", "firebase"}:
        return UNVERIFIED, f"`{head}` is an external system command; its availability was not verified."
    return UNVERIFIED, f"Command `{head}` could not be matched against repository evidence."


# ---------------------------------------------------------------------------
# Claim extraction & verification
# ---------------------------------------------------------------------------


def _extract_shell_commands(markdown: str, sections: list[str]) -> list[tuple[int, str, str]]:
    commands: list[tuple[int, str, str]] = []
    for match in re.finditer(r"^(```|~~~)([^\n]*)\n(.*?)^\1\s*$", markdown, re.S | re.M):
        lang = match.group(2).strip().lower().split()[0] if match.group(2).strip() else ""
        if lang not in SHELL_LANGS:
            continue
        block_start_line = markdown[: match.start()].count("\n") + 1
        body = match.group(3)
        pending = ""
        for offset, line in enumerate(body.splitlines()):
            stripped = line.strip()
            if not stripped or stripped.startswith("#"):
                continue
            if stripped.startswith("$ "):
                stripped = stripped[2:]
            if pending:
                stripped = pending + " " + stripped
                pending = ""
            if stripped.endswith("\\"):
                pending = stripped[:-1].rstrip()
                continue
            line_no = block_start_line + 1 + offset
            section = sections[line_no - 1] if 0 <= line_no - 1 < len(sections) else ""
            commands.append((line_no, stripped, section))
    return commands


def _extract_http_endpoints(markdown: str, sections: list[str]) -> list[tuple[str, str, int, str]]:
    """Return (method, path, line_number, section) from HTTP samples, headings and JSON keys."""
    found: list[tuple[str, str, int, str]] = []

    def section_at(line_no: int) -> str:
        idx = line_no - 1
        return sections[idx] if 0 <= idx < len(sections) else ""

    for match in re.finditer(r"^(```|~~~)([^\n]*)\n(.*?)^\1\s*$", markdown, re.S | re.M):
        lang = match.group(2).strip().lower()
        body = match.group(3)
        start_line = markdown[: match.start()].count("\n") + 1
        if lang in {"http", "https"}:
            for offset, line in enumerate(body.splitlines()):
                m = re.match(r"^\s*(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+(\/\S*)", line)
                if m:
                    line_no = start_line + 1 + offset
                    found.append((str(m.group(1)), str(m.group(2)), line_no, section_at(line_no)))
        # JSON keys such as "GET /notes" inside json blocks are captured by the
        # document-wide pattern below.
    # Headings like `### GET /notes` or `### `GET /notes``
    for idx, line in enumerate(markdown.splitlines()):
        m = re.match(r"^\s{0,3}#{2,6}\s+`?(GET|POST|PUT|DELETE|PATCH)\s+(\/[^\s`]*)`?", line)
        if m and not line.lstrip().startswith("- "):
            found.append((str(m.group(1)), str(m.group(2)), idx + 1, sections[idx] if idx < len(sections) else ""))
    # JSON keys: "GET /notes"
    for m in re.finditer(r'["\'](GET|POST|PUT|DELETE|PATCH)\s+(\/[^"\']+)["\']\s*:', markdown):
        line_no = markdown[: m.start()].count("\n") + 1
        found.append((str(m.group(1)), str(m.group(2)), line_no, section_at(line_no)))
    # Deduplicate by (method, path, line)
    seen: set[tuple[str, str, int]] = set()
    unique: list[tuple[str, str, int, str]] = []
    for method, path, line_no, section in found:
        key = (method, path, line_no)
        if key not in seen:
            seen.add(key)
            unique.append((method, path, line_no, section))
    return unique


def _extract_inline_tokens(markdown: str) -> list[tuple[int, str, str]]:
    """Return (line_no, token, section) for inline code spans outside fenced blocks."""
    tokens: list[tuple[int, str, str]] = []
    sections = _section_map(markdown)
    in_fence = False
    fence = ""
    for idx, line in enumerate(markdown.splitlines()):
        stripped = line.lstrip()
        if stripped.startswith("```") or stripped.startswith("~~~"):
            marker = stripped[:3]
            if not in_fence:
                in_fence, fence = True, marker
            elif marker == fence:
                in_fence = False
            continue
        if in_fence:
            continue
        section = sections[idx] if idx < len(sections) else ""
        for m in re.finditer(r"`([^`\n]+)`", line):
            tokens.append((idx + 1, m.group(1).strip(), section))
    return tokens


def _looks_like_path(token: str) -> bool:
    t = token.strip()
    if not t or " " in t or len(t) > 160 or "\n" in t:
        return False
    low = t.lower()
    if any(x in low for x in _NON_PATH_TOKENS) or low.startswith(("http://", "https://", "mailto:", "www.")):
        return False
    if low.startswith(("npm ", "pip ", "python ", "git ", "docker ", "http://", "https://")):
        return False
    if "::" in t or t.startswith(("@", "[")):
        return False
    t_clean = t.rstrip(".,;:)").lstrip("./") if t.startswith("./") else t.rstrip(".,;:)")
    if t_clean.startswith("/"):
        return False
    base = t_clean.rsplit("/", 1)[-1].lower()
    if base in _PATH_FILENAMES:
        return True
    if low.endswith(_PATH_EXTENSIONS) and "*" not in low:
        return "/" in t_clean or low.endswith((".md", ".py", ".json", ".toml", ".yaml", ".yml", ".lock", ".txt", ".env.example"))
    # directory-style paths like `src/` or `app/api`
    if t_clean.endswith("/") and "/" in t_clean.rstrip("/") and not any(c in t_clean for c in "<>*{}"):
        return True
    return "/" in t_clean and bool(re.match(r"^[A-Za-z0-9_.\-/@]+$", t_clean))


def _extract_markdown_links(markdown: str, sections: list[str]) -> list[tuple[int, str, str]]:
    links: list[tuple[int, str, str]] = []
    for idx, line in enumerate(markdown.splitlines()):
        for m in re.finditer(r"!?\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)", line):
            target = m.group(1)
            if target.startswith(("http://", "https://", "mailto:", "#", "tel:")):
                continue
            path = target.split("#", 1)[0]
            if not path:
                continue
            links.append((idx + 1, path, sections[idx] if idx < len(sections) else ""))
    return links


INLINE_COMMAND_HEADS = {
    "npm", "pnpm", "yarn", "bun", "npx", "bunx", "pip", "pip3", "pipx", "pytest", "py.test", "uvicorn",
    "gunicorn", "python", "python3", "docker", "docker-compose", "make", "cargo", "go", "dotnet", "mvn",
    "gradle", "gradlew", "bundle", "rails", "rake", "composer", "flutter", "dart", "flask", "fastapi",
    "git", "curl", "cp", "mkdir", "source", "node", "deno", "kubectl", "helm", "terraform", "uv",
    "poetry", "pipenv", "alembic", "celery", "streamlit",
}


def _looks_like_command(token: str) -> bool:
    """True for inline code spans that are shell commands (e.g. `npm run dev`)."""
    t = token.strip()
    if not t or len(t) > 200 or "\n" in t or "|" in t or "&&" in t:
        return False
    parts = t.split()
    if not parts:
        return False
    if re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", parts[0]):
        if len(parts) < 2:
            return False
        parts = parts[1:]
    head = parts[0].rsplit("/", 1)[-1].rsplit("\\", 1)[-1]
    if head not in INLINE_COMMAND_HEADS:
        return False
    if len(parts) == 1:
        return head in {"pytest", "py.test"}
    return True


def _env_like(token: str) -> bool:
    if not re.match(r"^[A-Z][A-Z0-9_]{2,}$", token):
        return False
    if "_" not in token and not token.endswith(("KEY", "URL", "TOKEN", "SECRET", "PORT", "HOST", "PATH", "ENV", "MODE", "DEBUG", "NAME")):
        return False
    generic = {"API_URL", "BASE_URL", "NODE_ENV", "TODO", "README", "GET", "POST"}
    return token not in generic or token in {"API_URL"}


def _sentence_around(text: str, start: int, end: int) -> str:
    left = max(text.rfind(".", 0, start), text.rfind("\n", 0, start))
    right_candidates = [i for i in (text.find(".", end), text.find("\n", end)) if i != -1]
    right = min(right_candidates) if right_candidates else len(text)
    return text[left + 1 : right].strip()


def verify_document(
    content: str,
    analysis: dict[str, Any],
    file_paths: list[str] | set[str] | None = None,
    *,
    root: Path | None = None,
) -> dict[str, Any]:
    """Verify commands and claims in *content* against repository evidence."""
    files = set(file_paths if file_paths is not None else [])
    dirs: set[str] = set()
    for f in files:
        parts = f.split("/")
        for i in range(1, len(parts)):
            dirs.add("/".join(parts[:i]))
    ctx = VerificationContext(analysis=analysis, files=files, dirs=dirs, root=root)
    sections = _section_map(content)
    claims: list[Claim] = []
    counter = 0

    def add(type_: str, claim: str, status: str, evidence: str, line: int = 0, section: str = "") -> None:
        nonlocal counter
        counter += 1
        claims.append(
            Claim(
                id=f"c{counter:03d}",
                type=type_,
                claim=claim[:300],
                status=status,
                evidence=evidence[:400],
                section=(section or "Document")[:120],
                line=line,
            )
        )

    # ---- commands ---------------------------------------------------------
    for line_no, cmd, section in _extract_shell_commands(content, sections):
        status, evidence = verify_command(cmd, ctx)
        add("command", cmd, status, evidence, line_no, section)

    # ---- endpoints in commands (curl) --------------------------------------
    # (already folded into the command claim's evidence)

    # ---- endpoints from headings / http blocks / JSON samples --------------
    for method, path, line_no, section in _extract_http_endpoints(content, sections):
        status, evidence = _match_route(method, path, ctx)
        add("endpoint", f"{method} {path}", status, evidence, line_no, section)

    # ---- markdown relative links -------------------------------------------
    for line_no, link, section in _extract_markdown_links(content, sections):
        if link.startswith(("http://", "https://", "mailto:", "data:", "tel:")) or "{{" in link:
            continue
        if any(ch in link for ch in ("<", ">", "{", "}", "*")):
            continue
        if ctx.path_exists(link):
            add("link", link, VERIFIED, f"Relative link target '{link}' exists in the repository.", line_no, section)
        else:
            add("link", link, CONTRADICTED, f"Relative link target '{link}' was not found in the repository.", line_no, section)

    # ---- inline code tokens: paths, env vars, packages ---------------------
    seen_tokens: set[tuple[str, str]] = set()
    for line_no, token, section in _extract_inline_tokens(content):
        if token.startswith(("http://", "https://")):
            # Localhost URLs are endpoint claims; external links are ignored.
            m = re.match(r"https?://(localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?(/[^\s?#]*)?", token)
            if m:
                path = (m.group(2) or "/").rstrip("/") or "/"
                status, evidence = _match_route("GET", path, ctx)
                add("endpoint", token, status, evidence, line_no, section)
            continue
        if _looks_like_command(token):
            if (token, "cmd") in seen_tokens:
                continue
            seen_tokens.add((token, "cmd"))
            status, evidence = verify_command(token, ctx)
            add("command", token, status, evidence, line_no, section)
            continue
        if _env_like(token):
            if (token, "env") in seen_tokens:
                continue
            seen_tokens.add((token, "env"))
            if token in ctx.env_vars:
                add("env_var", token, VERIFIED, f"`{token}` appears in the repository's environment configuration.", line_no, section)
            else:
                add("env_var", token, UNVERIFIED, f"`{token}` was not found in .env examples or environment lookups in the code.", line_no, section)
            continue
        if _looks_like_path(token):
            if (token, "path") in seen_tokens:
                continue
            seen_tokens.add((token, "path"))
            clean = token.strip().rstrip(".,;:)")
            if clean.startswith("./"):
                clean = clean[2:]
            if " " in clean:
                continue
            if ctx.path_exists(clean):
                what = "file" if clean.rstrip("/") in ctx.files else "directory"
                add("path", clean, VERIFIED, f"`{clean}` exists in the repository snapshot ({what}).", line_no, section)
            else:
                add("path", clean, UNVERIFIED, f"`{clean}` was not found in the repository snapshot.", line_no, section)

    # ---- package claims from pip/npm install commands -----------------------
    for line_no, cmd, section in _extract_shell_commands(content, sections):
        tokens = _split_command(cmd)
        if not tokens:
            continue
        head = tokens[0]
        if head in {"pip", "pip3"} and "install" in tokens:
            idx = tokens.index("install")
            for target in tokens[idx + 1 :]:
                if target.startswith("-") or target in {".", "./", "~"} or target.startswith((".", "-r")) or target in files:
                    continue
                base = _norm_pkg(target)
                if base in {"pip", "setuptools", "wheel"}:
                    continue
                if base in ctx.deps:
                    add("package", target, VERIFIED, f"'{ctx.deps[base]}' is declared in the dependency manifests.", line_no, section)
                elif base not in {c.claim for c in claims if c.type == "package"}:
                    add("package", target, UNVERIFIED, f"Package '{target}' is not declared in the repository's dependency manifests.", line_no, section)

    # ---- technology claims --------------------------------------------------
    detected: set[str] = set()
    for name in list(ctx.frameworks) + list(ctx.pms):
        detected.add(name.lower())
    for lang in analysis.get("languages") or []:
        detected.add(str(lang["name"]).lower())
    for dep in ctx.deps:
        detected.add(dep)
    for name in ctx.deps.values():
        detected.add(name.lower())
    for extra in ("docker", "docker compose", "github actions", "gitlab ci", "circleci", "travis ci", "jenkins", "azure pipelines"):
        detected.add(extra)
    docker = analysis.get("docker") or {}
    if docker.get("has_docker"):
        detected.add("docker")
    if docker.get("compose_files"):
        detected.add("docker compose")
    ci_providers = [p.lower() for p in (analysis.get("ci") or {}).get("providers", [])]
    detected.update(ci_providers)
    if ctx.license:
        detected.add(str(ctx.license.get("spdx", "")).lower())
    # "go" as a language is detected from languages list; "spring" is implied by Spring Boot
    if "spring boot" in detected:
        detected.add("spring")
    if "tailwind css" in detected:
        detected.add("tailwind")

    tech_claims_found: set[str] = set()
    for idx, line in enumerate(content.splitlines()):
        if line.lstrip().startswith(("```", "    ", "\t")):
            continue
        plain = re.sub(r"`[^`]*`", " ", line)
        plain = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", plain)
        plain = re.sub(r"https?://\S+", " ", plain)
        section = sections[idx] if idx < len(sections) else ""
        if section.lower() in {"license", "acknowledgements", "acknowledgments"}:
            continue
        for key, canonical in TECH_VOCAB.items():
            if canonical in tech_claims_found:
                continue
            pattern = r"(?<![A-Za-z0-9+#.])" + re.escape(key) + r"(?![A-Za-z0-9+#])"
            m = re.search(pattern, plain, re.I if key not in {"go", "c", "r"} else 0)
            if not m:
                continue
            sentence = _sentence_around(plain, m.start(), m.end())
            if not _CLAIM_VERBS.search(sentence):
                continue
            # Ignore negated mentions ("does not use Django").
            if re.search(r"\b(not|no|without|doesn't|does not|isn't|is not)\b[^.]{0,24}" + re.escape(m.group(0)), sentence, re.I):
                continue
            tech_claims_found.add(canonical)
            lookup = canonical.lower()
            if lookup in detected or key in detected or _norm_pkg(canonical) in ctx.deps:
                add("technology", f"{canonical} (line {idx + 1})", VERIFIED, f"{canonical} is detected in the repository's languages, manifests, frameworks or tooling.", idx + 1, section)
            else:
                add("technology", f"{canonical} (line {idx + 1})", CONTRADICTED, f"The document states the project uses {canonical}, but it was not detected in languages, dependencies, frameworks or configuration files.", idx + 1, section)

    # ---- license claims -----------------------------------------------------
    license_section_lines = [i for i, s in enumerate(sections) if s.lower() in {"license", "licence"}]
    license_text = "\n".join(content.splitlines()[i] for i in license_section_lines) if license_section_lines else ""
    # Also check the whole document for explicit "licensed under X" statements.
    scope_text = license_text + "\n" + "\n".join(
        line for line in content.splitlines() if re.search(r"\blicen[cs]ed under\b", line, re.I)
    )
    claimed_licenses: set[str] = set()
    for spdx, needles in LICENSE_NAMES.items():
        for needle in needles:
            if re.search(r"(?<![A-Za-z0-9])" + re.escape(needle) + r"(?![A-Za-z0-9])", scope_text, re.I):
                claimed_licenses.add(spdx)
                break
    if claimed_licenses:
        license_file = (ctx.license or {}).get("file", "LICENSE")
        detected_license = (ctx.license or {}).get("spdx")
        for claimed in sorted(claimed_licenses):
            if claimed == detected_license:
                add("license", claimed, VERIFIED, f"{license_file} matches {claimed}.", 0, "License")
            elif detected_license == "NOASSERTION":
                add("license", claimed, UNVERIFIED, f"A license file exists ({license_file}) but its text was not recognised as {claimed}.")
            elif ctx.license is None:
                add("license", claimed, CONTRADICTED, f"The document claims {claimed}, but no license file was detected in the repository.")
            else:
                add("license", claimed, CONTRADICTED, f"The document claims {claimed}, but the detected license is {detected_license} ({license_file}).")
        if len(claimed_licenses) > 1:
            add("license", "multiple licenses claimed", CONTRADICTED, f"The document mentions several licenses: {', '.join(sorted(claimed_licenses))}.")
    elif (detected_license := (ctx.license or {}).get("spdx")) and content and "license" not in content.lower() and "licence" not in content.lower():
        # License exists but the document never mentions it.
        add("license", "license omitted", UNVERIFIED, f"The repository has {detected_license} ({(ctx.license or {}).get('file', 'LICENSE')}) but the document does not mention a license.")

    summary = {VERIFIED: 0, PARTIAL: 0, UNVERIFIED: 0, CONTRADICTED: 0}
    for claim in claims:
        summary[claim.status] = summary.get(claim.status, 0) + 1
    return {
        "summary": {**summary, "total": len(claims)},
        "claims": [c.to_dict() for c in claims],
        "verified_at": datetime.now(UTC).isoformat(),
        "method": "static_repository_inspection",
        "note": "Verification is static only. No generated command was executed. 'Unverified' means no evidence either way, not that the claim is wrong.",
    }
