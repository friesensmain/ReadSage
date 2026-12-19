## Summary

<!-- What does this PR change and why? -->

## Type of change

- [ ] Bug fix
- [ ] Feature
- [ ] Documentation
- [ ] Tests / tooling / refactor

## Checklist

- [ ] Repository code is never executed by the changed code paths.
- [ ] Credentials are never returned to the browser, logged, or included in backups.
- [ ] AI generation still requires an explicit transmission preview confirmation.
- [ ] GitHub pushes still require a reviewed diff and explicit confirmation.
- [ ] UI copy and docs honestly describe heuristics and any untested behaviour.
- [ ] Added or updated tests for the change.
- [ ] Updated `README.md` / `CHANGELOG.md` / `docs/` where behaviour or limits changed.

## Verification

<!-- Paste the commands you ran and their results. -->

- [ ] `backend`: `pytest -q`, `ruff check app tests`, `mypy app --ignore-missing-imports`
- [ ] `frontend`: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`
- [ ] Optional: Playwright E2E (`npx playwright test`) / live smoke test

## Screenshots / notes

<!-- If the UI changed, include before/after screenshots. Note anything not tested live. -->
