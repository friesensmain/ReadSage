"""Shared repository constants: exclusions, languages, binary types."""

from __future__ import annotations

EXCLUDED_DIRS: set[str] = {
    ".git", ".hg", ".svn", "node_modules", "bower_components", "__pycache__",
    ".venv", "venv", "env", ".env", "virtualenv", ".tox", ".nox",
    "dist", "build", "out", ".next", ".nuxt", ".output", ".svelte-kit",
    "target", "vendor", ".gradle", ".idea", ".vscode", ".vs",
    ".pytest_cache", ".mypy_cache", ".ruff_cache", ".cache", ".parcel-cache",
    "coverage", ".nyc_output", "htmlcov", ".coverage",
    "obj", ".terraform", ".serverless", ".turbo", ".vercel", ".netlify",
    "Pods", ".dart_tool", ".pub-cache", ".bundle", "DerivedData",
}

EXCLUDED_FILES: set[str] = {
    ".DS_Store", "Thumbs.db", "desktop.ini", "package-lock.json", "yarn.lock",
    "pnpm-lock.yaml", "poetry.lock", "Pipfile.lock", "Cargo.lock", "go.sum",
    "composer.lock", "Gemfile.lock", "pubspec.lock", "packages.lock.json",
    # Real environment files often hold secrets; only *.example / *.sample files are imported.
    ".env", ".env.local", ".env.production", ".env.development", ".env.prod",
    ".env.test", ".env.staging", ".env.secrets",
}

EXCLUDED_EXTENSIONS: set[str] = {
    ".lock", ".log", ".map", ".min.js", ".min.css", ".pyc", ".pyo", ".class",
    ".o", ".obj", ".a", ".lib", ".dll", ".so", ".dylib", ".exe", ".bin",
    ".wasm", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".tiff",
    ".svg", ".pdf", ".zip", ".tar", ".gz", ".tgz", ".bz2", ".7z", ".rar",
    ".mp3", ".mp4", ".wav", ".ogg", ".webm", ".mov", ".avi", ".woff", ".woff2",
    ".ttf", ".otf", ".eot", ".db", ".sqlite", ".sqlite3", ".parquet", ".npy",
    ".pkl", ".pickle", ".pt", ".onnx", ".h5", ".jar", ".war", ".apk", ".ipa",
    ".dmg", ".iso", ".deb", ".rpm", ".msi",
}

BINARY_EXTENSIONS: set[str] = EXCLUDED_EXTENSIONS | {
    ".webp", ".tiff", ".class", ".jar", ".psd", ".ai", ".sketch", ".fig",
}

LANGUAGE_BY_EXTENSION: dict[str, str] = {
    ".py": "Python", ".pyi": "Python", ".pyx": "Python",
    ".js": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript", ".jsx": "JavaScript",
    ".ts": "TypeScript", ".tsx": "TypeScript", ".mts": "TypeScript", ".cts": "TypeScript",
    ".java": "Java", ".kt": "Kotlin", ".kts": "Kotlin",
    ".c": "C", ".h": "C", ".cpp": "C++", ".cc": "C++", ".cxx": "C++", ".hpp": "C++", ".hh": "C++",
    ".cs": "C#", ".fs": "F#",
    ".go": "Go", ".rs": "Rust", ".php": "PHP", ".rb": "Ruby", ".swift": "Swift",
    ".dart": "Dart", ".html": "HTML", ".htm": "HTML", ".css": "CSS", ".scss": "CSS",
    ".sass": "CSS", ".less": "CSS", ".sh": "Shell", ".bash": "Shell", ".zsh": "Shell",
    ".ps1": "PowerShell", ".sql": "SQL",
    ".vue": "Vue", ".svelte": "Svelte",
    ".ex": "Elixir", ".exs": "Elixir", ".erl": "Erlang", ".hs": "Haskell",
    ".lua": "Lua", ".r": "R", ".scala": "Scala", ".clj": "Clojure",
    ".md": "Markdown", ".mdx": "Markdown", ".rst": "reStructuredText",
    ".json": "JSON", ".yaml": "YAML", ".yml": "YAML", ".toml": "TOML", ".xml": "XML",
    ".gradle": "Gradle", ".proto": "Protobuf", ".graphql": "GraphQL", ".gql": "GraphQL",
}

LANGUAGE_COLORS: dict[str, str] = {
    "Python": "#3572A5", "JavaScript": "#f1e05a", "TypeScript": "#3178c6",
    "Java": "#b07219", "Kotlin": "#A97BFF", "C": "#555555", "C++": "#f34b7d",
    "C#": "#178600", "Go": "#00ADD8", "Rust": "#dea584", "PHP": "#4F5D95",
    "Ruby": "#701516", "Swift": "#F05138", "Dart": "#00B4AB", "HTML": "#e34c26",
    "CSS": "#563d7c", "Shell": "#89e051", "SQL": "#e38c00", "Vue": "#41b883",
    "Svelte": "#ff3e00", "PowerShell": "#012456", "Markdown": "#083fa1",
}

TEST_DIR_NAMES = {"tests", "test", "__tests__", "spec", "specs", "e2e", "integration_tests"}

CI_PATHS = (".github/workflows", ".gitlab-ci.yml", ".circleci", ".travis.yml", "azure-pipelines.yml", "Jenkinsfile", ".buildkite")

DOC_FILENAMES = {
    "readme.md", "readme.rst", "readme.txt", "readme", "contributing.md", "changelog.md",
    "security.md", "code_of_conduct.md", "code-of-conduct.md", "license", "license.md",
    "license.txt", "copying", "authors", "authors.md", "hacking.md", "development.md",
}


def should_exclude_dir(name: str) -> bool:
    return name in EXCLUDED_DIRS or name.startswith(".cache")


def language_for(path: str) -> str | None:
    lower = path.lower()
    for ext, lang in LANGUAGE_BY_EXTENSION.items():
        if lower.endswith(ext):
            return lang
    name = lower.rsplit("/", 1)[-1]
    if name in {"dockerfile", "containerfile"}:
        return "Dockerfile"
    if name == "makefile":
        return "Makefile"
    return None
