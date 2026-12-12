# CampusConnect deployment

## Deployment status

- Frontend production URL: [https://client-xi-six-84.vercel.app](https://client-xi-six-84.vercel.app) (**deployed and verified**).
- Backend production API URL: **Not provided or verified.**
- Local frontend: `http://localhost:5173/` (served successfully during this session).
- Local API: `http://localhost:5000/api` (not running during browser verification).

The production frontend currently has no `VITE_API_BASE_URL`; browser requests
to the API are intentionally disabled. The static frontend is deployed, but
registration, login, events, database, and email workflows are pending backend
deployment and configuration.

No authenticated Render connection or backend service URL was available to
inspect. There was no Render configuration in the repository before this
change; `render.yaml` now describes the backend service.

## Vercel frontend

The React/Vite frontend is in `client/`. Set the Vercel project's **Root
Directory** to `client`, select the Vite framework preset, and use:

| Setting | Value |
| --- | --- |
| Install command | `npm install` |
| Build command | `npm run build` |
| Output directory | `dist` |

[`client/vercel.json`](./client/vercel.json) rewrites SPA paths to `index.html`
so direct navigation and refreshes work on React Router routes.

Set the following Vercel **Production** environment variable after the backend
has a verified public URL:

| Variable | Value | Secret? |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `https://<backend-host>/api` | No; this is bundled into the public frontend |

Use the backend's real HTTPS origin and include `/api`. Do not put database
URIs, JWT secrets, Google OAuth credentials, or admin passwords in any `VITE_*`
variable. Vite embeds `VITE_*` values in client assets.

For local development, copy `client/.env.example` to `client/.env`. The code
uses the localhost API only in Vite development mode. Production builds reject
localhost and non-HTTPS API URLs. If no production API URL is configured, API
calls are disabled with a visible configuration message; the static frontend
can still be deployed, but application workflows will not function.

## Backend environment

Configure these only in the backend host's secret/environment settings.
Descriptions only; never commit their values.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection URI and database |
| `JWT_SECRET` | Random session-signing secret, at least 32 bytes |
| `CLIENT_URL` | Exact deployed frontend origin allowed by credentialed CORS |
| `CLIENT_ORIGIN` | Legacy alternate for `CLIENT_URL`; prefer `CLIENT_URL` |
| `AUTH_COOKIE_SAME_SITE` | Optional `lax` for same-site subdomains; production defaults to `none` |
| `PORT` | Backend listening port |
| `ADMIN_NAME` | Optional name for a manual administrator seed; defaults to `Campus Administrator` |
| `ADMIN_EMAIL` | Required only when manually provisioning an administrator |
| `ADMIN_PASSWORD` | Required only when manually provisioning an administrator |
| `GOOGLE_CLIENT_ID` | OAuth 2.0 client ID for the Google Cloud project |
| `GOOGLE_CLIENT_SECRET` | OAuth 2.0 client secret; keep private |
| `GOOGLE_REFRESH_TOKEN` | OAuth refresh token granted the Gmail send scope; keep private |
| `GMAIL_USER` | Gmail mailbox authorized by the OAuth credentials |

### Manual administrator provisioning

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the backend environment, and
optionally set `ADMIN_NAME`. Verify that `MONGODB_URI` targets the database
where the administrator should exist, then run:

```sh
npm run seed:admin --prefix server
```

This is an explicit, one-time operation; neither `npm start` nor the Render
Blueprint runs it. Rerunning leaves an existing administrator unchanged and
refuses to promote an existing student account. Never place the password in
frontend variables or commit it. Remove the one-time admin password from the
environment after provisioning.

Enable the Gmail API in Google Cloud, configure an OAuth consent screen and
OAuth client, and obtain a refresh token with the
`https://www.googleapis.com/auth/gmail.send` scope. Set all four variables
only in backend secrets, never in Vercel variables. `GMAIL_USER` must be the
mailbox authorized by the OAuth credentials and is used as the sender. Gmail
API sends over HTTPS; a successful API response means Gmail accepted the
message for processing, not that it reached the inbox.

`CLIENT_URL` must be the exact frontend origin, without a path or trailing
slash. The backend allows that origin with credentials and rejects production
write requests without the matching `Origin`. Do not use wildcard CORS with
cookies.

## Render backend

The root [`render.yaml`](./render.yaml) defines a Node web service using
the `free` compute plan, `server/`, `npm ci`, `npm start`, and `/api/health`.
It is the only service in the Blueprint; there are no Render databases,
workers, or other paid resources. Render supplies `PORT`; the server listens
on that value.

The backend sends OTP email through the Gmail API over HTTPS, so it does not
depend on SMTP egress and works with Render Free services. The Render Blueprint
prompts for `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`GOOGLE_REFRESH_TOKEN`, and `GMAIL_USER`; supply these as backend environment
values and never expose them in frontend settings.

Render's official documentation describes Free services as usable without a
payment method; if included usage is exceeded, services/builds are suspended
instead of billed when no payment method is on file. Account-specific identity
or anti-abuse checks can still apply.

To create the service:

1. Push the reviewed changes to the GitHub branch you want deployed. Do not
   commit `server/.env`.
2. In Render, choose **New → Blueprint**, connect the GitHub repository, and
   select that branch.
3. Enter `MONGODB_URI` and the four Gmail OAuth/Gmail user variables privately
   when prompted. The Blueprint generates `JWT_SECRET` and sets
   `CLIENT_URL=https://client-xi-six-84.vercel.app`.
4. After the service is Live, verify `https://<actual-render-host>/api/health`.
   Use only the URL Render actually assigns.
5. Set Vercel Production `VITE_API_BASE_URL` to that verified HTTPS URL ending
   in `/api`, then redeploy the frontend.

## Cookies and cross-origin requests

The API client uses Axios `withCredentials: true`. The session cookie is
HttpOnly and Secure in production. `SameSite=None` is the production default
for a frontend and API on different sites; it requires HTTPS. If both services
use subdomains of the same registrable domain, set `AUTH_COOKIE_SAME_SITE=lax`.
The backend checks `Origin` on production write methods as CSRF protection.

Browser privacy settings may block third-party cookies for unrelated domains.
For the most reliable session behavior, use HTTPS custom domains under the same
registrable domain, configure the exact frontend origin in `CLIENT_URL`, and
verify login persistence in the target browsers.

## Deploy and verify

1. Authenticate with Vercel using the supported CLI/browser sign-in flow.
2. Deploy from the `client/` directory, or link the Vercel project with its
   root directory set to `client/`.
3. Record the actual production URL printed by Vercel in `PROJECT_URLS.md`.
4. Configure that exact frontend origin as backend `CLIENT_URL`.
5. Once the backend URL is verified, set `VITE_API_BASE_URL` in Vercel and
   redeploy the frontend.
6. Follow the route and API inventory in `API_DOCUMENTATION.md`. Verify
   direct refreshes on `/events`, `/register`, `/login`, and other SPA routes.
7. Test login persistence, event operations, and role restrictions with
   dedicated non-production accounts and data. Verify Gmail API delivery
   using a test inbox you control.

Do not use real production users or destructive production records for
verification. This repository does not currently have an isolated production
integration test account/database configured.

The automated OTP/API tests use in-memory model doubles and a mocked Gmail API;
they do not connect to MongoDB Atlas or send mail. Before an end-to-end account
creation test, privately configure a dedicated isolated MongoDB test database
and a test inbox that you control. Do not point automated or destructive tests
at the production Atlas URI. A controlled email test must be sent only to an
inbox you control. No live Gmail API request or inbox delivery is verified
by the automated suite.

## Troubleshooting

- **API configuration message:** set `VITE_API_BASE_URL` to the verified HTTPS
  backend URL ending in `/api`, then redeploy.
- **CORS error:** set backend `CLIENT_URL` to the exact Vercel origin. Redeploy
  the backend after changing it.
- **Login succeeds but refresh loses the session:** check HTTPS, credentialed
  CORS, the cookie's Secure/SameSite attributes, and browser third-party cookie
  policy. Prefer same-site custom domains.
- **Nested route returns 404:** confirm Vercel root is `client/` and
  `client/vercel.json` is included in the deployment.
- **Signup email fails:** confirm all four Gmail OAuth environment values,
  verify the refresh token has the Gmail send scope, and check the sanitized
  Gmail API diagnostics in server logs. OTPs, recipient addresses, email
  content, and OAuth credentials are not logged.
- **Database connection fails:** verify backend-only MongoDB configuration
  and network access. Never copy the URI into frontend settings.
