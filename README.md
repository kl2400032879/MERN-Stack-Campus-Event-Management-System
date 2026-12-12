# CampusConnect

CampusConnect helps students discover campus events, register for activities,
and connect with their campus community. Administrators can publish and manage
events and review participant lists.

## Problem being solved

Campus event information can be scattered across announcements and channels,
making it difficult for students to discover activities and for organizers to
track attendance. CampusConnect brings event discovery, registration, and
administrator event management into one application.

## Features

- Responsive landing page and public event discovery.
- Student registration gated by a five-minute email OTP, login, profile
  management, and cookie-based sessions.
- Student dashboards with event registrations and cancellation.
- Admin-only event management, status changes, participant statistics/search,
  CSV export, and attendance marking.
- MongoDB persistence with event capacity and registration constraints.

## Stack

- Client: React, Vite, React Router, Axios, and Lucide React.
- Server: Node.js, Express, Mongoose, MongoDB, bcryptjs, JWT, and Google APIs.
- Tests: Node.js built-in test runner and stubbed model/API tests.

## Project structure

```text
client/
  src/api/          Axios client and event requests
  src/auth/         Cookie-backed session state
  src/              Landing page, student pages, and admin dashboard
server/
  src/config/       Database, authentication, and email delivery configuration
  src/middleware/   Authentication and role authorization
  src/models/       User, email OTP, event, and registration schemas
  src/routes/       Feature routes, validation, and controller handlers
  src/scripts/      Admin provisioning and sample-event seed commands
  test/             HTTP, model, and seed tests
```

For this existing compact app, request-controller handlers stay with their
resource routes; shared authentication, database configuration, and models
remain in separate modules.

## Requirements and setup

For Vercel frontend setup, current project URLs, and the complete route
inventory, see [DEPLOYMENT.md](./DEPLOYMENT.md),
[PROJECT_URLS.md](./PROJECT_URLS.md), and
[API_DOCUMENTATION.md](./API_DOCUMENTATION.md).

Use a supported Node.js release and npm. MongoDB must be reachable for normal
server operation. A MongoDB replica set or sharded deployment is needed for
multi-document transactions; standalone MongoDB uses atomic capacity updates
with compensation.

Install dependencies from the repository root:

```sh
npm install --prefix server
npm install --prefix client
```

Create `server/.env` from `server/.env.example`, then replace the placeholders:

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection URI and database name |
| `JWT_SECRET` | Yes | Random secret of at least 32 characters; do not use the example placeholder |
| `CLIENT_URL` | Production required | Exact frontend origin allowed by credentialed CORS |
| `CLIENT_ORIGIN` | No | Legacy alternate origin setting if `CLIENT_URL` is unset |
| `AUTH_COOKIE_SAME_SITE` | No | `none` by default in production for cross-site hosting; use `lax` when both apps share a site |
| `PORT` | No | API port; defaults to `5000` |
| `ADMIN_NAME` | Optional seed only | Administrator display name; defaults to `Campus Administrator` |
| `ADMIN_EMAIL` | Required for manual seed | Administrator email |
| `ADMIN_PASSWORD` | Required for manual seed | Strong password; never logged or committed |
| `GOOGLE_CLIENT_ID` | Student signup | Google OAuth 2.0 client ID |
| `GOOGLE_CLIENT_SECRET` | Student signup | Google OAuth 2.0 client secret |
| `GOOGLE_REFRESH_TOKEN` | Student signup | OAuth refresh token with Gmail send permission |
| `GMAIL_USER` | Student signup | Gmail mailbox authorized by the OAuth credentials |
| `VITE_API_BASE_URL` | Client deployment | Public HTTPS backend API URL ending in `/api` |

URL-encode reserved characters in the MongoDB password (for example, `@` as
`%40`). Never commit `server/.env`, credentials, or production data.
The client accepts `VITE_API_BASE_URL` in `client/.env`; it uses
`http://localhost:5000/api` only in development when the variable is unset.
Production builds must use a public HTTPS API URL ending in `/api`.
Copy `client/.env.example` to `client/.env` if you need to change that URL.
Enable the Gmail API in a Google Cloud project, configure an OAuth consent
screen and OAuth client, then obtain a refresh token with the
`https://www.googleapis.com/auth/gmail.send` scope. Configure the four
`GOOGLE_*`/`GMAIL_USER` values in `server/.env`. Keep the client secret and
refresh token in the local environment file or backend secret store; never put
them in client configuration or commit them.

Start the API and frontend in separate terminals:

```sh
npm run dev --prefix server
npm run dev --prefix client
```

The API listens on port `5000` by default and exposes `GET /api/health`.
Changes to `.env.example` do not affect a running server.

## Authentication

Authentication endpoints:

- `POST /api/auth/register`, `POST /api/auth/verify-email`,
  `POST /api/auth/resend-verification`, and `POST /api/auth/login`
- `GET /api/auth/me` and `GET /api/auth/profile`
- `PATCH /api/auth/profile`
- `POST /api/auth/logout`

Students sign in at `/login`; administrators use `/admin/login`. The backend
checks the account role against the selected login type before issuing a
session. Both login pages use the same credentials endpoint.

Public registration always creates a student; clients cannot choose an account
role. Sessions use a JWT in an `HttpOnly` cookie, marked `Secure` in
production. `SameSite` is configured for the frontend/backend domain
arrangement. The frontend sends credentialed requests. Admin-only API
operations enforce the role on the server, not just in the client.
Protected API responses with an invalid or expired session clear the client
session and return the user to the appropriate sign-in flow; the server still
verifies every JWT and database-backed role.

Before registration, `POST /api/auth/send-otp` sends a cryptographically
random six-digit code through the Gmail API using OAuth 2.0. The code is
HMAC-hashed in the `EmailOtp` collection, expires after five minutes, permits five verification
attempts, and can be resent once per minute (up to five sends per hour for an
email). MongoDB TTL cleanup removes expired challenge records later; every
verification request also checks expiry directly.

`POST /api/auth/verify-otp` returns a short-lived registration capability only
after a correct code. The capability is stored hashed, tied to that email and
registration purpose, and atomically consumed by `POST /api/auth/register`.
Registration cannot choose an account role; the backend creates a student,
hashes the password, and then issues the existing HttpOnly session cookie.
Responses never return OTPs, password hashes, or stored challenge hashes.

The send response deliberately uses the same generic message for registered
and eligible email addresses to reduce account enumeration. For eligible
addresses it is returned only after the Gmail API accepts the request. This
does not guarantee inbox delivery. The frontend shows the OTP form, expiry
countdown, resend cooldown, and account fields only
after verification. `POST /api/auth/verify-email` and
`POST /api/auth/resend-verification` remain for pending legacy accounts and
email changes; email changes continue to sign out and require verification.

Use `/register` to demonstrate the new flow. Configure Gmail OAuth credentials
in the private `server/.env` or backend secret store; never put them in
frontend variables. Gmail API requests use HTTPS, so they work with the
existing Render Free web service without SMTP egress.
See [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) for request and response
shapes, and [PROJECT_AUDIT_REPORT.md](./PROJECT_AUDIT_REPORT.md) for the
verified implementation and remaining external checks.

To explicitly provision an administrator, set `ADMIN_EMAIL` and
`ADMIN_PASSWORD` in `server/.env`. `ADMIN_NAME` is optional and defaults to
`Campus Administrator`. Confirm `MONGODB_URI` points to the intended database,
then run this command manually:

```sh
npm run seed:admin --prefix server
```

The seed command is not part of startup or deployment. It is safe to rerun for
an existing administrator and refuses to promote or replace an existing
non-admin account. Never commit `server/.env` or real credentials.

## Events and administration

- `GET /api/events` lists upcoming published events and accepts `search`,
  `category`, `from`, and `to` filters. The same shared list is returned
  regardless of which student is signed in.
- `GET /api/events/:eventId` returns upcoming published event details without
  requiring login; registration still requires a student session.
- `GET /api/events/manage` lists all events for administrators.
- `POST /api/events`, `PATCH /api/events/:eventId`, and
  `DELETE /api/events/:eventId` are administrator-only.
- `GET /api/events/:eventId/participants` returns attendee details and
  capacity statistics for administrators.
- `PATCH /api/events/:eventId/participants/:registrationId/attendance` lets an
  administrator mark an active participant present or absent.

The admin dashboard summarizes event and registration totals, upcoming
published events, and completed events. Attendance is stored on the existing
unique registration record, so repeated marks update that record rather than
creating duplicate attendance entries.

Event creation requires title, description, category, location/venue,
`startAt`, registration deadline, and capacity. Organizer and image URL are
optional; images are referenced by an HTTP(S) URL rather than uploaded.
New events default to draft and must be published before students can see them.

Events with registration history cannot be deleted; change their status
instead. Event capacity cannot be reduced below its current active
registration count.

### Seed sample campus events

`GET /api/events` and Explore Events show only published events. To insert five
upcoming sample events into the database selected by `MONGODB_URI`, configure
that variable in `server/.env` and run:

```sh
npm run seed:events --prefix server
```

The script uses stable event IDs and insert-only upserts, so rerunning it does
not add duplicates or overwrite existing events. It is a manual command and
does not run automatically during server startup or deployment. Confirm that
`MONGODB_URI` points to the intended database before running it.

## Demo and screenshots

The [deployed frontend](https://client-xi-six-84.vercel.app) is also listed in
[PROJECT_URLS.md](./PROJECT_URLS.md). The backend production URL is unavailable,
so the deployed site is not verified end-to-end with a live API. No screenshot
assets are included in this repository.

## Database models and architecture

- **User:** name, normalized unique email, password hash, role, and Mongoose
  timestamps, plus email verification state. The password hash and OTP
  challenge fields are excluded from normal queries; the code itself is never
  stored, only an HMAC hash with an expiry and attempt count.
- **Event:** title, description, category, location/venue, `startAt` (date and
  time as one timezone-aware timestamp), registration deadline, optional
  organizer and HTTP(S) image URL, capacity, registered count, status, and
  timestamps.
- **Registration:** references a user and event, has a registered/cancelled
  status and attendance state, and uses `createdAt` as its registration date.
  A unique compound index on event and user prevents duplicate records.

The request path is:

```text
React pages
  -> Axios (VITE_API_BASE_URL, withCredentials)
  -> Node.js + Express app (CORS, JSON parsing, cookies, centralized errors)
       -> feature routes and authentication/role middleware
            -> Mongoose models -> MongoDB Atlas
       -> Gmail API (OAuth 2.0 over HTTPS) -> student's email inbox
```

The React app never connects directly to MongoDB. Express validates requests,
checks the user's cookie and role, and then uses Mongoose to read or update
records. The frontend receives only JSON responses and safe user fields.

## Event registrations

Authenticated students can list their registrations with `GET /api/registrations`,
register for an event with `POST /api/registrations/:eventId`, and cancel before
the event starts with `DELETE /api/registrations/:eventId`. Registration
requires a published event whose deadline has not passed and available
capacity. Capacity updates are atomic; replica-set and sharded MongoDB
deployments use transactions, while standalone deployments use compensating
updates. Cancelled registrations can be reactivated when registration is still
open and capacity remains.

## Validation and tests

Run the backend tests and client checks from the repository root:

```sh
npm test --prefix server
node client/test/registrationCsv.test.js
npm run lint --prefix client
npm run build --prefix client
```

The backend tests exercise validation, authentication/authorization, event
management, registration deadlines, cancellation, duplicate registration,
capacity compensation, event seeding, and concurrent capacity reservations.
API tests stub model operations and do not write to Atlas or a production
database. Run the commands above after changes; do not run automated tests
against the configured production database. If Node cannot spawn test workers
in a restricted environment, run backend test files directly and sequentially
from `server/` with `node test/<file>.test.js`, and run the client CSV test with
`node test/registrationCsv.test.js` from `client/`.

## Limitations and future work

- Password reset is not implemented.
- Admin seeding requires explicit local environment values and is not exposed
  through public signup.
- Live Gmail API delivery, Atlas network access, and deployed browser workflows
  have not been verified. The production backend URL is unavailable.
- Consider adding automated browser end-to-end tests, IP-based rate limiting,
  and operational monitoring before production deployment.

## Code0-assisted development and verification

Code0 assisted with implementation and review in these areas:

| Task | Code0 assistance | Verification evidence and outcome |
| --- | --- | --- |
| OTP registration and email | Traced registration and implemented the existing Gmail API transport and safe diagnostics. | Mocked Gmail success, error, and configuration tests run with the backend suite. No live delivery or inbox receipt was verified. |
| Student event registration | Assisted with authenticated registration, duplicate protection, cancellation, and race-safe capacity updates. | Backend tests cover duplicate requests, cancellations, capacity limits, and concurrent attempts with test doubles; no live Atlas writes were made. |
| Admin event operations | Assisted with role-protected event management, participant filters, and CSV export. | Backend authorization and event-route tests plus client lint/build were run. No production admin account or deployment was tested. |
| Explore Events seed data | Added stable IDs and insert-only upserts for five upcoming published events. | Seed tests verified insertion, an unchanged rerun, and disconnection after a write failure. The seed command was not run against production. |

Verification evidence recorded for this assessment is limited to repository
review and automated tests, lint, and build commands. No live database,
email-delivery, or production API verification is claimed.

## Project walkthrough for an assessment

### Authentication and account roles

`server/src/routes/auth.js` validates registration and login requests.
Registration never accepts a role and creates a student only after verified
email proof. Passwords are hashed with bcrypt before storage. The server sends
a six-digit OTP through `server/src/config/email.js`; it stores an HMAC hash
rather than the code, enforces an expiry and attempt limit, and consumes a
short-lived verification capability when creating the student. The existing
JWT cookie is issued after successful registration.
`client/src/auth/SessionProvider.jsx` sends credentialed Axios requests and asks
`GET /api/auth/me` for the current safe user object and shares it through
React context. `server/src/middleware/auth.js` verifies the token and
`requireRole` protects admin APIs. Admins are created only with the seed
command, not public signup.

Demonstration: configure Gmail OAuth and an isolated database, open `/register`,
retrieve the code from the test inbox, verify it on the registration page, and
complete the remaining account fields. Then show that the created student can
log in. Separately sign in at `/admin/login` with an admin account created
using the seed command. Show that the admin can open `/admin`, while a student
cannot access administrator APIs.

### Events and registration workflow

`server/src/routes/events.js` validates event fields and serves public search,
details, admin CRUD, and participant statistics. `client/src/Events.jsx` renders
API-backed event cards; `client/src/RoutePages.jsx` handles search, event
details, registration, profile editing, and the student's registration list.
`client/src/AdminDashboard.jsx` creates and edits events, publishes them, and
loads participants.

The registration route in `server/src/routes/registrations.js` uses the unique
event/user index to reject duplicates. It reserves capacity with a conditional
atomic update. Replica-set deployments use MongoDB transactions; standalone
deployments use compensating updates if the registration record fails. The
same approach protects cancellation from leaving the event count inconsistent.

Demonstration: create and publish an event as admin, find it on `/events`, open
its details as a student, register, and show the entry on `/dashboard`. Try a
second registration to demonstrate duplicate protection, then cancel before
the event starts.

### Important implementation choices

- **Mongoose timestamps:** provide creation/update dates without duplicating
  timestamp logic in every route.
- **One `startAt` timestamp:** keeps date and time together with a timezone,
  avoiding separate date/time fields drifting apart.
- **HttpOnly cookie instead of browser storage:** prevents client-side
  JavaScript from reading the session token. Production cookies are Secure.
- **Hashed, expiring email OTP:** verifies control of the signup email without
  storing the code or allowing it to be reused indefinitely.
- **Role checks on the server:** hiding a dashboard link is only a UI detail;
  `authenticate` and `requireRole` enforce access on each protected API.
- **Atomic capacity reservation:** prevents simultaneous requests from
  registering more students than the event capacity.
- **Stubbed API tests:** verify HTTP behavior without touching Atlas. A real
  database write is demonstrated manually with a configured, non-production
  account and event.

### Likely interview questions

1. **Why hash passwords instead of encrypting them?**
   Passwords should not be recoverable. bcrypt uses a salt and deliberately
   slow hashing so a stolen password database is harder to crack.
2. **How does a protected API request work?**
   The browser sends the HttpOnly cookie with Axios. Authentication middleware
   verifies the JWT, loads the current user, and role middleware checks access.
3. **Why can’t a student make themselves an admin?**
   Public registration rejects a role field and always creates a student.
   The admin role is granted only by the explicit seed script.
4. **How are duplicate registrations prevented?**
   The API checks existing registrations and the database has a unique
   `{ event, user }` index. The index also protects against concurrent requests.
5. **How is event capacity kept accurate?**
   A conditional MongoDB update reserves a seat only while
   `registeredCount < capacity`. Registration and cancellation use a transaction
   when supported, otherwise they compensate if the paired update fails.
6. **Why is the API base URL configurable?**
   `VITE_API_BASE_URL` lets the same frontend build target local development or a
   deployed API without hardcoding the server address in every request.
7. **How does signup email verification work?**
   Express generates a short-lived code, stores only an HMAC hash and sends the
   code using the Gmail API. The user must verify it before login; the
   server limits attempts and resend frequency.
8. **What remains before production deployment?**
   Verify Gmail API delivery, add browser end-to-end coverage and broader rate
   limiting, and verify HTTPS, CORS, and Atlas network access for the actual
   deployment environment.
