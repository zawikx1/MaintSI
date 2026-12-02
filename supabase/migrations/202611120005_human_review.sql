begin;
create table public.review_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.maintenance_requests(id),
  actor_id uuid not null references public.memberships(user_id),
  action_key uuid not null,
  kind text not null check (kind in ('student_report','gm_report','question','answer','reassess','confirm','correct')),
  body text not null check (length(btrim(body)) between 1 and 3000),
  notes text check (length(notes)<=1000),
  photo_path text unique,
  related_event uuid references public.review_events(id),
  prior_priority public.assessment_priority,
  new_priority public.assessment_priority,
  prior_error_code text,
  safety_review boolean not null default false,
  created_at timestamptz not null default now(),
  unique(actor_id, action_key)
);
create index review_event_request on public.review_events(request_id,created_at desc);
create unique index review_one_answer on public.review_events(related_event) where kind='answer';

create table public.student_review_notifications (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.maintenance_requests(id),
  event_id uuid not null unique references public.review_events(id),
  message text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index review_notification_request on public.student_review_notifications(request_id, created_at desc);
alter table public.review_events enable row level security;
alter table public.student_review_notifications enable row level security;
revoke all on public.review_events,public.student_review_notifications from public,anon,authenticated;
grant select on public.review_events,public.student_review_notifications to authenticated;
create policy review_evidence_read on public.review_events for select to authenticated
using (exists (select 1 from public.maintenance_requests r where r.id=request_id));
create policy owner_review_notifications on public.student_review_notifications for select to authenticated
using (exists (select 1 from public.maintenance_requests r where r.id=request_id and r.student_id=(select auth.uid())));
create policy review_photo_read on storage.objects for select to authenticated
using (bucket_id='request-photos' and exists (select 1 from public.review_events e where e.photo_path=storage.objects.name));

alter table public.ai_assessment_jobs add column review_event_id uuid references public.review_events(id);

create function public.submit_review_action(
  p_actor uuid,p_request uuid,p_key uuid,p_kind text,p_body text,p_notes text,p_photo text,
  p_priority public.assessment_priority,p_flag boolean,p_safety boolean,p_danger boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := p_actor;
  actor_role text;
  req public.maintenance_requests;
  latest public.request_assessments;
  ai public.request_assessments;
  job public.ai_assessment_jobs;
  target uuid;
  question uuid;
  message text;
begin
  select role into actor_role from public.memberships where user_id=actor for share;
  if actor_role is null or (p_kind in ('student_report','answer') and actor_role<>'student')
    or (p_kind in ('gm_report','question','reassess','confirm','correct') and actor_role<>'gm') then
    raise exception 'Review access denied' using errcode='42501';
  end if;
  if p_kind is null or p_kind not in ('student_report','gm_report','question','answer','reassess','confirm','correct')
    or p_key is null or coalesce(length(btrim(p_body)),0) not between 1 and 3000 or length(p_notes)>1000 then
    raise exception 'Invalid review action' using errcode='22023';
  end if;
  -- Match the worker lock order.
  select * into job from public.ai_assessment_jobs where request_id=p_request for update;
  select * into req from public.maintenance_requests where id=p_request for update;
  if not found or (actor_role='student' and req.student_id<>actor) then
    raise exception 'Review access denied' using errcode='42501';
  end if;
  select id into target from public.review_events where actor_id=actor and action_key=p_key and request_id=p_request and kind=p_kind;
  if found then return target; end if;
  if req.status not in ('Submitted','Awaiting Human Review','Awaiting Student Information','Reopened') then
    raise exception 'Request is outside the review workflow' using errcode='55000';
  end if;
  if job.state in ('queued','running') then raise exception 'Assessment is pending' using errcode='55000'; end if;
  select * into latest from public.request_assessments where request_id=p_request and not provisional order by assessed_at desc,id desc limit 1;
  select * into ai from public.request_assessments where request_id=p_request and source='ai' order by assessed_at desc,id desc limit 1;
  select e.id into question from public.review_events e where e.request_id=p_request and e.kind='question'
    and not exists(select 1 from public.review_events a where a.related_event=e.id and a.kind='answer')
    order by e.created_at desc limit 1;
  if p_photo is not null and (p_kind not in ('answer','student_report')
    or p_photo !~ ('^'||actor::text||'/review/'||p_key::text||'\.jpg$')
    or not exists(select 1 from storage.objects where bucket_id='request-photos' and name=p_photo)) then
    raise exception 'Invalid review photo' using errcode='22023';
  end if;

  if p_kind in ('student_report','gm_report') and exists (
    select 1 from public.review_events e where e.request_id=p_request and e.kind=p_kind
      and not exists(select 1 from public.review_events d where d.request_id=p_request
        and d.kind in ('confirm','correct') and d.created_at>e.created_at)
  ) then raise exception 'A report is already awaiting review' using errcode='55000'; end if;

  if p_kind='question' and (question is not null or coalesce(btrim(p_notes),'')='') then
    raise exception 'Provide a reason and wait for any pending answer' using errcode='55000';
  elsif p_kind='answer' and (question is null or req.status<>'Awaiting Student Information') then
    raise exception 'No clarification is awaiting an answer' using errcode='55000';
  elsif p_kind='reassess' and (req.status<>'Awaiting Human Review' or not exists (
    select 1 from public.review_events where request_id=p_request and kind='answer')) then
    raise exception 'Answered clarification is required' using errcode='55000';
  elsif p_kind in ('confirm','correct') then
    if req.status not in ('Awaiting Human Review','Submitted','Reopened') then
      raise exception 'Review is unavailable in this status' using errcode='55000';
    end if;
    if p_kind='confirm' and (ai.id is null or p_priority is distinct from ai.priority or p_flag is distinct from ai.emergency_flag) then
      raise exception 'Confirmation must match the latest AI result' using errcode='55000';
    end if;
    if p_priority is null or p_flag is null or (p_priority='Emergency' and not p_flag)
      or ((req.possible_danger or coalesce(latest.priority='Emergency',false) or coalesce(ai.priority='Emergency',false))
        and p_priority<>'Emergency' and not coalesce(p_safety,false)) then
      raise exception 'A valid decision and explicit safety review are required' using errcode='22023';
    end if;
  end if;

  insert into public.review_events(request_id,actor_id,action_key,kind,body,notes,photo_path,related_event,prior_priority,new_priority,safety_review,prior_error_code)
  values(p_request,actor,p_key,p_kind,btrim(p_body),nullif(btrim(p_notes),''),p_photo,
    case when p_kind='answer' then question end,coalesce(latest.priority,ai.priority),p_priority,coalesce(p_safety,false),job.error_code)
  returning id into target;

  if p_kind='question' then
    update public.maintenance_requests set status='Awaiting Student Information' where id=p_request;
    message := 'General Maintenance requested more information.';
  elsif p_kind='answer' or p_kind in ('gm_report','student_report') then
    update public.maintenance_requests set status=case when p_kind<>'answer' and question is not null
      then 'Awaiting Student Information' else 'Awaiting Human Review' end where id=p_request;
    if p_kind='gm_report' then message := 'General Maintenance flagged your request for review.'; end if;
    if p_kind='answer' then message := 'Your clarification was saved for General Maintenance review.'; end if;
  elsif p_kind='reassess' then
    insert into public.ai_assessment_jobs(request_id,review_event_id) values(p_request,target)
    on conflict(request_id) do update set state='queued',queued_at=now(),attempts=0,lease_token=null,lease_until=null,
      independent_danger=false,error_code=null,finished_at=null,review_event_id=target;
    update public.maintenance_requests set assessment_state='pending' where id=p_request;
    message := 'General Maintenance queued a reassessment.';
  else
    insert into public.request_assessments(request_id,priority,emergency_flag,explanation,source,reviewer_id)
      values(p_request,p_priority,p_flag,btrim(p_body),'human',actor);
    update public.maintenance_requests set assessment_state='assessed',possible_danger=possible_danger or p_flag,
      status=case when p_priority='Needs Review' then 'Awaiting Human Review' when req.status='Reopened' then 'Reopened' else 'Submitted' end
      where id=p_request;
    message := 'General Maintenance reviewed your request. Priority: '||p_priority::text||'.';
  end if;

  if p_kind in ('answer','student_report') and coalesce(p_danger,false) then
    update public.maintenance_requests set possible_danger=true where id=p_request;
    perform public.open_emergency_alert(p_request,null,true);
  end if;
  insert into public.request_audit(request_id,actor_id,action) values(p_request,actor,'Review · '||p_kind);
  if message is not null then
    insert into public.student_review_notifications(request_id,event_id,message) values(p_request,target,message);
  end if;
  return target;
end;
$$;

-- Only the server supplies the verified actor and supplementary danger result.
revoke all on function public.submit_review_action(uuid,uuid,uuid,text,text,text,text,public.assessment_priority,boolean,boolean,boolean)
 from public,anon,authenticated,service_role;
grant execute on function public.submit_review_action(uuid,uuid,uuid,text,text,text,text,public.assessment_priority,boolean,boolean,boolean) to service_role;

create function public.mark_review_notifications_read(p_request uuid) returns void
language sql security definer set search_path='' as $$
  update public.student_review_notifications n set read_at=now()
  where n.request_id=p_request and n.read_at is null and exists(
    select 1 from public.maintenance_requests r join public.memberships m on m.user_id=r.student_id
    where r.id=p_request and r.student_id=(select auth.uid()) and m.role='student');
$$;
revoke all on function public.mark_review_notifications_read(uuid) from public,anon;
grant execute on function public.mark_review_notifications_read(uuid) to authenticated;

-- Retire the superseded review RPC so it cannot bypass the safety-review requirement.
revoke execute on function public.review_maintenance_assessment(uuid,public.assessment_priority,boolean,text) from authenticated;

create or replace function public.claim_maintenance_assessment()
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
  return query select r.id, token,
    case when j.review_event_id is null then r.description else concat(r.description, E'\nAdditional student evidence:\n',
      (select left(string_agg(e.body,E'\n' order by e.created_at desc),9000)
       from public.review_events e where e.request_id=r.id and e.kind in ('answer','student_report'))) end,
    coalesce((select e.photo_path from public.review_events e where j.review_event_id is not null
      and e.request_id=r.id and e.photo_path is not null order by e.created_at desc,e.id desc limit 1),r.photo_path) from public.maintenance_requests r join public.ai_assessment_jobs j on j.request_id=r.id where r.id = target;
end;
$$;

create or replace function public.finish_maintenance_assessment(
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
    if p_automatic and not exists (select 1 from public.ai_assessment_jobs j where j.request_id=p_request and j.review_event_id is not null) then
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
    event := 'Assessment unavailable · Human review required (' || left(regexp_replace(p_error,'[^a-zA-Z0-9_]','','g'),80) || ')';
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


create view public.gm_review_queue with (security_invoker=true) as
select g.id,g.student_email,g.building_name,g.building_slot,g.room,left(g.description,140) as description,
  g.status,g.submitted_at,g.possible_danger,g.assessment_state,
  ai.priority as ai_priority, coalesce(e.created_at,j.finished_at,g.submitted_at) as review_since,
  case when g.status='Awaiting Student Information' then 'question'
    when e.kind in ('student_report','gm_report','answer','reassess') then e.kind
    when g.assessment_state='failed' then 'failure'
    when ai.priority='Needs Review' or g.priority='Needs Review' then 'uncertain'
    else 'evaluation' end as reason
from public.gm_requests g
left join public.ai_assessment_jobs j on j.request_id=g.id
left join lateral (select s.priority from public.request_assessments s where s.request_id=g.id and s.source='ai'
  order by s.assessed_at desc,s.id desc limit 1) ai on true
left join lateral (select r.kind,r.created_at from public.review_events r where r.request_id=g.id
  order by r.created_at desc,r.id desc limit 1) e on true
where g.in_review or g.status='Awaiting Student Information';
revoke all on public.gm_review_queue from public,anon,authenticated;
grant select on public.gm_review_queue to authenticated;

create function public.gm_review_counts(p_cutoff timestamptz)
returns table (awaiting bigint, failures bigint, uncertain bigint, student_reports bigint,
 gm_reports bigint, clarification bigint, returned bigint, overdue bigint)
language sql stable security invoker set search_path='' as $$
select count(*) filter(where status='Awaiting Human Review'),count(*) filter(where assessment_state='failed'),
 count(*) filter(where ai_priority='Needs Review' or reason='uncertain'),
 count(*) filter(where reason='student_report'),count(*) filter(where reason='gm_report'),
 count(*) filter(where status='Awaiting Student Information'),count(*) filter(where reason='answer'),
 count(*) filter(where status='Awaiting Human Review' and review_since<p_cutoff)
from public.gm_review_queue;
$$;
revoke all on function public.gm_review_counts(timestamptz) from public,anon;
grant execute on function public.gm_review_counts(timestamptz) to authenticated;
commit;
