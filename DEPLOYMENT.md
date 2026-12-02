# LWSerenity - Build & Deployment Guide

LWSerenity is a static single-page application built with Vite. There is no
server-side component: the built bundle plus the JSON configuration files under
`public/conf/` are all that is served.

## Local development

```
npm install       # first time only
npm run dev       # dev server at http://localhost:3000
```

## Production build

```
npm run build     # outputs static site to out/
npm run preview   # serve out/ locally for QA
```

A full build takes a few seconds. The output in `out/` is self-contained and can
be uploaded to any static web server or S3 bucket.

## Deploying source changes without clobbering live content

`out/conf/` contains the repo's local fixtures and may be **stale** compared to
the live configuration that admins maintain through the Publish flow. Never
sync the whole `out/` directory blindly.

Use the guarded deploy script, which always excludes `conf/*` and `archive/*`
from both uploads and deletions:

```
npm run deploy            # dry run — shows exactly what would change
npm run deploy:apply      # perform the sync
npm run deploy:apply -- --delete   # also remove assets deleted from the repo
```

Environment overrides: `DEPLOY_BUCKET` (default `lwserenity.com`) and
`AWS_PROFILE`.

Rules of thumb:

- **App/code changes** → build + `npm run deploy:apply`.
- **Content changes** (events, tips, tag configs) → admin Publish flow only.
- The copies under `public/conf/` exist so the dev server has data; treat them
  as samples, not authority.

## Publishing content changes from the admin panel

Admins do not need to rebuild the app to change events, tips, or tag configs.
The **Publish** button (visible in command mode) uploads only changed JSON files
directly to S3:

1. Enter command mode and make your edits (stored as local overrides).
2. Click **Publish** in the top bar.
3. Provide an AWS access key with S3 write permissions, the region, bucket,
   and optional key prefix. Credentials are kept in admin-gated local storage
   when "Remember credentials" is checked; otherwise they live only for the
   session.
4. Review results: each file is reported as `updated`, `created`, or
   `no changes`.

### How publishing works

- Only the active tag's three delta files are considered:
  `conf/{tag}/conf.json`, `conf/{tag}/events.json`, `conf/{tag}/tips.json`.
- Each file is compared against the copy currently in S3 using canonical JSON
  (`updated` timestamps are ignored). Unchanged files are skipped entirely.
- Before a changed file is overwritten, the previous version is copied to
  `archive/<original path>/<name>.<ISO-datetime>.json`
  (e.g. `archive/conf/main/events.json.2026-08-23T18-22-05-123Z.json`).
  Archival happens before any overwrite so history is never lost.

### Required IAM policy

Attach a policy like this to the publish key (adjust the bucket ARN):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PublishSerenityConf",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject"],
      "Resource": "arn:aws:s3:::YOUR-BUCKET/*"
    },
    {
      "Sid": "ListBucket",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::YOUR-BUCKET"
    }
  ]
}
```

CloudFront invalidation from the Command tab additionally requires
`cloudfront:CreateInvalidation` for the distribution.

### Required S3 CORS configuration

The browser performs `GET`, `PUT`, and copy-source `PUT` requests directly
against the bucket, so the bucket CORS config must allow the site origin:

```json
[
  {
    "AllowedOrigins": ["https://your-site-origin.example"],
    "AllowedMethods": ["GET", "PUT"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"]
  }
]
```

For local testing use `http://localhost:3000` as the origin.

If the site is served from the same bucket that hosts `conf/`, no CORS is
needed for reads but PUT/COPY still require the CORS rule above.

## Releasing SHINYs data

The global inputs are `conf/servers.json` (server IDs and opening timestamps) and
`conf/server_groups.json` (inclusive numeric pairs such as `[[933,1060]]`).
They are separate from the three files managed by each tag's Publish dialog.

1. Work from the current production tag documents and the intended server data.
   Run `npm run migrate:shinys -- --conf-dir <conf-directory>` to preview the
   files the migration would change. Add `--apply` to migrate those local
   documents. Command's rotation preview shows the group and skipped IDs.
2. After release review, compare each global file with its S3 object. For each
   changed object, first copy the existing object, if present, to
   `archive/conf/<filename>.<ISO-datetime>.json`, following the tag publisher's
   archive convention. Upload only the two reviewed global JSON files to their
   original keys with content type `application/json`. Invalidate those exact
   CloudFront paths and verify both are readable at the site's config base URL.
3. Release the application through the guarded source deploy. In Command, enter
   home server 996 for `main` and 1901 for `server1901`. Preview, save, and publish
   each tag. Check a descendant's Agenda and briefing for three consecutive
   dates. Existing snapshots remain in effect until their owner saves and publishes
   a refresh. Parent exclusions take effect on the next configuration load.

## Serenity engine artifact (LWMinions compatibility)

Use the engine's `shinys-for-date` operation with the same normalized
root-to-leaf `layers` as `agenda-from-layers`, the alliance's `localTag`,
and its UTC−2 calendar `date` (`YYYY-MM-DD`). The result is
`{ "servers": [/* numeric IDs */] }` and is empty before the alliance starts.
For example, a consumer of the trusted engine can call:

```js
const request = { operation: "shinys-for-date", input: { layers, localTag: "996serenity", date: "2026-12-01" } }
const response = JSON.parse(LWSerenityEngine.invoke(JSON.stringify(request)))
if (!response.ok) throw new Error(response.error)
const serverIds = response.result.servers
```

All schedule math lives in `lib/serenity-engine/`, compiled by:

```
npm run build:engine    # produces artifacts/lw-serenity-engine.js (IIFE)
```

LWMinions embeds this exact byte stream at
`src/lwminions/assets/serenity/lw-serenity-engine.js`. After changing engine
source:

```
npm run build:engine
npm run check:engine -- --fix   # sync the artifact into LWMinions and commit both
```

`npm run check:engine` (without `--fix`) fails CI-style when the two copies
drift. Never let them diverge.

## Tests

```
npm run test:engine        # portable scheduling/report engine
npm run test:date-scoped   # date-scoped composition + local operations
npm run test:config        # config fetcher/composition
npm run test:storage       # scoped storage guards
npm run test:tz            # timezone helpers
npm run test:recurrence    # recurrence helpers
npm run typecheck          # tsc --noEmit
```

Run `npm run typecheck` and the relevant test suites before opening a PR.


## Download live configurations

Use `npm run download:configs` to preview live `conf/` against `public/conf`. See [DOWNLOAD_CONFIGS.md](DOWNLOAD_CONFIGS.md) for explicit execution, conflict protection, backups, and existing AWS authentication. This tool downloads only and does not deploy content.

## Tip media

Command tip editing supports pasted, dropped, and selected image/video files up to
100 MB each. Draft blobs stay in IndexedDB on the editing browser. Publish uploads
referenced blobs before tips.json and checks that existing referenced media exists.
If an upload fails, the tip draft remains available for retry. Unpublished media
requires the original browser profile. Clearing site data removes these draft files.

Media uses unique immutable keys under conf/{owning-tag}/media/. Saved root-relative
references such as /conf/main/media/{id}-image.png work across domains and retain
the owning tag when inherited. CONFIG_URL is applied only when rendering. The
existing publish IAM PutObject permission covers these objects. CORS must also
allow GET for checking already-published media. Media storage and bandwidth incur
normal hosting charges. Draft blobs are retained locally for safe retries.

The rich editor supports standard text, headings, lists, links, images and videos.
Use Edit source for existing custom HTML layouts such as tables or styled embeds.

## Calculated Hot Deals and alternating events

Command ? Event rotations edits the selected tag's Monday references. Each rotation
can inherit, override, or be disabled. Preview the next 14 days before saving and
publish the selected tag through the normal Publish flow. Event wording, descriptions,
ordering, visibility and reminder controls remain in the event editor.

Hot Deals covers the existing Bounty Hunter, Glittering Market and Bullseye event
and reminder templates. The trusted engine includes the extracted eight-week season
and four-week offseason tables. Season mode moves into offseason week 1 after week 8.
Season 2 swaps Bounty Hunter and Glittering Market in weeks 2 and 3. The regular
Glittering entry runs Tuesday?Saturday and its separate final-day entry runs Sunday.
Its first-day reminder uses Tuesday, correcting the old Monday reminder.

The alternating reference identifies a Monday whose week has Zombie Invasion
(Wednesday?Friday) and Rampage (Sunday), or General?s Trial and Doomsday respectively.
The corresponding Tuesday stamina reminders follow the same reference.

Add a seasonal or offseason tag to the explicit parent list to change schedules
for a bounded period. Give that tag its own startDate and optional inclusive endDate,
and enter rotation overrides in Command. A child can override those contextual dates
in its tags metadata. Only active tags provide rotation settings. Outside the date
range the next active ancestor's settings resume. References use startTag/startOffset
and the fixed GMT?2 calendar, and are independent of stale server currentWeek fields.

The offline migration previews changes by default:

```
npm run migrate:event-rotations
npm run migrate:event-rotations -- --conf-dir <current-conf-copy> --apply
npm run test:event-rotations
```

It seeds explicit references verified from existing entries. Main uses offseason
week 2 on 2026-07-06 and a Zombie week on 2025-03-03. Server1901 uses season 3 week 1
on 2026-10-12 (also matching the manually entered Bounty final day on 2026-10-25)
and a Zombie week on 2025-10-20. These settings correct the invalid General's Trial
anchor named 1901 and align its Sunday boss with its local midweek event. The old
recurrences remain in authored JSON for review and rollback; the engine applies
automation markers at runtime. Existing explicit settings and event opt-outs survive
migration. Original documents are backed up before writes. On Windows, edit-only
file permissions use an in-place replacement with error recovery when rename is denied.

When CPT data changes, review the two tables in lib/serenity-engine/hot-deals-data.json
against other_data.json and rebuild/synchronize the trusted artifact after updating
that snapshot. Data-only hosting changes do not replace executable engine code.

### Migrating legacy event exceptions locally

Run `npm run migrate:event-exceptions` to preview active `public/conf/*/events.json`
changes, then `npm run migrate:event-exceptions -- --apply` to write them. An
alternate local tree can be selected with `--conf-dir <path>`. The migration never
contacts S3, excludes archive directories and preserves operation ownership,
metadata and inherited override operations. It converts weekday variations,
date patches and explicit inclusion/cancellation booleans into template
`exceptions`; an existing exceptions array is authoritative. Removed legacy
fields are no longer needed. Original files are backed up in the printed temporary
directory, stale previews fail before writing, and rerunning produces no changes.
Run `npm run test:migrate-event-exceptions` for the migration checks. Review the
local JSON diff before publishing content through the Command Publish flow.

### Consolidating split reporting events

Run npm run consolidate:reporting -- <fresh-conf-dir> for a preview. Supply a second directory to write converted tag event files to that separate location. The script performs no network writes. Keep the fresh source snapshot for conditional publication and archive every replaced live file. Review descendant overrides together with the root templates.

The reviewed recipes consolidate Desert Storm and Canyon registration, Honorable campaign, Halloween check-in, Glittering Market, Bounty Hunter, Apex Arena, Rookie Bootcamp, Storm Arena and 3v3. Storm Arena follows the main three-week cycle, and 3v3 follows its main two-weeks-on/one-week-off cycle. Final-day exceptions now follow those actual runs. Canyon uses the deadline wording for its single Monday entry. Previous-day and end-of-day reminder title fields preserve channel-specific wording. Archived templates and historical boundaries remain represented in the surviving event. Missing legacy 1901 anchors require separate configuration review.

Run npm run test:reporting-consolidation for consolidation tests. Application code with reminder-title support must be deployed before publishing the converted content.
