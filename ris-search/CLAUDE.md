# Instructions

This project is a mono-repo including both the backend and frontend for the NeuRIS Portal, an application for accessing laws, court decisions, and related literature from the federal government in Germany.

- API spec: `frontend/src/public/openapi.json`
- Frontend-specific conventions (data loading, E2E and unit tests, `ui/` components): `frontend/CLAUDE.md`

## Good to know

For all changes you make, ensure type checking and tests still pass. If existing tests are starting to fail after making changes, ask before changing them. Test fixtures for E2E tests can be found in `backend/e2e-data`. Assume the backend, frontend dev server, Docker services, etc. are running. If you find they're not, pause and ask me to start them instead of attempting to run them yourself. Similarly, if a large amount of unrelated tests fail due to data mismatches, stop and let me know (likely I forgot to run the backend with local test data).

Ticket IDs: you will often be told the ticket number, otherwise you can usually get it from the branch name, where it's used as a prefix. Ticket numbers are shaped like `RISDEV-<number>`, e.g. `RISDEV-4711`, and branch: `risdev-4711-some-task`.

<!-- OPENWIKI:START -->

## OpenWiki

@AGENTS.md

<!-- OPENWIKI:END -->
