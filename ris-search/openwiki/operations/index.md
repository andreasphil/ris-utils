# Files

- [Build, CI and deployment](build-ci-and-deployment.md) - How code gets from a commit to production. Covers the GitHub Actions pipeline (backend, frontend and E2E jobs, then staging → smoke tests → UAT → prototype → production through ArgoCD), container images and signing, Trivy scans and CVE pins, Sonar quality gates, licence checks, Spring profiles per environment, and the API docs pipeline.
- [Local development](local-development.md) - How to run the portal on a workstation. Covers OpenSearch with Docker Compose, the backend dev and e2e profiles and their filesystem-backed buckets (including the project-root naming requirement), the frontend dev server and .env, the nginx proxy to staging, GitHub Packages credentials, and lefthook Git hooks.
