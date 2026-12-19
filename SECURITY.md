# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

ReadSage is pre-1.0 software; security fixes are provided on the latest released version.

## Reporting a vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Use the repository host's **private vulnerability reporting / security advisory** feature (for example GitHub's
"Report a vulnerability" button under the Security tab). Include:

- a description of the issue and its impact,
- steps to reproduce or a proof of concept,
- affected version/commit and platform,
- any suggested mitigation or fix.

Maintainers aim to acknowledge reports within a reasonable time and will coordinate disclosure with you. Please avoid
accessing data that is not yours, avoid destructive testing, and give maintainers a chance to release a fix before
public disclosure.

## What to expect

- Confirmation that the report was received.
- An assessment of severity and affected versions.
- A fix (with regression tests) and a coordinated disclosure note in `CHANGELOG.md`/release notes where appropriate.

## Scope notes

- ReadSage is designed to bind to `127.0.0.1`. Exposing it to a network without additional protection is outside the
  intended deployment model.
- Stored credential files and the local data directory are protected by operating-system permissions; an attacker who
  already controls your OS user account is outside the threat model.
- Issues that require the user to manually paste a malicious Markdown document are still in scope if they lead to
  script execution, credential exposure or unexpected network requests — ReadSage sanitises rendered Markdown and
  requires explicit confirmation for AI/GitHub actions.

See [docs/SECURITY.md](docs/SECURITY.md) for the controls currently implemented.
