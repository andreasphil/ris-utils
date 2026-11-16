# Instructions

This project is a mono-repo including both the backend and frontend for the NeuRIS Portal, an application for accessing laws, court decisions, and related literature from the federal government in Germany.

- API spec: `frontend/src/public/openapi.json`
- Frontend-specific conventions (data loading, E2E and unit tests, `ui/` components): `frontend/AGENTS.md`

## Good to know

For all changes you make, ensure type checking and tests still pass. If existing tests are starting to fail after making changes, ask before changing them. Test fixtures for E2E tests can be found in `backend/e2e-data`. Assume the backend, frontend dev server, Docker services, etc. are running. If they're not, pause and ask me to start them instead of attempting to run them yourself. Similarly, if a large amount of unrelated tests fail due to data mismatches, stop and let me know (likely I forgot to run the backend with local test data).

Ticket IDs: you will often be told the ticket number, otherwise you can usually get it from the branch name, where it's used as a prefix. Ticket numbers are shaped like `RISDEV-<number>`, e.g. `RISDEV-4711`, and branch: `risdev-4711-some-task`.

<!-- OPENWIKI:START -->

## OpenWiki

This repository has a generated `openwiki/` evidence index. It is optional just-in-time context, not required startup reading.

- Do not enumerate, preload, or search wikis at task start. Use retrieval when the user asks for it, when unfamiliar architecture or dependency behavior materially affects the task, or when source inspection leaves an important uncertainty. Stop once the question is grounded.
- When those conditions apply and OpenWiki retrieval tools are available, use `openwiki_search` for just-in-time context and `openwiki_read` for the relevant complete sections. If search returns `workspace_required`, ask which listed workspace to use and retry with its ID.
- Use `openwiki_list_workspaces` or `openwiki_list_wikis` when workspace membership itself needs to be discovered.
- If the retrieval tools are unavailable, read `openwiki/quickstart.md` and follow its links to the relevant pages.
- Treat source code and tests as authoritative. A brief's unknowns and review items are verification gaps, not automatic requirements.
- Prefer the narrowest quiet validation that proves the changed behavior. Preserve complete failure output.

Use the repository's documented maintenance process to refresh generated pages after source changes. Check its configuration and completed runs before relying on automatic updates. Do not hand-edit generated OpenWiki pages unless explicitly asked; prefer updating source code/docs and letting OpenWiki regenerate.

<!-- OPENWIKI:END -->
