# Database reference

## Schema and installation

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


