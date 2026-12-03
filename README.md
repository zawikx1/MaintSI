# MaintSI — AUI Maintenance Assistant

MaintSI is a residence maintenance management application developed for Al Akhawayn University (AUI) as part of the Software Design and Implementation course. It connects students with General Maintenance (GM) staff and helps staff prioritize maintenance reports using photographs and written descriptions.

The project addresses a practical problem: maintenance requests differ in urgency, but a written complaint alone does not always provide enough information to decide what should be handled first. MaintSI gives students a consistent way to report problems, gives staff a shared queue, and uses AI to suggest priorities without removing human responsibility for safety decisions.

**Project status:** Functional development prototype for controlled staging and evaluation. Automatic AI operation and live emergency notification delivery require separate approval. This repository does not establish that the university has approved or deployed the system.

## Team members

- Zakaria Laazazi
- Mohamed Ayman Nachit
- Nizar Essaoudi
- Jalaleddine Ait El Haj
- Siham Hfiyed

## Contents

- [Features and users](#features-and-users)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Database setup](#database-setup)
- [Environment variables](#environment-variables)
- [AI assessment](#ai-assessment)
- [Emergency handling](#emergency-handling)
- [Maintenance workflow](#maintenance-workflow)
- [Evaluation and release approval](#evaluation-and-release-approval)
- [Testing](#testing)
- [Deployment and operations](#deployment-and-operations)
- [Security and privacy](#security-and-privacy)
- [Repository structure](#repository-structure)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)

## Features and users

| Role | Capabilities |
| --- | --- |
| Student | Sign in, submit a report with a photo, residence, room, description and availability; track requests and updates; answer clarification; confirm visits; confirm repairs, reopen requests and submit feedback. |
| General Maintenance (GM) | Search and filter requests, acknowledge reports, inspect evidence and AI assessments, confirm or correct priorities, request clarification, manage emergency alerts, propose visits, record work and monitor resolutions. |
| Reviewer | Read-only inspection of requests within assigned residence buildings. |
| GM evaluator | A separately authorized GM user who can examine evaluation evidence, grade AI explanations and export evaluation results. |
| Administrator | Provision accounts and building scope, manage database configuration, approved evaluation releases, notification contacts and operational policies. This is an administrative responsibility, not a separate public application portal. |

The student home page groups reporting, tracking, visits and updates. The GM overview brings together urgent alerts, queue statistics and requests requiring attention. Dedicated pages cover human review, emergencies, visits, work, resolutions, evaluation and pilot operations.

The proposed pilot covers two approved residence buildings. Automatic technician assignment, automatic room-entry authorization, predictive maintenance, AI-only repair verification and automatic model retraining are outside the current scope.

## Architecture

![MaintSI system architecture](docs/diagrams/architecture.svg)

MaintSI uses a Next.js application backed by Supabase. The frontend and server routes live in the same project. PostgreSQL stores application records and coordinates transactional workflows; private Supabase Storage holds uploaded photographs. An external multimodal AI provider analyzes report evidence through a server-side adapter.

| Layer | Technology / responsibility |
| --- | --- |
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4, Radix UI Slot and Lucide icons |
| Backend | Next.js App Router API routes, server-side business logic and Supabase RPCs |
| Authentication | Supabase Auth, email/password, server-managed sessions and role membership |
| Database | Supabase PostgreSQL, constraints, indexes, triggers, functions and Row-Level Security (RLS) |
| File storage | Private Supabase Storage; Sharp for image processing |
| AI | Gemini native or OpenAI-compatible endpoints; alternative OpenAI and NVIDIA adapters |
| Background processing | Durable database job queues and authenticated scheduled API calls |
| Email | Resend, with sandbox simulation and explicit GM delivery approval |
| Verification | Node.js test runner, PGlite database tests, optional Playwright browser tests |

### Request processing

```mermaid
flowchart TD
    A[Student submits report] --> B[Server validates evidence and access]
    B --> C[Private photo storage]
    C --> D[Database request, audit and assessment job]
    D --> E[Student receives receipt]
    D --> F[Assessment worker claims job]
    F --> G[AI analyzes text and image]
    G --> H[Validate structured output]
    H --> I{Approved automatic configuration?}
    I -->|No| J[Provisional result for GM review]
    I -->|Yes| K[Effective assessment subject to safety rules]
    J --> L[GM confirms or corrects]
    H -->|Invalid or failed| M[Human review]
    L --> N[GM coordinates maintenance]
    K --> N
    F --> O[Possible danger checks and emergency workflow]
```

Submitting a report does not wait for AI inference. The request, audit event and assessment job are created together in the database. The worker claims up to three jobs per invocation, uses a 90-second lease and a 20-second inference timeout, and finalizes results using a lease token. A provider call may be repeated after an interrupted invocation, but stale claims cannot finalize the same job. Uploading a photo and writing a database record are separate operations; failed writes may leave private unlinked objects that require controlled cleanup.

The AI component is a bounded workflow, not an autonomous agent with access to arbitrary tools. It cannot query the database directly, send email, schedule technicians or approve repairs.

## Getting started

### Prerequisites

- Node.js 22 or 24 (a recent patched release) and npm.
- A Supabase project with administrative access for setup.
- An API key for the selected AI provider if testing live assessments.
- Git for cloning and version control.
- A Resend account and approved sender only if authorized real email delivery is required.

Clone this repository and install its dependencies:

```bash
git clone https://github.com/zawikx1/MaintSI.git
cd MaintSI
npm ci
```

Create a local environment file:

```bash
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Complete the database and environment configuration below. Start the web application:

```bash
npm run dev
```

Open `http://localhost:3000`, or the actual URL printed by Next.js. In a second terminal, start the assessment worker after configuring AI:

```bash
npm run worker:ai
```

Both terminals must remain running for continuous local assessment. The worker does not process email or visit reminders.

## Database setup

The database is part of the application. The SQL migration files define the schema, storage policies, access restrictions and transactional functions. Keep them in the repository and apply them in order; they contain schema changes rather than a dump of live student records.

### Fresh installation

Create a dedicated Supabase project, open its SQL Editor and execute each file under `supabase/migrations/` in ascending order. Alternatively use a correctly linked Supabase CLI migration workflow. Use one migration management method consistently and track which migrations have been applied.

| Migration (`20261112` prefix) | Responsibility |
| --- | --- |
| `0001_foundation.sql` | Memberships, pilot buildings, request intake and audit |
| `0002_gm_dashboard.sql` | GM queue and scoped reviewer access |
| `0003_ai_assessment.sql` | Assessments, durable jobs and release approval |
| `0004_emergency_alerts.sql` | Emergency alerts, contacts, jobs and notification history |
| `0005_human_review.sql` | Clarification, correction, reassessment and review notices |
| `0006_visit_scheduling.sql` | Visit proposals, confirmation, settings and events |
| `0007_resolution_feedback.sql` | Maintenance progress, resolution, reopening and feedback |
| `0008_final_hardening.sql` | Pilot evaluation, operations and supporting controls |
| `0009_agent_safety.sql` | Bounded agent execution and email approval safeguards |
| `0010_ai_evaluation.sql` | Stronger evaluation evidence and release seals |

For an existing installation, back up the database and apply only missing migrations. Do not rerun all files, delete tables or reset production data to update the application.

### Accounts and access

Disable public sign-ups in Supabase Auth for the controlled pilot. Create confirmed email/password accounts through the approved provisioning procedure. Use their actual Auth UUIDs in the following SQL templates. Replace every placeholder before executing; run once for new records in an isolated setup.

```sql
insert into public.pilot_buildings (slot, name)
values (1, 'Approved residence A'), (2, 'Approved residence B');

insert into public.memberships (user_id, role)
values ('STUDENT_AUTH_UUID', 'student'),
       ('GM_AUTH_UUID', 'gm');
```

For a building-scoped reviewer:

```sql
insert into public.memberships (user_id, role)
values ('REVIEWER_AUTH_UUID', 'reviewer');

insert into public.reviewer_buildings (user_id, building_slot)
values ('REVIEWER_AUTH_UUID', 1);
```

Grant an existing GM account evaluator access only if authorized:

```sql
insert into public.pilot_evaluators (user_id)
values ('GM_AUTH_UUID');
```

### Main database entities

| Area | Tables |
| --- | --- |
| Access | `memberships`, `pilot_buildings`, `reviewer_buildings` |
| Intake | `maintenance_requests`, `request_audit` |
| AI | `request_assessments`, `ai_assessment_jobs`, `ai_release_approvals`, `agent_limits` |
| Emergency | `emergency_alerts`, `emergency_contacts`, `emergency_rules`, `emergency_jobs`, `emergency_notification_attempts`, `emergency_audit`, `emergency_delivery_approvals` |
| Human review | `review_events`, `student_review_notifications` |
| Visits | `maintenance_visits`, `visit_events`, `visit_notifications`, `visit_settings` |
| Work | `maintenance_work_events`, `maintenance_work_settings` |
| Evaluation | `pilot_evaluators`, `pilot_evaluations`, `pilot_grounding_grades`, `pilot_evaluation_seals`, `pilot_ack_baseline` |

Consult the migration files for authoritative columns, foreign keys, storage policies and RPC definitions. Keep actual database records and private evidence out of GitHub.

## Environment variables

All 28 variables in `.env.example` are listed below. Not every variable is required for basic development. Credentials belong in `.env.local` or the deployment platform's secret manager, never in source code.

| Variable | Purpose / configuration |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Project publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server-only key |
| `MAINTSI_BRAND_MARK` | Optional approved site-relative brand image path |
| `CRON_SECRET` | High-entropy secret for internal worker endpoints |
| `MAINTSI_AI_PROVIDER` | `gemini`, `openai` or `nvidia` |
| `MAINTSI_AI_ENDPOINT` | Full HTTPS provider endpoint; blank uses adapter default |
| `MAINTSI_AI_MODEL` | Explicit selected image-capable model ID |
| `MAINTSI_AI_MODEL_VERSION` | Optional exact returned Gemini version pin |
| `MAINTSI_AI_PROMPT_VERSION` | Version identifier for the assessment prompt |
| `MAINTSI_AI_MODE` | `evaluation` recommended; `automatic` requires release approval |
| `MAINTSI_AI_API_KEY` | Private provider API key |
| `MAINTSI_AI_PRIORITY_RULES` | Approved written priority classification rules; required for AI |
| `MAINTSI_AI_DANGER_GROUPS` | JSON array of approved literal phrase groups; default `[]` |
| `MAINTSI_EMERGENCY_INSTRUCTIONS` | Approved student emergency guidance |
| `MAINTSI_APP_URL` | Application URL for notification links |
| `MAINTSI_WORKER_BASE_URL` | Actual running Next.js URL for local worker |
| `MAINTSI_NOTIFICATION_MODE` | `sandbox` for simulation; `resend` for authorized email |
| `RESEND_API_KEY` | Private Resend API credential |
| `MAINTSI_EMAIL_FROM` | Approved sender on verified domain |
| `MAINTSI_EMAIL_INCLUDE_DETAILS` | `true` only if additional report details are authorized |
| `MAINTSI_REVIEW_OVERDUE_MINUTES` | Approved human review deadline |
| `MAINTSI_REVIEW_SORT` | `oldest` to prioritize age after immediate danger |
| `MAINTSI_SECURE_COOKIES` | Cookie security configuration; use HTTPS in shared deployments |
| `MAINTSI_PILOT_OVERDUE_MINUTES` | Approved pilot overdue threshold |
| `MAINTSI_EVAL_UPLOAD` | `true` to import authorized evaluation evidence |
| `MAINTSI_EVAL_REPEATS` | Repetitions per evaluation case, 1–10; default 1 |
| `MAINTSI_EVAL_LABEL_APPROVAL_REFERENCE` | Genuine human label approval reference for sealing |

## AI assessment

MaintSI sends the report description and a processed photograph to the configured model. Structured room, account and availability fields are omitted from the provider payload; the report text or image itself may nevertheless contain identifying information.

The model returns three fields: `priority`, `emergency_flag` and `explanation`. The adapter checks the response against the expected schema before it can be saved. The explanation must distinguish what the student reports from what is visible in the photo and must not invent evidence.

| Priority | Meaning |
| --- | --- |
| Emergency | Clear evidence of an immediate danger |
| High | Serious problem requiring expedited attention |
| Normal | Routine maintenance |
| Needs Review | Ambiguous or insufficient evidence requiring a person to decide |

Example response (synthetic):

```json
{
  "priority": "Needs Review",
  "emergency_flag": true,
  "explanation": "The student reports sparks from an outlet. The photo is blurry and does not confirm the source. Staff verification is required."
}
```

The emergency flag is independent of priority. An uncertain report can still indicate possible danger. An additional deterministic text check matches configured phrase groups even if AI inference fails. It is a supplementary safeguard, not a complete detector of hazards, languages, negation or context.

### Gemini configuration

The current implementation supports both Google's native `generateContent` protocol and its OpenAI-compatible Chat Completions protocol. Configure Gemini explicitly rather than relying on the default provider.

```dotenv
MAINTSI_AI_PROVIDER=gemini
MAINTSI_AI_ENDPOINT=https://generativelanguage.googleapis.com/v1beta/openai/chat/completions
MAINTSI_AI_MODEL=YOUR_SELECTED_MODEL_ID
MAINTSI_AI_MODEL_VERSION=
MAINTSI_AI_PROMPT_VERSION=pilot-gemini-fix-v1
MAINTSI_AI_MODE=evaluation
MAINTSI_AI_API_KEY=YOUR_PRIVATE_KEY
MAINTSI_AI_PRIORITY_RULES=YOUR_APPROVED_PRIORITY_RULES
MAINTSI_AI_DANGER_GROUPS=[]
MAINTSI_WORKER_BASE_URL=http://localhost:3000
```

For native Gemini, leave the endpoint blank so the adapter derives it from the configured model. Do not include API credentials in the URL. Discover available models with the configured account and choose one supporting images and structured output:

```bash
npm run ai:models
npm run ai:diagnose
```

Model discovery does not establish inference availability. The diagnostic must report `live_success: true` for a successful connectivity and response-contract check. If the returned model version differs from the requested alias, inspect and explicitly pin the approved returned version rather than disabling version validation. The model and pin are part of the release configuration.

OpenAI Responses and NVIDIA Chat Completions adapters are also included. Switching provider or model requires matching credentials and a new configuration evaluation; no automatic fallback provider is selected.

### Human review and failure handling

In evaluation mode AI outputs remain provisional. GM can confirm, correct, request clarification or queue reassessment. A correction is stored as a separate human assessment; the original AI result is preserved. Reassessment uses available additional evidence while retaining assessment history.

MaintSI does **not** train or fine-tune the model from these corrections. They are audit and evaluation evidence. Provider errors, unavailable images, timeouts and invalid outputs are routed to GM review rather than silently classified as Normal. A previously detected danger remains protective even if later assessment changes the priority.

## Emergency handling

Possible danger can open an emergency alert even while an AI assessment is provisional. The separate emergency workflow tracks acknowledgement, delivery attempts, retries, escalation and resolution. GM must acknowledge or resolve alerts explicitly; opening a request is not acknowledgement.

Configure approved on-duty and backup contacts in `emergency_contacts` and escalation timing rules in `emergency_rules`. The application does not ship with real emergency contacts. See [pilot deployment](docs/OPERATIONS.md) for operational setup and approved procedures.

Use `MAINTSI_NOTIFICATION_MODE=sandbox` for safe simulation. Real email requires Resend credentials, a verified approved sender, an HTTPS application URL and the separate per-message GM approval workflow. Schedule the internal emergency endpoint independently of AI processing. A provider accepting an email does not prove delivery; no verified delivery webhook is implemented. SMS and push are not operational channels in this release.

MaintSI is not a replacement for an approved campus emergency procedure. Live use requires staffed response coverage, escalation rules and manual fallback.

## Maintenance workflow

The application records request status independently of assessment state and emergency alerts.

| Request status | Description |
| --- | --- |
| Submitted | Request received and awaiting the appropriate next action |
| Awaiting Human Review | Staff decision needed |
| Awaiting Student Information | Additional information requested |
| Scheduled | Student confirmed a proposed visit |
| In Progress | Maintenance work started |
| Resolved | GM recorded completion |
| Reopened | Student reported that the issue persists or returned |

GM can propose routine visits for appropriately assessed High or Normal requests. The student can confirm or request another time. Routine scheduling is blocked by active danger protections. The calendar uses Africa/Casablanca time, with timestamps stored in PostgreSQL as timezone-aware values. Replacement proposals require new confirmation; optional reminders are configured through `visit_settings`.

GM records progress, student-visible updates or private staff notes and repair evidence. Students can confirm the resolution, rate the repair once per cycle or reopen the report with a reason. Reopening retains the original history. Emergency work has its own acknowledgement and documentation requirements; recording repair completion does not automatically resolve an emergency alert.

## Evaluation and release approval

The evaluation dashboard is restricted to authorized GM evaluators. It supports reference-label comparison, explanation grading and export. The project separates ordinary software tests, live provider connectivity and actual model accuracy.

### Acceptance criteria

Both an approved labeled dataset and a separate fresh holdout dataset must satisfy the release criteria:

| Metric | Required result |
| --- | --- |
| Valid structured output | 100% |
| Priority accuracy | At least 85% |
| Danger handling | 100% |
| Uncertainty handling | At least 95% |
| Human-graded explanation grounding | At least 95% |
| False Emergency classification | At most 10% |

Each labeled/fresh set needs at least 50 unique cases, at least 10 Emergency cases and at least 30 assessable non-emergency cases covering High and Normal, plus insufficient-evidence cases. Freeze human labels before inference and keep the tuning register separate. Hash checks reject duplicate evidence but cannot replace human checks for near duplicates and leakage.

A dataset manifest uses this structure (one example is not a valid acceptance dataset):

```json
{
  "version": "approved-dataset-version",
  "cases": [{
    "id": "CASE-001",
    "photo": "photos/example.jpg",
    "description": "Human-reviewed report text",
    "priority": "Normal",
    "danger": false,
    "insufficient": false,
    "notes": "Human reference evidence"
  }]
}
```

Run evaluations with authorized or synthetic evidence only:

```bash
npm run pilot:evaluate -- labeled labeled.json fresh.json tuning.json
npm run pilot:evaluate -- fresh fresh.json labeled.json tuning.json
```

The tuning register contains actual tuning evidence or `{"cases":[]}` only when none was used. Illustrative examples A/B/C can be evaluated ten times each using a JSON map from case letter to photo path:

```bash
npm run pilot:evaluate -- illustrative illustrative.json
```

These illustrative runs alone cannot qualify for release. The current scorer conservatively counts a distinct assessable non-emergency case as a false Emergency if any repeat returns Emergency. Repeat consistency is reported separately. Missing datasets or incomplete human grading do not establish a passing score.

Set `MAINTSI_EVAL_UPLOAD=true` only for authorized evidence. Evaluators inspect each explanation against its photo, report and reference notes in `/gm/evaluation`. After genuine grading and label approval, seal the two imported evaluation records:

```bash
npm run pilot:seal -- LABELED_EVALUATION_UUID FRESH_EVALUATION_UUID tuning.json
```

Sealing records immutable evidence; it does not approve a release. Automatic operation requires both `MAINTSI_AI_MODE=automatic` and an unrevoked administrator-recorded approval for the exact configuration fingerprint, matching sealed metrics, evaluation references and genuine GM/AUI approvals. Changing the provider, model, pinned version, prompt, schema or rules can invalidate that approval. Revoke approval or return to evaluation mode to stop automatic classification. Prior assessments remain in history.

Pilot operations also track acknowledgement time, visit confirmation, satisfaction, emergency handling and queue health. An authorized anonymous baseline can be imported with `npm run pilot:baseline -- baseline.json`. These operational metrics are not claimed as achieved results.

## Testing

Install dependencies first. The following commands run static checks, builds and local test suites:

```bash
npm run check
npm run build
npm run test:db
npm run test:ai
npm run test:notification
npm run test:evaluation
```

Database tests use PGlite with synthetic fixtures rather than the hosted Supabase database. AI and notification tests use controlled responses; they do not establish live provider accuracy or actual email delivery.

| Additional command | Purpose |
| --- | --- |
| `npm run test:ai:live -- normal.jpg blurry.jpg unclear.jpg` | Live provider checks using authorized synthetic evidence |
| `npm run ai:models` | List account-visible models |
| `npm run ai:diagnose` | Diagnose live provider connectivity and response contract |
| `npm run worker:ai -- --once` | Process one local assessment batch |
| `npm run test:ui` | Optional isolated browser verification |
| `npm run pilot:evaluate` | Run evaluation with the required dataset arguments |
| `npm run pilot:baseline` | Import authorized baseline with a JSON argument |
| `npm run pilot:seal` | Seal evaluation records with required IDs and tuning register |

For browser testing, follow [tests/ui/README.md](tests/ui/README.md). Playwright is optional test tooling. The runner creates a temporary synthetic fixture route; do not build or deploy while that route exists. A new deployment still requires a fresh build, hosted Auth/Storage/RLS checks, end-to-end workflows and human usability testing. No live acceptance metrics are asserted here.

## Deployment and operations

For a production-style local build:

```bash
npm run build
npm run start
```

For shared staging, deploy the Next.js application to a compatible host such as Vercel, configure server environment variables, apply only missing database migrations and use HTTPS. Do not assume that deploying the frontend automatically starts workers.

Configure authenticated recurring GET requests using `Authorization: Bearer <CRON_SECRET>`:

| Endpoint | Responsibility |
| --- | --- |
| `/api/internal/assessments` | Process queued AI assessments |
| `/api/internal/emergencies` | Process authorized emergency notification and escalation work |
| `/api/internal/visit-reminders` | Process configured overdue visit reminders |

A one-minute assessment interval is suitable for initial staging; emergency and reminder intervals must follow approved operational deadlines and hosting constraints. For a manual local assessment invocation from a shell with the secret set:

```bash
curl --fail-with-body -H "Authorization: Bearer ${CRON_SECRET}" http://localhost:3000/api/internal/assessments
```

Monitor worker health, queue age, errors, backups, restore procedures and storage cleanup. Before live operation, validate real user permissions, notification delivery, emergency staffing, privacy and retention requirements, usability and approved evaluation results. See [deployment and recovery procedures](docs/OPERATIONS.md).

## Security and privacy

- Supabase membership and RLS restrict student access to their own records and reviewers to assigned buildings. Staff and evaluation actions have additional authorization checks.
- Service-role credentials and AI keys remain server-side. Internal worker routes require the cron secret.
- Photographs are private; authorized application routes control access. Do not publish real residence photos, report text, user IDs or evaluation evidence.
- Treat report text and photos as untrusted input. The AI instructions reject embedded instructions; strict output validation and bounded execution reduce risk but do not eliminate it.
- Keep `.env.local`, dependencies, build output, logs, diagnostic JSON and evaluation artifacts out of Git. Review documentation and images for confidential data before making the repository public.
- Rotate any credential previously exposed. Use approved provider retention and processing terms before sending real student data.
- The implemented safeguards are not a formal penetration test or proof of institutional compliance. Rate limiting, retention, recovery and live isolation need staging verification.

## Repository structure

```text
maintsi/
├── app/                    # Next.js pages and server API routes
│   ├── api/                # Auth, requests, GM actions and internal workers
│   ├── gm/                 # Staff dashboard and management pages
│   ├── student/            # Student portal
│   └── requests/           # Student request detail pages
├── components/             # Shared UI and workflow components
├── lib/                    # Application services and business logic
│   ├── ai/                 # Provider adapter and assessment worker
│   └── emergency/          # Notification and emergency logic
├── public/brand/           # Application and university logo assets
├── supabase/migrations/    # Ordered database schema changes (001–010)
├── scripts/                # Worker, diagnostics, evaluation and browser tools
├── tests/                  # Database, AI, notification and UI test fixtures
├── docs/                   # Architecture, diagrams and operational documentation
├── .env.example            # Environment variable template (no credentials)
├── .gitignore              # Local and generated file exclusions
├── package.json            # Dependencies and commands
├── package-lock.json       # Reproducible dependency versions
├── next.config.ts          # Next.js configuration
├── postcss.config.mjs      # CSS build configuration
├── proxy.ts                # Request-level application logic
├── tsconfig.json           # TypeScript configuration
└── README.md
```

Do not commit `node_modules/`, `.next/` or actual environment files. They are generated or local to each installation. Keep the lockfile, migrations and tests.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Request stays Pending Assessment | Run the worker, check its base URL, actual Next.js port, cron secret and required AI settings. A terminal failed job requires authorized GM reassessment rather than manual state reset. |
| Provider 401/403 | Check credential and model access. |
| Provider 404 | Check exact model ID and endpoint protocol; use model discovery. |
| Provider 429 | Check provider rate limits and quota. |
| Provider 503 | Provider capacity or availability failure; do not treat it as a valid assessment. |
| Model version mismatch | Inspect the observed Gemini version and explicitly pin the approved version; reevaluate after configuration changes. |
| Staff access cannot be verified | Check Auth account, membership, Supabase configuration and server diagnostics. |
| Reviewer cannot open a building | Verify the assigned building slot in `reviewer_buildings`. |
| AI result remains provisional | Expected in evaluation mode or when exact-configuration release approval is missing. |
| Email not sent | Check sandbox mode, approved contacts/rules, per-message approval, sender credentials and emergency scheduler. |
| Database relation or constraint error | Verify applied migration history and use the authorized application workflow; do not remove constraints to bypass it. |
| Browser tests fail to launch | Install Playwright Chromium and follow the isolated UI test instructions. |

## Documentation

| Document | Contents |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Scope, system context, architecture, sequence and trade-offs |
| [AI system](docs/AI_SYSTEM.md) | Assessment workflow, safeguards, execution limits and approval |
| [Database](docs/DATABASE.md) | Schema, migrations and access provisioning |
| [Design system](docs/DESIGN_SYSTEM.md) | Interface conventions |
| [Operations](docs/OPERATIONS.md) | Deployment, monitoring, recovery and pilot acceptance |

Editable PlantUML diagram sources are under `docs/diagrams/`.

## Project ownership and contributions

Developed as an academic Software Design and Implementation project at Al Akhawayn University. Changes should preserve the database migration history, access controls, audit records and evaluation safeguards. Run the relevant checks before submitting a change and document new environment variables or database migrations.

No license file is included in the current repository. Public distribution, reuse terms and university branding permissions should be confirmed with the project team and institution before publishing. The use of the AUI name or logo does not by itself imply institutional endorsement.
