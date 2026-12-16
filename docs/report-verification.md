# Report verification and anonymous anti-abuse

Anonymous flood protection for citizen reports. Visitors are never asked for
an account, phone number, or document. The only visible friction is a
Turnstile human check when a session or IP crosses a soft threshold. Marker
creation stays anonymous; a signed cookie identifies the visitor only through
hashes so ownership can be enforced without storing raw IPs or personal data.

## How it works

### Visitor identity

- First `/api/*` contact issues a signed, httpOnly `clorinda_visitor` cookie
  valid for 90 days. Cookies older than 90 days or issued more than 60 seconds
  in the future are rejected and replaced.
- The server derives `sessionHash = SHA-256(cookie UUID)` and never persists
  the raw UUID. IP addresses are normalized (IPv6 collapses to `/64`) and
  HMAC-hashed with `SESSION_SECRET`; raw IPs are never stored.
- Without `SESSION_SECRET`, the app logs an error and keeps working with
  ephemeral identities (no persistent cookie, no IP counters). Configure a
  secret of at least 32 characters in production.

### Atomic D1 counters

Counters live in D1 (no Workers KV):

- `actor_sessions`: `session_hash` primary key, `first_seen_at`,
  `captcha_until` (nullable), `updated_at`.
- `actor_activity`: append-only rows per write (`id`, `session_hash`,
  `ip_hash` nullable, `kind`, `amount`, `created_at`) with indexes for
  session/kind/time and IP/kind/time.

Each successful write inserts an activity row and touches the session row in a
single D1 batch. Evaluation uses SQL aggregates over 10-minute, 1-hour, and
24-hour windows, so concurrent writes cannot lose increments through
read-modify-write or cache lag. The hourly cron deletes activity older than
48 hours and sessions untouched for 30 days without failing the hydrology
sync.

### Limits by action

Thresholds are centralized in `src/worker/core/report-risk.ts`
(`REPORT_RISK_THRESHOLDS`). Soft thresholds require Turnstile; hard caps always
return `429` with `Retry-After` and are **not** bypassed by captcha grace.

| Action kind | Soft thresholds (session unless noted) | Soft IP | Hard caps (session / IP) |
| --- | --- | --- | --- |
| `marker_insert` | 3/10 min, 8/1 h, 20/24 h | 30/1 h | 40/24 h / 120/24 h |
| `marker_modify` (status/delete) | 10/10 min, 30/1 h | 60/1 h | 60/24 h / 200/24 h |
| `station_status` | 10/10 min, 30/1 h | 60/1 h | 60/24 h / 200/24 h |
| `media_presign` (per image) | 20/24 h | — | 60/24 h / 150/24 h |

- Soft threshold response: `403 { code: "captcha_required" }`. After a
  successful human check, the session gets a 30-minute grace period
  (`captcha_until`) that skips only the soft thresholds.
- Hard cap response: `429 { code: "limit_reached", retryAfterSeconds }` plus
  a matching `Retry-After` header, calculated from the oldest event still in
  the relevant 24-hour window.
- Edge burst protection uses Cloudflare rate-limiting bindings
  (`ACTOR_WRITE_LIMITER` 20/min per session hash, `IP_WRITE_LIMITER` 60/min per
  IP hash) with `429 { code: "rate_limited" }` and `Retry-After: 60`.

### Route protections

- `POST /api/markers/preflight`: evaluates `marker_insert` **before** any
  photo upload or marker write, returning `allow`, `captcha`, or `limit`.
- `POST /api/markers`: edge burst limits, `marker_insert` guard, stores the
  creator's `created_by_session_hash`, and records one activity event. Reports
  with photos are quarantined and hidden until image moderation approves them
  (see [image moderation](./image-moderation.md)).
- `PATCH /api/markers/:id`: moving (`lng`/`lat`) requires the same
  `sessionHash` that created the marker (`403 marker_not_owned`); legacy
  markers without an owner cannot be moved anonymously. Status changes stay
  open to the community but pass the `marker_modify` guard. Successful updates
  record `marker_modify`.
- `DELETE /api/markers/:id`: owner-only (`403 marker_not_owned`) plus
  `marker_modify` guard and activity, returning `204`.
- `PATCH /api/pumping-stations/:id`: public status updates with burst limits,
  `station_status` guard, and activity.
- `POST /api/media/presign`: presign quota counts one activity unit per image
  plus burst limits. The request schema caps each item at 5 MB; configure an
  R2 lifecycle rule to delete objects under `pending/` after 1 day so
  abandoned uploads do not accumulate.
- `PUT /api/settings/:key`: requires `Authorization: Bearer <OPERATOR_TOKEN>`.
  Returns `503 operator_auth_required` if `OPERATOR_TOKEN` is not configured
  and `401` for missing/invalid tokens; comparison is constant-time.

### Turnstile behavior

Human verification uses Cloudflare Turnstile with action `report-marker` and
the request hostname as expected hostname.

- `verified`: token accepted; `POST /api/markers/human-verification` grants the
  30-minute grace period.
- `rejected`: `success: false`, action mismatch, or hostname mismatch returns
  `400 { code: "captcha_failed" }`.
- `unavailable`: network errors, timeouts, non-2xx responses, or malformed
  siteverify payloads fail open (logged as a warning) so reporting still works
  during a Cloudflare outage; no grace period is persisted in that case.
- Without `TURNSTILE_SECRET_KEY`, verification runs in a degraded local mode:
  it logs a warning once and accepts submitted tokens. Never rely on this in
  production.

### Fail-open guarantees

D1 evaluation/recording errors and Turnstile availability failures are logged
and fail open so emergency reporting keeps working. Limits still apply as soon
as storage is healthy again. Logs use categories `api,actor-risk`,
`api,report-guard`, `api,visitor-session`, and `api,error`.

## Production setup checklist

1. Apply the D1 migration that creates `actor_sessions` and `actor_activity`
   and adds `markers.created_by_session_hash` (`drizzle/*/migration.sql`).
2. Set required Worker secrets in the GitHub Environment `production` (the
   deploy workflow uploads them with `wrangler secret bulk` and fails fast if
   missing; never commit secret values):
   - `SESSION_SECRET` — at least 32 characters, e.g. `openssl rand -base64 32`.
   - `TURNSTILE_SECRET_KEY` — secret key of the Turnstile widget.
   - `OPERATOR_TOKEN` (optional) — enables `PUT /api/settings/:key` for
     authorized operators; if absent, that route fails closed with `503`.
   - `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` (optional) — media uploads;
     the workflow reuses `CLOUDFLARE_ACCOUNT_ID` as `R2_ACCOUNT_ID`.
   - `GOOGLE_VISION_API_KEY` (optional) — enables SafeSearch quarantine for
     photo reports. Without it, photos are published unmoderated. See
     [image moderation](./image-moderation.md).
3. Set required production variables:
   - `VITE_TURNSTILE_SITE_KEY` — public site key of the Turnstile widget for
     `clorindaenalerta.com`. The deploy workflow fails before building if this
     is empty, and the UI shows an explicit "verification unavailable" message
     when a build lacks it.
4. Rate-limiting bindings `ACTOR_WRITE_LIMITER` (namespace_id `1001`) and
   `IP_WRITE_LIMITER` (namespace_id `1002`) are declared in `wrangler.jsonc`;
   no KV namespace is needed.
5. Confirm the R2 lifecycle rule for prefix `pending/` expires objects after
   1 day (Cloudflare Dashboard → R2 → bucket `clorinda-en-alerta-media` →
   Settings → Object lifecycle rules).
6. Create the image moderation queues `rio-clorinda-image-moderation` and its
   dead-letter queue `rio-clorinda-image-moderation-dlq` (`wrangler queues
   create`), and configure `GOOGLE_VISION_API_KEY` if photo moderation should
   be enabled. See [image moderation](./image-moderation.md).
7. After changing Worker bindings, run `pnpm cf-typegen`. After changing
   Drizzle schemas, run `pnpm db:generate`. Run `pnpm check` before deploying.

### Local development keys

Cloudflare Turnstile publishable test keys work offline/local without a
Cloudflare account:

- Site key in `.env.local`: `VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA`
- Worker secret in `.dev.vars`:
  `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`

Test secret keys are recognized by the verifier and bypass action/hostname
checks; use real keys in production. `SESSION_SECRET` must still be at least
32 characters locally. See `.env.example` and `.dev.vars.example`.

## Tuning

Adjust `REPORT_RISK_THRESHOLDS`, `CAPTCHA_GRACE_MS`, and retention constants in
`src/worker/core/report-risk.ts`. Watch `api,actor-risk` and
`api,report-guard` logs for `captcha_required` / `limit_reached` volume when
tuning.
