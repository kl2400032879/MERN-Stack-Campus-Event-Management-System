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
URIs, JWT secrets, Resend API keys, or admin passwords in any `VITE_*`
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
| `RESEND_API_KEY` | Resend API key |
| `RESEND_FROM` | Sender authorized by Resend |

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

Set `RESEND_API_KEY` and `RESEND_FROM` only in backend secrets, never in
Vercel variables. For initial integration testing, use
`onboarding@resend.dev` as `RESEND_FROM`; this test sender can deliver only to
the Resend account owner's email until a custom domain is verified. The
six-digit registration OTP expires in five minutes. The backend treats a
successful Resend API response as accepted, which does not independently prove
inbox placement.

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

Email delivery uses Resend's HTTPS API, not SMTP, so Render's restrictions on
outbound SMTP ports do not apply. Add `RESEND_API_KEY` and `RESEND_FROM` to the
backend service's private environment. The test sender
`onboarding@resend.dev` is restricted to the Resend account owner's email
until a custom domain is verified.

Render's official documentation describes Free services as usable without a
payment method; if included usage is exceeded, services/builds are suspended
instead of billed when no payment method is on file. Account-specific identity
or anti-abuse checks can still apply.

To create the service:

1. Push the reviewed changes to the GitHub branch you want deployed. Do not
   commit `server/.env`.
2. In Render, choose **New → Blueprint**, connect the GitHub repository, and
   select that branch.
3. Enter `MONGODB_URI`, `RESEND_API_KEY`, and `RESEND_FROM` privately when
   prompted. The Blueprint generates `JWT_SECRET` and sets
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
   dedicated non-production accounts and data. Verify Resend delivery using a
   permitted test inbox.

Do not use real production users or destructive production records for
verification. This repository does not currently have an isolated production
integration test account/database configured.

The automated OTP/API tests use in-memory model doubles and mocked Resend
responses; they
do not connect to MongoDB Atlas or send mail. Before an end-to-end account
creation test, privately configure a dedicated isolated MongoDB test database
and a test inbox that you control. Do not point automated or destructive tests
at the production Atlas URI. A controlled email test must be sent only to an
inbox you control. No live Resend request or inbox delivery is verified by the
automated suite.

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
- **Signup email fails:** confirm the backend `RESEND_API_KEY` and
  `RESEND_FROM` settings in the private environment and check the sanitized
  provider diagnostics in the server logs. OTPs, recipient addresses, email
  content, and provider credentials are not logged.
- **Database connection fails:** verify backend-only MongoDB configuration
  and network access. Never copy the URI into frontend settings.
