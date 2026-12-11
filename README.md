# CampusConnect

CampusConnect helps students discover campus events, register for activities,
and connect with their campus community. Administrators can publish and manage
events and review participant lists.

## Features

- Responsive landing page and public event discovery.
- Student registration gated by a five-minute email OTP, login, profile
  management, and cookie-based sessions.
- Student dashboards with event registrations and cancellation.
- Admin-only event management, status changes, and participant statistics.
- MongoDB persistence with event capacity and registration constraints.

## Stack

- Client: React, Vite, React Router, Axios, and Lucide React.
- Server: Node.js, Express, Mongoose, MongoDB, bcryptjs, JWT, and Nodemailer.
- Tests: Node.js built-in test runner and stubbed model/API tests.

## Project structure

```text
client/
  src/api/          Axios client and event requests
  src/auth/         Cookie-backed session state
  src/              Landing page, student pages, and admin dashboard
server/
  src/config/       Database, authentication, and SMTP configuration
  src/middleware/   Authentication and role authorization
  src/models/       User, email OTP, event, and registration schemas
  src/routes/       Feature routes, validation, and controller handlers
  src/scripts/      Admin seed and SMTP verification commands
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
| `ADMIN_NAME` | Seed only | Name for the explicitly seeded administrator |
| `ADMIN_EMAIL` | Seed only | Email for the explicitly seeded administrator |
| `ADMIN_PASSWORD` | Seed only | Strong seed password; set only when creating the admin |
| `SMTP_HOST` | Student signup | SMTP server hostname |
| `SMTP_PORT` | Student signup | SMTP port, commonly `587` or `465` |
| `SMTP_SECURE` | Student signup | `true` for implicit TLS (usually port `465`); `false` for STARTTLS (usually port `587`) |
| `SMTP_USER` | Student signup | SMTP account username |
| `SMTP_PASSWORD` | Student signup | SMTP credential or provider-specific app password |
| `SMTP_FROM` | Student signup | Sender name and email address |

URL-encode reserved characters in the MongoDB password (for example, `@` as
`%40`). Never commit `server/.env`, credentials, or production data.
The client accepts `VITE_API_BASE_URL` in `client/.env`; it uses
`http://localhost:5000/api` only in development when the variable is unset.
Production builds must use a public HTTPS API URL ending in `/api`.
Copy `client/.env.example` to `client/.env` if you need to change that URL.
Configure SMTP values in `server/.env` before using student signup. The sample
values in `.env.example` are placeholders and will not deliver email. Check the
SMTP connection without sending a message:

```sh
npm run smtp:verify --prefix server
```

Keep the SMTP credential in the local environment file or deployment secret
store; never put it in client configuration or commit it.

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

Before registration, `POST /api/auth/send-otp` sends a cryptographically
random six-digit code through Gmail SMTP. The code is HMAC-hashed in the
`EmailOtp` collection, expires after five minutes, permits five verification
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
addresses it is returned only after SMTP accepts the recipient. The frontend
shows the OTP form, expiry countdown, resend cooldown, and account fields only
after verification. `POST /api/auth/verify-email` and
`POST /api/auth/resend-verification` remain for pending legacy accounts and
email changes; email changes continue to sign out and require verification.

Use `/register` to demonstrate the new flow. Configure Gmail with a Google
App Password in the private `server/.env` or backend secret store; never use
your Gmail account password or put SMTP values in frontend variables.
See [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) for request and response
shapes, and [PROJECT_AUDIT_REPORT.md](./PROJECT_AUDIT_REPORT.md) for the
verified implementation and remaining external checks.

To explicitly create the first administrator, set `ADMIN_NAME`, `ADMIN_EMAIL`,
and a strong `ADMIN_PASSWORD` in `server/.env`, then run:

```sh
npm run seed:admin --prefix server
```

The seed command will not overwrite an existing account. Never commit
`server/.env` or real credentials.

## Events and administration

- `GET /api/events` lists published events and accepts `search`, `category`,
  `from`, and `to` filters.
- `GET /api/events/:eventId` returns a published event.
- `GET /api/events/manage` lists all events for administrators.
- `POST /api/events`, `PATCH /api/events/:eventId`, and
  `DELETE /api/events/:eventId` are administrator-only.
- `GET /api/events/:eventId/participants` returns attendee details and
  capacity statistics for administrators.

Event creation requires title, description, category, location/venue,
`startAt`, registration deadline, and capacity. Organizer and image URL are
optional; images are referenced by an HTTP(S) URL rather than uploaded.
New events default to draft and must be published before students can see them.

Events with registration history cannot be deleted; change their status
instead. Event capacity cannot be reduced below its current active
registration count.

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
  status, and uses `createdAt` as its registration date. A unique compound
  index on event and user prevents duplicate records.

The request path is:

```text
React pages
  -> Axios (VITE_API_URL, withCredentials)
  -> Node.js + Express app (CORS, JSON parsing, cookies, centralized errors)
       -> feature routes and authentication/role middleware
            -> Mongoose models -> MongoDB Atlas
       -> Nodemailer SMTP transport -> SMTP provider -> student's email inbox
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
npm run lint --prefix client
npm run build --prefix client
```

The backend tests exercise validation, authentication/authorization, event
management, registration deadlines, cancellation, duplicate registration,
capacity compensation, and concurrent capacity reservations. API tests stub
model operations and do not write to Atlas or a production database. Live
database connectivity should be checked separately with the read-only health
and public-event requests; automated test runs do not use the configured Atlas
database. The backend tests stub model operations and do not write to Atlas or a
production database. Run the commands above after changes; do not use automated
tests against the configured production database.

## Limitations and future work

- Password reset is not implemented.
- Admin seeding requires explicit local environment values and is not exposed
  through public signup.
- SMTP delivery, Atlas network access, and browser workflows must be checked
  with the deployment-specific configuration.
- Consider adding automated browser end-to-end tests, IP-based rate limiting,
  and operational monitoring before production deployment.

## AI-assisted development

Work in this development history included:

1. Breaking the CampusConnect full-stack scope into backend, client, and
   verification phases while retaining the existing public routes.
2. Implementing and testing MongoDB models, authentication, and server-side
   role checks.
3. Implementing event registration, capacity handling, admin event workflows,
   client integration, and SMTP email verification, then running the commands
   listed above.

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

Demonstration: configure SMTP and an isolated database, open `/register`,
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
   `VITE_API_URL` lets the same frontend build target local development or a
   deployed API without hardcoding the server address in every request.
7. **How does signup email verification work?**
   Express generates a short-lived code, stores only an HMAC hash and sends the
   code using Nodemailer over SMTP. The user must verify it before login; the
   server limits attempts and resend frequency.
8. **What remains before production deployment?**
   Verify SMTP delivery, add browser end-to-end coverage and broader rate
   limiting, and verify HTTPS, CORS, and Atlas network access for the actual
   deployment environment.
