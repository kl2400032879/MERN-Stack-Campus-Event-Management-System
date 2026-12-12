# CampusConnect API

## Base URL and browser credentials

Local development: `http://localhost:5000/api`. The production base URL has
not been supplied or verified. Set the frontend's `VITE_API_BASE_URL` to the
verified HTTPS API base ending in `/api`.

The browser sends the HttpOnly session cookie using credentialed Axios
requests. Production CORS must use the exact deployed frontend origin in
backend `CLIENT_URL`; state-changing requests must include that allowed
`Origin`.

All JSON errors use `{ "error": { "message": "..." } }`. Authenticated user
responses expose `id`, `name`, `email`, and `role`, never password hashes or
verification challenge values.

## Health

| Method and path | Access | Success |
| --- | --- | --- |
| `GET /health` | Public | `200 { "status": "ok" }` |

## Authentication

| Method and path | Access | Request | Success |
| --- | --- | --- | --- |
| `POST /auth/send-otp` | Public | `{ email }` | `202`; generic response after accepted mail for eligible addresses |
| `POST /auth/verify-otp` | Public | `{ email, code }` | `200`; short-lived registration capability |
| `POST /auth/register` | Public | `{ name, email, password, registrationToken }` | `201`; verified student and session cookie |
| `POST /auth/verify-email` | Public | `{ email, code }` | `200`; safe user and session cookie for pending legacy/email-change verification |
| `POST /auth/resend-verification` | Public | `{ email }` | `202`; generic legacy response |
| `POST /auth/login` | Public | `{ email, password, expectedRole? }` | `200`; safe user and session cookie |
| `GET /auth/me` | Session | — | `200`; current safe user |
| `GET /auth/profile` | Session | — | `200`; current safe user |
| `PATCH /auth/profile` | Session | `{ name?, email? }` | `200`; updated user, or verification required after email change |
| `POST /auth/logout` | Public | — | `200`; clears session cookie |

Registration always creates a student. Admin accounts are created only through
the explicit backend seed command.

### Email OTP registration

1. `POST /auth/send-otp`

   ```json
   { "email": "student@example.edu" }
   ```

   A valid, eligible address receives a six-digit code by email. A normal
   response is `202` with a generic message, `expiresInSeconds: 300`, and
   `resendAfterSeconds: 60`. The message is the same when the address already
   has an account; this prevents account-existence disclosure. SMTP delivery failures
   return `503`, invalid email input returns `400`, and cooldown/hourly limits
   return `429`. The OTP is never in the response.

2. `POST /auth/verify-otp`

   ```json
   { "email": "student@example.edu", "code": "123456" }
   ```

   A correct, unexpired code returns `200` with a short-lived
   `registrationToken` and `expiresInSeconds: 600`. An incorrect, expired,
   already-used, or over-attempt code returns a generic `400`. A code is
   purpose- and email-bound, HMAC-hashed in MongoDB, and removed after
   successful verification. Five failed attempts are allowed per issued code.

3. `POST /auth/register`

   ```json
   {
     "name": "Student Example",
     "email": "student@example.edu",
     "password": "a-long-password",
     "registrationToken": "<token returned by verify-otp>"
   }
   ```

   The backend atomically consumes the hashed capability before it creates a
   verified student. Success is `201` with only safe user fields and the
   existing HttpOnly session cookie. Missing/invalid proof returns `400` or
   `403`; duplicate email returns `409`. A role supplied by the client is
   rejected. Resending through `send-otp` invalidates the previous code and
   capability. Challenges are limited to one send per minute and five sends
   per email per hour.

The `EmailOtp` schema has a unique `{ email, purpose }` index and a TTL cleanup
index. Expiration is checked in application queries; TTL deletion is
asynchronous and is not relied on for acceptance/rejection. Only MongoDB stores
challenge hashes; normal user responses never include OTP records or hashes.

## Events

| Method and path | Access | Request/behavior |
| --- | --- | --- |
| `GET /events` | Public | Upcoming published events only; optional `search`, `category`, `from`, and `to` query filters |
| `GET /events/:eventId` | Public | Upcoming published event details; no login is required to view |
| `GET /events/manage` | Admin | All events |
| `POST /events` | Admin | Creates an event; returns `201` |
| `PATCH /events/:eventId` | Admin | Updates event fields |
| `DELETE /events/:eventId` | Admin | Deletes only when registration history/capacity constraints allow |
| `GET /events/:eventId/participants` | Admin | Event, participants, and capacity statistics; optional `search` and `status=all|registered|cancelled` filters |
| `PATCH /events/:eventId/participants/:registrationId/attendance` | Admin | Sets an active registration's attendance to `present` or `absent` |

Event creation requires title, description, category, location, `startAt`,
`registrationDeadline`, and positive integer `capacity`. Dates must include a
timezone. New events default to draft.

## Registrations

| Method and path | Access | Request/behavior |
| --- | --- | --- |
| `GET /registrations` | Student | Lists only the caller's registrations; optional `status=registered` or `status=cancelled` |
| `POST /registrations/:eventId` | Student | Registers the authenticated student for an open event; `201` new, `200` reactivated |
| `DELETE /registrations/:eventId` | Student | Cancels the caller's active registration by event ID |

Registrations reference the authenticated `User` and selected `Event`, snapshot
the student's name and email at registration time, and use Mongoose timestamps
for the registration date. Each registration has one attendance state
(`unmarked`, `present`, or `absent`), so repeat marks update the same record. A
unique `{ event, user }` index prevents duplicate registrations. The event's
registered count is reserved atomically and is released on cancellation.

The API does **not** implement `GET /registrations/my`,
`GET /registrations/event/:eventId`, `POST /registrations` without an event ID,
or deletion by registration ID. Admin event management uses `PATCH`, not
`PUT`.

## Status and verification

The automated API and Gmail email tests use in-memory model doubles and a
mocked Gmail API. They do not prove live MongoDB persistence, inbox delivery, or
deployed frontend/backend integration. See
[PROJECT_URLS.md](./PROJECT_URLS.md) for verified URLs and
[DEPLOYMENT.md](./DEPLOYMENT.md) for the deployment checklist.
