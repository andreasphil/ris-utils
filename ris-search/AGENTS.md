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
- Personal additions, intentionally excluded from git: everything mise, everything AI

## Legacy patterns and practices

You might see these in our code base, don't follow these for new code:

- `@DisplayName` annotation for backend tests
