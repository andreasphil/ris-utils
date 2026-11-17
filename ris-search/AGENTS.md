# Instructions

This project is a mono-repo including both the backend and frontend for the NeuRIS Portal, an application for accessing laws, court decisions, and related literature from the federal government in Germany.

- API spec: `frontend/src/public/openapi.json`
- Frontend-specific conventions and E2E tests: `frontend/AGENTS.md`

## Good to know

- Ensure type checking and unit tests still pass before considering a task done
- If unrelated existing tests start to fail, ask before changing them
- Assume backend, frontend dev server, Docker services, etc. are running, don't start them yourself
- Ticket IDs
  - IDs follow the pattern `RISDEV-1234`
  - Usually prefix of the branch name, e.g. `risdev-1234-feature-name`
  - `RISDEV-0000` is used as a dummy when no ticket is available
- Personal additions, intentionally excluded from git: OpenWiki, everything mise, everything AI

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
