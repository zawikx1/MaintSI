# Deployment and operations

## Deployment checklist

1. Provision distinct development, staging and production Supabase projects
   and hosting environments. Use synthetic people, photos, requests and
   notification sandbox mode in staging. Disable public signup and provision
   approved student, GM, and scoped reviewer accounts.
2. Back up the database and record the deployment revision. Include a protected
   backup of private Storage objects. Rehearse restoring both into an isolated
   project. Apply all ten migrations in order to a fresh project; apply only missing migrations to an existing project. Verify table RLS, private bucket settings and
   actor permissions before admitting pilot users.
3. Use Node 22 or 24, `npm ci` and `npm run build` for the Next.js deployment.
   Configure the approved HTTPS domain and `MAINTSI_APP_URL`; set
   `MAINTSI_SECURE_COOKIES=true`. Confirm Supabase authentication URLs and
   secrets match that environment. Keep the AI in evaluation mode.
4. Configure an authenticated scheduler with independent GET jobs for
   `/api/internal/assessments`, `/api/internal/emergencies`, and
   `/api/internal/visit-reminders`. Send `Authorization: Bearer <CRON_SECRET>`
   and monitor HTTP outcomes and queue ages. Choose intervals that meet
   approved operational deadlines. Validate liveness from the scheduler,
   including cold starts and overlapping invocations.
5. Configure approved GM contacts, backup recipients, notification timing,
   and fallback. Use sandbox first. Test real Resend with an approved mailbox
   before live use. A provider acceptance stays distinct from delivery.
6. Rotate exposed AI provider, Supabase or scheduler credentials if still active.
   Replace only in the relevant environment. Retest each integrated service
   and verify that superseded secrets are revoked. Store deployment secrets
   only in server-side environment settings.
7. Run the standard, human review, emergency, reopening and isolation staging
   flows in an isolated staging environment. Record operator, date, environment,
   result and redacted evidence. Check sign-in/logout, session expiry, signed-out
   routes, CSRF, private photos, and student/GM/reviewer separation.

## Monitoring and recovery

- GM uses **Pilot Operations** for aggregate database health. Poll worker
  HTTP outcomes externally and alert on failures or overdue executions.
  Current backlog gauges are distinct from the date-filtered pilot cohorts.
- For a failed AI job, inspect its status/category, validate the configured
  account and synthetic inference, and let GM review or request the supported
  reassessment. Common status codes: 400 invalid request, 401/403 access,
  404 resource or model access, 429 quota/rate limit, 5xx service failure.
  Inspect the provider console for exact account diagnostics.
- For an interrupted worker, let its lease expire and verify that a later
  scheduler run reclaims it. Investigate repeated expiry before increasing
  throughput. Prioritize manual GM handling during outages.
- For missing destinations or an exhausted escalation chain, use the approved
  manual contact procedure and the authorized recovery procedure after verifying
  recipient and prior outcome. Keep provider idempotency keys on uncertain sends.
- During database or Storage outages, use the university's approved manual
  intake and emergency channels. Check provider status, recorded deployment
  errors and staged upload operations. Verify orphan inventory before cleanup.
- Configure rate limits at the hosting/edge layer for sign-in, uploads and
  mutation endpoints based on staging load and approved workflows. Keep staff
  and worker traffic in mind. Validate configured limits with synthetic users.
- For application rollback, roll back the hosting revision and retain the
  additive migration. If the migration fails, its transaction rolls back.
  Use an isolated restore rehearsal for wider recovery. Any production restore
  needs an approved recovery point and reconciliation of later events.

## Retention and privacy procedure

Obtain an approved retention period, exceptions, and deletion authority before
handling live data. Start with a read-only inventory of aged requests,
attachments, assessments, alerts, event records, backups and exported evaluation
files. Dry-run the organization-approved anonymization or deletion procedure
against an isolated copy, verify referential integrity, and use the Storage API
for object deletion. Preserve legal holds, security logs and approved aggregate
records per policy. Record sign-off and the exact scope before execution. A
timed deletion policy is pending AUI approval and has no scheduled job.

## Pilot operating procedure

| Stage | Evidence and decision |
|---|---|
| Two-week baseline | Log anonymized source ID, priority, submission timestamp, acknowledgment timestamp, and workflow notes. Record volume, missing acknowledgments and observation dates separately. Confirm cohort comparability with GM before import. |
| Human-checked AI | Freeze the configuration, approve human labels, run ten repeats each for the illustrative cases, score labeled and fresh sets, record failures, and grade explanations. Keep automatic operation disabled pending approval. |
| Six-week pilot | After GM/AUI approval, enroll two approved residences. Track median acknowledgment, student-confirmed proposals, satisfaction, emergency operations and the exception queue. Sample automatic decisions weekly with a GM reviewer. Record ID, reference judgment, correction, timestamp and action. Pause automatic operation if safety requirements fail. |

## Human mobile usability record

Recruit five representative students and provide a synthetic scenario and
photo. Ask each student to sign in, complete mandatory fields, attach evidence,
submit and find the receipt on a phone without coaching. Include small/mobile
and standard viewport sizes, keyboard access and readable error validation.
Record each attempt below. The SRD target is at least four independent
successful submissions.

| Participant code | Device and viewport | Independent success | Time | Errors and observations |
|---|---|---|---|---|
| P1 | | | | |
| P2 | | | | |
| P3 | | | | |
| P4 | | | | |
| P5 | | | | |
