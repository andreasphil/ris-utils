# Sandbox

You are running inside a sandbox container. This changes some of the project instructions:

- You may start backend, frontend, and other services yourself if needed instead of asking
  - OpenSearch: `docker compose up -d --wait` in the repo root
  - Backend: `./gradlew bootRun --args='--spring.profiles.active=default,e2e'` in `backend/`
  - Frontend: `pnpm dev` in `frontend/`
- `.git` is read-only and there are no credentials in the sandbox, you can't commit, push, or branch
- Edits on the host don't trigger file watchers, so my changes might not be picked up
- You have access to all tools listed in the repos `mise.toml`
- Some tools that are available (all in read-only mode); use when asked to:
  - `gh`, e.g. for checking the PR and actions status
  - `sonar`, for listing SonarCloud validation errors (use with PR ID to read detected issues)
  - `sentry`, for checking production errors
