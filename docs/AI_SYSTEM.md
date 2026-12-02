# AI assessment and safety

## Agent boundary

The model provides one JSON recommendation. It does not choose tools or run
arbitrary plans. The assessment worker controls the following calls in a fixed
order. The email worker and human business actions have separate permissions.

| Capability and implementation | Inputs → outputs | Purpose | Access and reversibility | Approval | Failure behavior |
|---|---|---|---|---|---|
| Claim assessment, `claim_maintenance_assessment` RPC via `lib/ai/worker.ts` | Job queue → lease, report, photo reference | Acquire durable work | State change, recoverable lease | Server worker secret and service RPC | Expiry permits bounded reclaim; cap routes to GM |
| Detect reported danger, `detectsReportedDanger` in `lib/ai/assessment.ts` | Report and configured literal groups → Boolean | Supplement inference with explicit text evidence | Read-only, deterministic | GM-approved phrase configuration | Configuration failure is recorded by calling service; literal matches are limited |
| Preserve danger, `record_maintenance_danger` RPC | Request and lease → saved flag | Retain safety evidence before inference | State change, sticky flag with immutable audit history | Worker lease and trusted server; no model tool access | Database failure stops processing; later lease recovery |
| Retrieve private image, Supabase Storage download in `lib/ai/worker.ts` | Private path → image bytes | Supply visual evidence | Read-only | Server-scoped access | Missing image refers to GM |
| Invoke model, `assess` in `lib/ai/assessment.ts` | Image, text, rules, configuration → candidate JSON | Multimodal assessment | External inference; data transfer and API cost cannot be recalled | Approved provider/data-processing setup; default evaluation mode | Timeout, HTTP category or malformed response → safe error |
| Validate JSON, adapter validator | Candidate → typed classification or error | Enforce schema and allowed priorities | Read-only | No additional action approval | Reject invalid output and retain any detected danger |
| Finalize assessment, `finish_maintenance_assessment` RPC | Lease, output/error, versions → committed record | Preserve assessment, audit and queue state | Append history and update state; correctable by a new human record | Evaluation requires GM confirmation; automatic requires prior GM/AUI exact-config release approval | Failure leaves lease for bounded recovery |
| Trigger safety alert, database triggers in 004 | Assessment/danger → alert and outbox | Retain urgent work independently of priority | Appended durable record, explicitly resolvable | Approved safety workflow; creates internal records only | Trigger failure rolls back its transaction |
| Dispatch notification, emergency worker and `sendNotification` | Contact, message, stable send key → provider receipt/outcome | Inform on-duty or backup contact | External email is irreversible | The email workflow requires explicit GM approval of the exact payload hash | Block before network send if unapproved; persist active alert and approval-required failure |
| Finalize notification, `finish_emergency_notification` RPC | Lease, provider outcome → attempt/audit/retry state | Track true outcomes | Internal state and permanent attempt record | Worker authorization | Safe reclaim; uncertainty is not delivery |
| Ask clarification, `submit_review_action` | GM question, reason → question and student notice | Gather evidence | Permanent communication; correction by a later message | Explicit GM form submission | Validation or cycle cap rejects action |
| Record human correction, review RPC | Reviewed priority, flag, evidence, safety acknowledgment → new assessment | Replace effective priority while preserving original | Effective state can be corrected; historical record stays | Explicit GM decision; safety review for downgrade | Authorization, state or evidence errors rejected |
| Propose/confirm/cancel visit, `act_on_visit` | Authorized human action/window → visit event and notice | Coordinate a visit | State can be superseded/cancelled, sent notices stay in history | GM proposal/cancellation; owner student confirmation | Invalid states, danger, ownership or time rejected |
| Record maintenance work, `act_on_maintenance_work` | GM progress/evidence or owner response → repair cycle, audit, notice | Track completion and feedback | Historical evidence retained; reopening adds another cycle | Explicit GM completion or owner student response | Invalid cycle or unauthorized action rejected |
| Grade evaluation, `grade_pilot_explanation` | Evaluator judgment and reason → immutable grade | Judge grounded claims | Permanent evaluation record | Explicit authorized evaluator action | Unauthorized or missing explanation rejected |

Only the first seven capabilities are invoked by the AI assessment worker.
Emergency dispatch is its own orchestrated service. The final four rows are
ordinary application actions performed by people. Queue ordering is a
database query over current effective assessments, not a separate model tool.

## Irreversible-action approval

Real email requires explicit per-message authorization. In configured Resend mode, the worker registers an email draft with
the recipient, sender, message, idempotency key, and SHA-256 payload hash.
It cannot send without a GM approval for that exact draft. The GM opens the
request's emergency history, reviews the payload and enters an authorization
reason. The database records the actor and time. A later worker verifies
the same hash before the adapter can execute. Changed payloads fail closed.
The next escalation level requires another approval. An already authorized
in-flight send may finish after an alert acknowledgment.

An approval-required attempt pauses its job and keeps the alert active.
GM must use the university's approved manual safety procedure while an
external send waits. This approval workflow can delay contact and is
therefore not approved for live emergency reliance.

Standing GM/AUI authorization of contacts, rules, templates and workflow
could support an immediate production design if the university approves that design. The package does not assume that
acceptance and contains no standing-approval bypass. Sandbox exercises
durable processing without an external email.

Provider calls necessarily disclose submitted evidence to the configured
vendor and can incur cost. AUI must approve that processing and recipients
before live data use. Evaluation imports use synthetic or authorized inputs.

## Actual execution limits

| Operation | Shipped bound | Result at limit |
|---|---|---|
| AI work per scheduler invocation | 3 claims in parallel; route maxDuration 60 s | Remaining jobs stay queued |
| AI provider call | 20 s default AbortSignal timeout | Terminal provider_timeout and human review |
| Worker Supabase fetch | 7 s per fetch | Invocation fails; lease can be reclaimed |
| AI job lease | 90 s | Eligible for reclaim |
| Claims per AI job generation | 3 total by default; DB range 1–10 | execution_limit_reached, audit event, human review |
| AI claim deadline | 600 s from queue time by default; configurable 90–3600 | Expired queued/reclaimable job fails for review |
| In-flight completion | Can finish within its existing 90 s lease after the claim deadline | Maximum lease tail is 90 s, subject to hosting timeout |
| Clarification questions | 3 total per request by default; range 1–10 | Reject further questions; GM records manual decision |
| Authorized AI reassessments | 3 total per request by default; range 1–10 | Reject new reassessment; manual review remains available |
| Total possible AI claims per request at defaults | Initial generation plus 3 reassessments × 3 claims = 12 | Further agent cycles blocked |
| Notification invocation | Up to 3 claimed jobs in parallel; maxDuration 60 s | Backlog retained |
| Notification send | 15 s timeout; 60 s DB lease | Unknown/failure outcome; stable idempotency key reused |
| Notification retries per level | Configured max_retries, constrained 0–20; at most 21 claims per level | Advance to next configured level or stop visibly |
| Escalation stages | At most 5 by default, constrained 1–10, including initial contact; finite increasing DB rule levels | Stage cap or no next rule → exhausted job, active alert, manual fallback |
| Notification timing | DB rule acknowledgment/retry seconds; no unapproved 5/10/15-minute default | Missing rule/contact visible as configuration failure |
| Idempotent-send age | Existing worker stops replay of a per-level key after 23 h | Escalate or manual handling |
| Pending approval | No automatic email replay | Explicit GM action resumes only the current eligible draft |

Elapsed-time limits are checked when the scheduler claims work. They do not
guarantee that a scheduler will run on time. There is no self-recursing
clarification loop. Human-triggered new repair cycles are outside the agent's
bounded inference loop. Administrator changes to bounds/rules are deliberate
human operations.

## Failure visibility and tradeoff monitoring

Students see the existing “staff need to examine your request” message after
failed analysis. Technical error codes stay on staff views. The underlying
request and danger signal survive cap exhaustion.

Referral share and median age of pending reviews are read-only operational
measures. Database time supplies their denominator and age. Referral share counts unique requests with review-routing audit events or student/GM mistake reports in the submission cohort. Pending age uses the latest review event or assessment finish and is a current-open-case age, not a completed-review service-time measure. A high referral
share requires investigation of model, evidence quality and rules; it does
not justify guessing an urgency category.

## Evaluation control

`lib/evaluation.ts` remains the single grader implementation. Dataset inference/import and
human grounding review are evaluation tools; they do not run as model-selected tools.
The administrator `pilot:seal` command reads private evaluation evidence and immutable grades,
checks the existing scorer and appends a release evidence seal. This is an administrative
record requiring approved labels and a real label-approval reference; it cannot send messages,
approve an operational release, switch modes or retrain. A new evaluation supersedes a seal;
existing historical seals are not overwritten. Actual GM/AUI release approval remains a
separate privileged, audited database record. Migration 010 checks those sealed references
before the original automatic assessment finalizer can make an AI result operational.
