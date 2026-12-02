begin;

alter table public.maintenance_requests
  add column assessment_state text not null default 'pending'
    check (assessment_state in ('pending', 'processing', 'provisional', 'failed', 'assessed')),
  add column possible_danger boolean not null default false;
alter table public.request_assessments
  add column provisional boolean not null default false,
  add column configuration_fingerprint text,
  add constraint emergency_ai_flag check (source <> 'ai' or priority <> 'Emergency' or emergency_flag) not valid;
alter table public.request_audit alter column actor_id drop not null;

create table public.ai_assessment_jobs (
  request_id uuid primary key references public.maintenance_requests(id),
  state text not null default 'queued' check (state in ('queued', 'running', 'completed', 'failed')),
  queued_at timestamptz not null default now(),
  attempts integer not null default 0,
  lease_token uuid,
  lease_until timestamptz,
  independent_danger boolean not null default false,
  error_code text,
  finished_at timestamptz
);
create index ai_jobs_claim on public.ai_assessment_jobs (queued_at, request_id)
  where state in ('queued', 'running');

create function public.ai_evaluation_meets_thresholds(p_metrics jsonb)
returns boolean language sql immutable set search_path = ''
as $$
  select coalesce(bool_and(
    case when jsonb_typeof(p_metrics -> m.key) = 'number'
      then (p_metrics ->> m.key)::numeric between m.minimum and m.maximum
      else false end
  ), false)
  from (values ('valid_output_pct', 100, 100), ('priority_accuracy_pct', 85, 100),
    ('danger_handling_pct', 100, 100), ('uncertainty_pct', 95, 100),
    ('grounding_pct', 95, 100), ('false_emergency_pct', 0, 10)
  ) as m(key, minimum, maximum);
$$;
revoke all on function public.ai_evaluation_meets_thresholds(jsonb) from public, anon, authenticated, service_role;

create table public.ai_release_approvals (
  fingerprint text primary key check (fingerprint ~ '^[0-9a-f]{64}$'),
  labeled_evaluation_reference text not null check (btrim(labeled_evaluation_reference) <> ''),
  fresh_evaluation_reference text not null check (btrim(fresh_evaluation_reference) <> ''),
  labeled_metrics jsonb not null check (public.ai_evaluation_meets_thresholds(labeled_metrics)),
  fresh_metrics jsonb not null check (public.ai_evaluation_meets_thresholds(fresh_metrics)),
  gm_approval_reference text not null check (btrim(gm_approval_reference) <> ''),
  aui_approval_reference text not null check (btrim(aui_approval_reference) <> ''),
  approved_at timestamptz not null default now(),
  revoked_at timestamptz,
  check (labeled_evaluation_reference <> fresh_evaluation_reference)
);

alter table public.ai_assessment_jobs enable row level security;
alter table public.ai_release_approvals enable row level security;
revoke all on public.ai_assessment_jobs, public.ai_release_approvals from public, anon, authenticated, service_role;
grant select (request_id, state, attempts, error_code, finished_at)
  on public.ai_assessment_jobs to authenticated;
create policy staff_read_assessment_jobs on public.ai_assessment_jobs for select to authenticated
  using (exists (select 1 from public.maintenance_requests r
    where r.id = request_id and public.staff_can_read_building(r.building_slot)));

create function public.enqueue_maintenance_assessment()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.ai_assessment_jobs (request_id) values (new.id);
  return new;
end;
$$;
revoke all on function public.enqueue_maintenance_assessment() from public, anon, authenticated;
create trigger enqueue_maintenance_assessment after insert on public.maintenance_requests
  for each row execute function public.enqueue_maintenance_assessment();

-- Preserve existing effective assessments. Queue intake records without an assessment.
update public.maintenance_requests r set assessment_state = 'assessed',
  possible_danger = exists (select 1 from public.request_assessments a where a.request_id = r.id and a.emergency_flag)
where exists (select 1 from public.request_assessments a where a.request_id = r.id);
insert into public.ai_assessment_jobs (request_id, queued_at)
  select id, submitted_at from public.maintenance_requests
  where assessment_state = 'pending' and status = 'Submitted';

create function public.claim_maintenance_assessment()
returns table (request_id uuid, lease_token uuid, description text, photo_path text)
language plpgsql security definer set search_path = ''
as $$
declare
  target uuid;
  token uuid := gen_random_uuid();
begin
  select j.request_id into target from public.ai_assessment_jobs j
    where j.state = 'queued' or (j.state = 'running' and j.lease_until <= clock_timestamp())
    order by j.queued_at, j.request_id limit 1 for update skip locked;
  if not found then return; end if;

  update public.ai_assessment_jobs j set state = 'running', lease_token = token,
    lease_until = clock_timestamp() + interval '90 seconds', attempts = attempts + 1
    where j.request_id = target;
  update public.maintenance_requests set assessment_state = 'processing' where id = target;
  return query select r.id, token, r.description, r.photo_path from public.maintenance_requests r where r.id = target;
end;
$$;

create function public.record_maintenance_danger(p_request uuid, p_token uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.ai_assessment_jobs set independent_danger = true
    where request_id = p_request and lease_token = p_token and state = 'running' and lease_until > clock_timestamp();
  if not found then return false; end if;
  update public.maintenance_requests set possible_danger = true where id = p_request;
  return true;
end;
$$;

create function public.finish_maintenance_assessment(
  p_request uuid, p_token uuid, p_priority public.assessment_priority, p_flag boolean, p_explanation text,
  p_model text, p_prompt text, p_fingerprint text, p_automatic boolean, p_error text
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  approved boolean := false;
  review_required boolean;
  next_state text;
  event text;
  independent_danger boolean;
begin
  select j.independent_danger into independent_danger from public.ai_assessment_jobs j
    where j.request_id = p_request and j.lease_token = p_token
      and j.state = 'running' and j.lease_until > clock_timestamp() for update;
  if not found then return false; end if;

  if p_error is null then
    if p_automatic then
      perform 1 from public.ai_release_approvals a where a.fingerprint = p_fingerprint
        and a.revoked_at is null and a.approved_at <= now() for share;
      approved := found;
    end if;
    approved := approved and not (independent_danger and not p_flag);
    insert into public.request_assessments (request_id, priority, emergency_flag, explanation,
      source, model_version, prompt_version, provisional, configuration_fingerprint)
    values (p_request, p_priority, p_flag, p_explanation, 'ai', p_model, p_prompt, not approved, p_fingerprint);

    review_required := not approved or p_priority = 'Needs Review';
    next_state := case when approved then 'assessed' else 'provisional' end;
    event := case when review_required then 'AI assessment recorded · Human review required'
      else 'AI assessment recorded' end;
  else
    review_required := true;
    next_state := 'failed';
    event := 'Assessment unavailable · Human review required';
  end if;

  update public.maintenance_requests set assessment_state = next_state,
    possible_danger = possible_danger or coalesce(p_flag, false) or independent_danger,
    status = case when review_required and status = 'Submitted' then 'Awaiting Human Review' else status end
    where id = p_request;

  update public.ai_assessment_jobs set state = case when p_error is null then 'completed' else 'failed' end,
    error_code = p_error, finished_at = clock_timestamp(), lease_token = null, lease_until = null
    where request_id = p_request;
  insert into public.request_audit (request_id, action) values (p_request, event);
  return true;
end;
$$;

create function public.review_maintenance_assessment(
  p_request uuid, p_priority public.assessment_priority, p_flag boolean, p_explanation text
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  current_status text;
begin
  perform 1 from public.memberships where user_id = actor and role = 'gm' for share;
  if not found then raise exception 'GM membership required' using errcode = '42501'; end if;
  if p_priority is null or p_flag is null or p_explanation is null
      or length(btrim(p_explanation)) not between 1 and 2000
      or (p_priority = 'Emergency' and not p_flag) then
    raise exception 'Invalid review decision' using errcode = '22023';
  end if;
  perform 1 from public.ai_assessment_jobs where request_id = p_request and state in ('completed', 'failed') for update;
  if not found then return false; end if;
  select status into current_status from public.maintenance_requests where id = p_request for update;
  if current_status is distinct from 'Awaiting Human Review' then return false; end if;

  insert into public.request_assessments (request_id, priority, emergency_flag, explanation, source, reviewer_id)
  values (p_request, p_priority, p_flag, btrim(p_explanation), 'human', actor);
  update public.maintenance_requests set assessment_state = 'assessed',
    possible_danger = possible_danger or p_flag,
    status = case when p_priority = 'Needs Review' then 'Awaiting Human Review' else 'Submitted' end
    where id = p_request;
  insert into public.request_audit (request_id, actor_id, action)
    values (p_request, actor, case when p_priority = 'Needs Review' then 'GM reviewed · Further review needed'
      else 'GM confirmed or corrected assessment · Returned to submitted queue' end);
  return true;
end;
$$;

revoke all on function public.claim_maintenance_assessment(), public.record_maintenance_danger(uuid, uuid),
  public.finish_maintenance_assessment(uuid, uuid, public.assessment_priority, boolean, text, text, text, text, boolean, text)
  from public, anon, authenticated;
grant execute on function public.claim_maintenance_assessment(), public.record_maintenance_danger(uuid, uuid),
  public.finish_maintenance_assessment(uuid, uuid, public.assessment_priority, boolean, text, text, text, text, boolean, text)
  to service_role;
revoke all on function public.review_maintenance_assessment(uuid, public.assessment_priority, boolean, text)
  from public, anon;
grant execute on function public.review_maintenance_assessment(uuid, public.assessment_priority, boolean, text)
  to authenticated;

create policy owner_effective_assessment on public.request_assessments for select to authenticated
  using (not provisional and exists (
    select 1 from public.maintenance_requests r where r.id = request_id and r.student_id = (select auth.uid())
      and exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.role = 'student')
  ));

create view public.student_request_assessment with (security_invoker = true) as
select r.id, a.priority, a.explanation
from public.maintenance_requests r
left join lateral (
  select s.priority, s.explanation from public.request_assessments s
  where s.request_id = r.id and not s.provisional order by s.assessed_at desc, s.id desc limit 1
) a on true
where r.student_id = (select auth.uid());
revoke all on public.student_request_assessment from public, anon, authenticated;
grant select on public.student_request_assessment to authenticated;

create or replace view public.gm_requests with (security_invoker = true) as
select r.id, r.student_id, r.building_slot, r.building_name, r.room, r.description,
  r.availability, r.status, r.submitted_at, r.acknowledged_at, r.acknowledged_by,
  public.staff_request_student_email(r.id) as student_email,
  a.priority, a.emergency_flag, a.explanation, a.assessed_at, a.source,
  a.model_version, a.prompt_version,
  (coalesce(a.priority = 'Needs Review', false) or r.status = 'Awaiting Human Review') as in_review,
  case a.priority when 'Emergency' then 1 when 'High' then 2 when 'Normal' then 3 else 4 end as priority_order,
  r.assessment_state, (r.possible_danger or coalesce(a.emergency_flag or a.priority = 'Emergency', false)) as possible_danger
from public.maintenance_requests r
left join lateral (
  select s.* from public.request_assessments s
  where s.request_id = r.id and not s.provisional order by s.assessed_at desc, s.id desc limit 1
) a on true
where public.staff_can_read_building(r.building_slot);


drop function public.gm_request_queue(boolean, text, text, text, smallint, date, text, integer);
create function public.gm_request_queue(
  p_review boolean, p_search text, p_priority text, p_status text,
  p_building smallint, p_date date, p_ack text, p_offset integer
)
returns table (request_id uuid, student_id uuid, student_email text, building_name text,
  room text, description_preview text, submitted_at timestamptz,
  priority public.assessment_priority, status text, acknowledged_at timestamptz,
  total_count bigint, assessment_state text, possible_danger boolean)
language sql stable security invoker set search_path = ''
as $$
  select r.id, r.student_id, r.student_email, r.building_name, r.room,
    left(r.description, 140), r.submitted_at, r.priority, r.status, r.acknowledged_at, count(*) over (), r.assessment_state, r.possible_danger
  from public.gm_requests r
  where r.in_review = p_review
    and (p_priority is null or coalesce(r.priority::text, 'Pending Assessment') = p_priority)
    and (p_status is null or r.status = p_status)
    and (p_building is null or r.building_slot = p_building)
    and (p_date is null or (r.submitted_at at time zone 'Africa/Casablanca')::date = p_date)
    and (p_ack is null or (p_ack = 'yes' and r.acknowledged_at is not null)
      or (p_ack = 'no' and r.acknowledged_at is null))
    and (nullif(p_search, '') is null or strpos(lower(concat_ws(' ', r.id, r.student_id,
      r.student_email, r.building_name, r.room, r.description)), lower(left(p_search, 120))) > 0)
  order by case when p_review then case when r.possible_danger then 0 else 1 end else r.priority_order end, r.submitted_at, r.id
  limit 15 offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.gm_request_queue(boolean, text, text, text, smallint, date, text, integer) from public, anon;
grant execute on function public.gm_request_queue(boolean, text, text, text, smallint, date, text, integer) to authenticated;

commit;
