# Files

- [Public REST API](rest-api.md) - The backend's /v1 HTTP API. Per-kind controllers return JSON-LD metadata, HTML rendered by XSLT, original XML, ZIP archives and attachments. Also covers changelog endpoints, the error format, profile-gated controllers and how the OpenAPI spec reaches the frontend.
- [API security and rate limiting](security-and-rate-limiting.md) - Who may call the backend API in which environment. Covers the per-profile Spring Security filter chains, X-Api-Key authentication in production, CORS, the CSP header, the in-memory per-IP rate limiter, and the frontend's nuxt-security headers and basic auth.
