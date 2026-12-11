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
URIs, JWT secrets, SMTP credentials, or admin passwords in any `VITE_*`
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
| `ADMIN_NAME` | Explicit administrator seed name |
| `ADMIN_EMAIL` | Explicit administrator seed email |
| `ADMIN_PASSWORD` | Explicit administrator seed password |
| `SMTP_HOST` | SMTP server |
| `SMTP_PORT` | SMTP port |
| `SMTP_SECURE` | `true` for implicit TLS; `false` requires STARTTLS |
| `SMTP_USER` | SMTP username |
| `SMTP_PASSWORD` | SMTP credential or app password |
| `SMTP_FROM` | Verified sender name/address |

For Gmail, use `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, and
`SMTP_SECURE=false` (STARTTLS). Set `SMTP_USER` to the Gmail account and
`SMTP_PASSWORD` to a Google App Password; never use the normal Gmail password.
Set `SMTP_FROM` to a sender address authorized for that account. These values
belong only in backend secrets, never in Vercel variables. The six-digit
registration OTP expires in five minutes. The backend accepts a send only
after Nodemailer reports that the SMTP transport accepted the recipient; this
does not independently prove inbox placement.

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

**Free-plan limitation:** Render blocks outbound traffic on ports 25, 465, and
587. This application currently uses Gmail SMTP on port 587, so OTP email
delivery will fail on Render Free even though the API service can run. To keep
OTP working without paid compute, configure the existing SMTP variables for a
provider that supports a Render-permitted submission port (for example 2525)
and verify it before relying on registration. Gmail SMTP does not provide that
port. The Blueprint leaves `SMTP_HOST`, `SMTP_PORT`, and `SMTP_SECURE` as
private service settings so you can select a compatible SMTP relay without
changing application code. Do not change to a different email integration
without updating and testing the application.

Render's official documentation describes Free services as usable without a
payment method; if included usage is exceeded, services/builds are suspended
instead of billed when no payment method is on file. Account-specific identity
or anti-abuse checks can still apply.

To create the service:

1. Push the reviewed changes to the GitHub branch you want deployed. Do not
   commit `server/.env`.
2. In Render, choose **New → Blueprint**, connect the GitHub repository, and
   select that branch.
3. Enter `MONGODB_URI` and all SMTP settings (`SMTP_HOST`, `SMTP_PORT`,
   `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`) privately when
   prompted. For Gmail, port 587 will not work on Free. The Blueprint
   generates `JWT_SECRET` and sets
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
   dedicated non-production accounts and data. Verify SMTP using a test inbox.

Do not use real production users or destructive production records for
verification. This repository does not currently have an isolated production
integration test account/database configured.

The automated OTP/API tests use in-memory model doubles and mocked SMTP; they
do not connect to MongoDB Atlas or send mail. Before an end-to-end account
creation test, privately configure a dedicated isolated MongoDB test database
and a test inbox that you control. Do not point automated or destructive tests
at the production Atlas URI. The SMTP connection can be checked without
sending mail with `npm run smtp:verify --prefix server`; a controlled email
test must be sent only to your own test inbox.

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
- **Signup email fails:** configure the backend Gmail SMTP variables and
  Google App Password, then run `npm run smtp:verify --prefix server`. Check
  the private server logs for the generic delivery-failure notice; OTPs and
  SMTP credentials are not logged.
- **Database connection fails:** verify backend-only MongoDB configuration
  and network access. Never copy the URI into frontend settings.
