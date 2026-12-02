# System architecture

## Scope and responsibilities

The application supports a controlled residence maintenance workflow; operational pilot approval remains pending.

| Users | Responsibilities |
|---|---|
| Students | Submit photo, description, residence/room and availability; track requests; answer clarification; confirm visits and apparent resolution; reopen and rate repairs |
| General Maintenance staff | Acknowledge prioritized work; check AI output; correct priorities; coordinate visits; manage emergency alerts; record progress and repair evidence |
| Authorized initial reviewers | Inspect assigned cases within their existing read-only building scopes; GM accounts separately granted evaluator membership can grade evaluation explanations |

### Supported workflows

Mandatory photo, description, location and availability; multimodal priority
assessment; an independent emergency flag; the prioritized GM queue; human
exception review; emergency alerts; proposed and student-confirmed visits;
progress, resolution, reopening and feedback; initial human-checked evaluation
and controlled automatic operation after exact-configuration approval.

### Scope exclusions

1. Automatic technician assignment and matching.
2. Automatic room-entry authorization.
3. Predictive maintenance.

The application also excludes AI-only repair verification and automatic retraining.
Technician coordination stays with GM using the external university process.
The proposed pilot covers two GM-selected residence buildings. It begins with
two-week baseline measurement, human-checked testing and, only after approved
acceptance, a proposed six-week automatic-operation pilot.

## System context

![MaintSI context](diagrams/context.svg)

Editable source: [context.puml](diagrams/context.puml).

MaintSI integrates Supabase Auth, PostgreSQL and private Storage, a configured multimodal inference provider (including Gemini), Resend for explicitly approved email, and an authenticated hosting scheduler. The model and browser do not have direct access to privileged worker operations. Students, GM staff and authorized building-scoped reviewers use the application within their assigned permissions.

## Components

![Implemented architecture](diagrams/architecture.svg)

Editable source: [architecture.puml](diagrams/architecture.puml).

The AI orchestration is a fixed server workflow, not an LLM selecting arbitrary
tools. The model sees the report text and image, then returns one structured
decision. It cannot call SQL, send mail, schedule a technician or access
sessions. Its decision is validated before persistence.

The worker calls request/photo capabilities, the provider adapter and
transactional finalization RPCs. The emergency worker is a separate durable
workflow. Clarification, correction, scheduling and maintenance completion
are ordinary authenticated application actions initiated by people. They
are not model-invoked tools. Human GM review controls evaluation-mode outputs.
Automatic classification has the existing labeled/fresh measurement and
GM/AUI release approval gate for an exact configuration fingerprint.

Supabase functions and triggers supply durable coordination, database-time
events and atomic writes. Upload bytes and PostgreSQL are separate services:
an upload may remain unreferenced after a later write failure. Follow the
documented inventory and Storage API cleanup process.

All arrows describe the relevant interaction. Rendering does not establish
live provider or hosting verification.

## Request processing sequence

![Agent sequence](diagrams/agent-sequence.svg)

Editable source: [agent-sequence.puml](diagrams/agent-sequence.puml).

The loop is lease recovery, not a policy of retrying every failed inference.
Ordinary provider failure is terminal for that job and goes straight to GM.
A separately authorized reassessment is a new bounded run. The diagram uses
the shipped defaults; database administrator changes must remain within
the constraints in migration 009.

The submission receipt precedes inference. Independent text-danger checking
occurs before the provider call so its outcome survives provider failure.
Image-derived flags arise from the validated provider response. The model
performs no external business action.

External email requires explicit GM approval of its exact payload. Unapproved sends retain an active alert for manual handling. Sandbox mode does not contact the email provider.

## Design trade-offs

Decision — Uncertain or failed AI assessments require human review.

Why — Prevent unreliable classifications from controlling maintenance urgency.

Downside — More GM work and longer acknowledgment or review waiting times.

How we will notice — Monitor referral share and median age in Awaiting Human Review.
