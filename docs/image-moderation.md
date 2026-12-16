# Marker image moderation

Photo moderation for citizen reports. Reports without photos are published
immediately. Reports with photos stay in an invisible quarantine until Google
Cloud Vision SafeSearch approves them; if any photo is rejected, the report and
its photos are purged together. Moderation runs asynchronously through
Cloudflare Queues so `POST /api/markers` stays fast and never depends on
Google's availability.

## How it works

1. `POST /api/markers` validates the presigned `pending/` uploads, inserts the
   marker with `moderation_status = 'pending'`, keeps the `pending/` keys in
   `marker_images`, and enqueues `{ kind: "moderate-marker", markerId }` on
   `IMAGE_MODERATION_QUEUE`.
2. The response returns the marker with `moderationStatus: "pending"` and
   `images: []`. The marker does not appear in `GET /api/markers` and its
   photos are not served by `GET /api/markers/:id/images/:imageId`.
3. The queue consumer reads each `pending/` object, calls Vision
   `images:annotate` with `SAFE_SEARCH_DETECTION`, and then either:
   - **approves**: copies the bytes to the immutable key
     `markers/<markerId>/<imageId>.<ext>`, updates the image rows and sets
     `moderation_status = 'approved'` + `moderated_at`; or
   - **rejects**: deletes every queued R2 object and both D1 rows
     (`marker_images` then `markers`).
4. The creator's client polls `GET /api/markers` every 5 seconds while
   `pendingModerationCount > 0`, so the report appears (or disappears) without a
   manual refresh. Pending reports still count towards `MAX_ACTIVE_MARKERS`.

## Blocking rules

A photo fails when SafeSearch returns `LIKELY` or `VERY_LIKELY` for any of:

- `adult`
- `violence`
- `racy`

`spoof`, `medical`, `POSSIBLE`, `UNLIKELY`, and `UNKNOWN` never block. The
thresholds live in `src/worker/platform/cloudflare/vision-safesearch.ts`.

## Failure handling

Moderation fails closed: a pending marker never becomes visible on error.

| Situation | Result |
| --- | --- |
| Vision 400/413, unreadable body, gRPC 3/5/…, missing annotation | Photo purged (terminal) |
| Vision 401/403/408/429/5xx, network error, timeout (8 s), gRPC 4/8/10/14 | Message retried (max 5 attempts, then DLQ) |
| Stored `pending/` object missing | Message retried; the 24 h sweep purges it |
| No `GOOGLE_VISION_API_KEY` | Moderation disabled: photo reports are approved inline and never enqueued. A consumer that still receives messages logs a warning and skips them. |
| `IMAGE_MODERATION_QUEUE.send` fails | Logged; the hourly sweep re-enqueues the marker |

### Hourly sweep

`wrangler.jsonc` runs the Worker every hour (`0 * * * *`). In addition to the
hydrology sync and actor cleanup, the scheduled handler:

- re-enqueues pending markers created more than 5 minutes ago (lost messages or
  exhausted retries), up to 50 per run;
- purges pending markers older than 24 hours, deleting their R2 objects and D1
  rows, and logging a warning.

## Data model

`markers` gains:

- `moderation_status` — `approved` (default, also covers legacy rows) or
  `pending`;
- `moderated_at` — ISO timestamp set when moderation resolves (nullable for
  legacy rows);
- index `markers_moderation_status_created_idx` for the sweep query.

`marker_images.key` holds the `pending/` key until approval, then the final
`markers/…` key. List and image-proxy queries only return approved markers, and
the database migration is
`drizzle/*_marker_image_moderation/migration.sql`.

## Production setup

1. Create the queues before deploying the consumer (the deploy workflow does
   this idempotently):
   - `wrangler queues create rio-clorinda-image-moderation`
   - `wrangler queues create rio-clorinda-image-moderation-dlq`
2. Enable the Cloud Vision API in a Google Cloud project and create an API key
   restricted to `vision.googleapis.com`.
3. Add `GOOGLE_VISION_API_KEY` to the GitHub Environment `production` secrets.
   The deploy workflow uploads it with `wrangler secret bulk` when present; if
   absent, photo reports are published without moderation, so only omit it in
   non-production environments.
4. Keep the R2 lifecycle rule for `pending/` (1 day) as a backstop for objects
   left behind by failed uploads.
5. Local development: add `GOOGLE_VISION_API_KEY` to `.dev.vars`;
   `wrangler dev` provides the `IMAGE_MODERATION_QUEUE` binding from
   `wrangler.jsonc`. Without the key, local photo reports are auto-approved.

## Observability

Logs use the categories `markers,moderation` (consumer, sweep) and
`api,markers` (enqueue failures). Watch for:

- `Marker purged after SafeSearch flagged its photos` — includes the blocked
  categories and the full annotation;
- `Marker purged after Vision rejected the request`;
- `Marker moderation attempt failed`;
- `Stale pending marker purged`;
- `Marker moderation skipped: Vision API key is missing`.
