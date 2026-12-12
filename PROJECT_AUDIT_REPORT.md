# CampusConnect OTP implementation and verification report

## Result

The pre-registration email OTP workflow is implemented in the existing auth
router and registration page. Automated tests verify the API behavior using
in-memory model doubles and mocked mail delivery. The complete external
acceptance flow is **not yet verified**, so the system must not be described as
production-ready.

## Implemented

- `POST /api/auth/send-otp` validates and normalizes email, generates a
  cryptographically random six-digit OTP, stores only a purpose-bound HMAC
  hash, and sends through the Gmail API using OAuth 2.0.
- OTPs expire after five minutes, allow five failed attempts, are single-use,
  and are invalidated on a permitted resend. Sending is limited to once per
  minute and five times per email per hour.
- The MongoDB `EmailOtp` schema has a unique email/purpose index and a TTL
  cleanup index. Expiration is checked in application logic; TTL cleanup is
  asynchronous and is not treated as an authorization check.
- `POST /api/auth/verify-otp` returns a random short-lived registration
  capability after successful verification. MongoDB stores only its hash.
- `POST /api/auth/register` requires and atomically consumes that capability,
  creates a verified student with a bcrypt password hash, and issues the
  existing HttpOnly session cookie. Client-supplied roles remain rejected.
- The registration UI now collects email first, then OTP, and only reveals the
  account fields after verification. It includes a five-minute countdown,
  resend cooldown, loading/disabled states, and mobile layout.
- Existing login, admin seed, session, and profile email-change verification
  routes remain in place. The legacy email verification lifetime is also five
  minutes.
- Email HTML/text is CampusConnect branded. OAuth credentials and OTPs are
  not logged or returned by the API. Gmail API errors are surfaced with a
  sanitized response.
- Added a root `render.yaml` Blueprint for the existing API, private Render
  secrets, production CORS origin, and `/api/health`.

## Executed verification

| Check | Result |
| --- | --- |
| Backend automated suite | Passed: 60 tests when the nine test files were run directly and sequentially. `npm test --prefix server` could not start Node's test workers in this restricted environment (`spawn EPERM`). |
| Client CSV tests | Passed: 2 tests when run directly with `node test/registrationCsv.test.js` from `client/`. |
| OTP API tests | Passed with in-memory models and a mocked Gmail API |
| Frontend ESLint | Passed |
| Frontend Vite production build | Passed |
| Local browser workflow | Not verified in this assessment run |
| Gmail API live email delivery | Not tested |

Node's standard `npm test --prefix server` command failed before test execution
because this environment denied worker-process creation (`spawn EPERM`). Running
each backend test file directly and sequentially passed all 60 tests. The
frontend lint and production build also passed. No live OTP endpoint was
exercised in a browser. Automated tests do not establish actual MongoDB behavior
or Gmail inbox receipt.

## External acceptance checks still required

- **Gmail API:** Live email delivery has not been verified. Configure the
  four Google OAuth/Gmail variables privately and send a controlled test only
  to an inbox you control.
- **MongoDB Atlas:** No isolated test database is configured. No Atlas
  connection or database writes were attempted. Privately configure a
  dedicated non-production test database before testing persistence; do not
  use the production URI for destructive tests.
- **Production integration:** The backend production URL is unavailable, the
  Render service could not be inspected without an authenticated Render
  connection or service URL. The Vercel `VITE_API_BASE_URL` is not configured,
  and the current Vercel deployment predates this OTP implementation. The
  updated frontend has not been deployed. Do not test with real users or
  production records.

## Private configuration checklist

1. In `server/.env` or the backend host's secret manager, set
   `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, and
   `GMAIL_USER`.
2. Set `MONGODB_URI` to a dedicated test database for end-to-end testing, and
   keep the production Atlas URI separate.
3. Configure and deploy the backend with `CLIENT_URL` set to the exact Vercel
   origin.
4. Set Vercel `VITE_API_BASE_URL` to the verified HTTPS backend API URL ending
   in `/api`, then redeploy the updated `client/`.
5. Test registration through inbox receipt, OTP verification, account
   persistence across a backend restart, login, and logout using only the
   isolated database and a test inbox you control.

Current deployment details remain in [PROJECT_URLS.md](./PROJECT_URLS.md) and
the operational settings are described in [DEPLOYMENT.md](./DEPLOYMENT.md).
