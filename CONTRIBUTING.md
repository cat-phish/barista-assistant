# Contributing to barista-assistant

Thanks for helping with barista-assistant. This guide explains how the codebase
is organized and how changes move from idea to release.

## Project Documentation
All technical documentation lives under `docs/`:
- `docs/architecture.md` — system components, boundaries, and data flow.
- `docs/glossary.md` — definitions of domain terms used in code and UI.
- `docs/adr/` — short records explaining major architectural decisions.
- Existing behavior is documented in `docs/api/README.md` and its section guides,
  `docs/schema.md`, and `docs/timer_architecture.md`.
- `docs/specs/` is reserved for future structured specifications. Create its
  overview with the first spec. Until then, `python3 scripts/spec.py lint`
  reports zero specs. Its backlog check recognizes workflow-format entries. This project's
  numbered backlog headings fall outside that check.
- `docs/backlog.md` — planned ideas, bugs, tech debt, and open questions.

## Local Setup
1. Copy `.env.example` to `.env` (if present) and install dependencies.
2. Enable git hooks (`pre-commit install` and/or `git config core.hooksPath .githooks`).
3. Run the test suite and `python3 scripts/spec.py lint` to confirm a clean baseline.

## Branching & Pull Requests
- Always branch off `dev` using a short prefix (`feat/`, `fix/`, `perf/`, `refactor/`, `docs/`, `chore/`).
- Keep PRs small and focused on one vertical slice or bug fix.
- Update tests, generated schemas/clients, and `docs/api/` in the same PR when contracts change.
- Do not edit root `README.md` or `CHANGELOG.md` in feature PRs unless requested; note user-facing changes in `docs/CHANGELOG.md`.

## Release Pipeline
- `dev` — active integration branch (CI must stay green).
- `testing` — staging branch for real-world QA tracked in `docs/testing-checklist.md`.
- `main` — verified releases tagged from `testing`.
