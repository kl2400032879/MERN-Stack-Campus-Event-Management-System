# CampusConnect frontend

The React/Vite frontend uses `VITE_API_BASE_URL` for the backend API base URL,
including the `/api` path. Copy `.env.example` to `.env` for local development.
When the value is unset, localhost is used only by the Vite development server;
production API calls remain disabled until a public HTTPS URL is configured.

Run `npm run dev`, `npm run lint`, and `npm run build` from this directory.

For Vercel setup, production environment variables, and deployment status, see
[`../DEPLOYMENT.md`](../DEPLOYMENT.md) and
[`../PROJECT_URLS.md`](../PROJECT_URLS.md).
