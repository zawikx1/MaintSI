begin;
create table public.maintenance_work_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.maintenance_requests(id),
  actor_id uuid not null references public.memberships(user_id),
  action_key uuid not null,
  kind text not null check(kind in ('start','progress','internal','resolve','confirm','reopen','feedback')),
  cycle_id uuid references public.maintenance_work_events(id),
  resolution_id uuid references public.maintenance_work_events(id),
  title text check(length(title)<=120),
  body text check(length(body)<=3000),
  evidence text check(length(evidence)<=2000),
  photo_path text unique,
  rating smallint check(rating between 1 and 5),
  actor_role text not null check(actor_role in ('gm','student')),
  created_at timestamptz not null default now(),
  unique(actor_id,action_key),
  check((kind='start')=(cycle_id is null)),
  check((kind in ('confirm','reopen','feedback'))=(resolution_id is not null)),
  check((kind='feedback')=(rating is not null))
);
create unique index work_one_resolution on public.maintenance_work_events(cycle_id) where kind='resolve';
create unique index work_one_response on public.maintenance_work_events(resolution_id,kind)
where kind in ('confirm','reopen','feedback');
create index work_request_history on public.maintenance_work_events(request_id,created_at desc,id);
create table public.maintenance_work_settings (
  singleton boolean primary key default true check(singleton),
  require_completion_evidence boolean not null default true,
  reopen_days integer check(reopen_days between 1 and 3650),
  require_reopen_photo boolean not null default false,
  notify_feedback boolean not null default false
);
insert into public.maintenance_work_settings default values;
alter table public.maintenance_work_settings enable row level security;
alter table public.maintenance_work_events enable row level security;
revoke all on public.maintenance_work_settings,public.maintenance_work_events from public,anon,authenticated;
grant select on public.maintenance_work_events to authenticated;
create policy work_event_read on public.maintenance_work_events for select to authenticated using (
  exists(select 1 from public.maintenance_requests r where r.id=request_id
    and (kind<>'internal' or public.is_emergency_gm()))
);
create policy work_photo_read on storage.objects for select to authenticated using(
  bucket_id='request-photos' and exists(select 1 from public.maintenance_work_events e where e.photo_path=storage.objects.name)
);

-- Extend the existing in-app inbox. Each notice has exactly one workflow reference.
alter table public.visit_notifications alter column visit_id drop not null,
  add column work_event_id uuid references public.maintenance_work_events(id),
  add constraint notification_workflow_reference check(num_nonnulls(visit_id,work_event_id)=1),
  add constraint unique_work_notice unique(recipient_id,work_event_id);

create or replace function public.mark_visit_notices_read(p_request uuid) returns void
language sql security definer set search_path='' as $$
  update public.visit_notifications set read_at=now()
  where request_id=p_request and recipient_id=(select auth.uid()) and read_at is null and visit_id is not null;
$$;
create function public.mark_work_notices_read(p_request uuid) returns void
language sql security definer set search_path='' as $$
  update public.visit_notifications set read_at=now()
  where request_id=p_request and recipient_id=(select auth.uid()) and read_at is null and work_event_id is not null;
$$;
revoke all on function public.mark_work_notices_read(uuid) from public,anon,authenticated;
grant execute on function public.mark_work_notices_read(uuid) to authenticated;

create function public.act_on_maintenance_work(
  p_actor uuid,p_request uuid,p_key uuid,p_kind text,p_resolution uuid,
  p_title text,p_body text,p_evidence text,p_photo text,p_rating integer,p_danger boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  req public.maintenance_requests;
  current_cycle public.maintenance_work_events;
  resolution public.maintenance_work_events;
  settings public.maintenance_work_settings;
  actor_role text;
  target uuid;
  text_body text:=nullif(btrim(p_body),'');
  proof text:=nullif(btrim(p_evidence),'');
  label text;
  danger boolean;
  stamp timestamptz;
begin
  if p_kind is null or p_kind not in ('start','progress','internal','resolve','confirm','reopen','feedback')
    or p_key is null or length(p_title)>120 or length(text_body)>3000 or length(proof)>2000
    or (p_kind in ('progress','internal','resolve','reopen') and text_body is null)
    or (p_kind='feedback' and coalesce(p_rating,0) not between 1 and 5)
    or (p_kind<>'feedback' and p_rating is not null) then
    raise exception 'Check the maintenance form' using errcode='22023';
  end if;
  select role into actor_role from public.memberships where user_id=p_actor for share;
  if actor_role is distinct from (case when p_kind in ('confirm','reopen','feedback') then 'student' else 'gm' end) then
    raise exception 'Maintenance access denied' using errcode='42501';
  end if;
  select * into req from public.maintenance_requests where id=p_request for update;
  if not found or (actor_role='student' and req.student_id<>p_actor) then
    raise exception 'Maintenance access denied' using errcode='42501';
  end if;
  stamp:=clock_timestamp();
  select id into target from public.maintenance_work_events
    where actor_id=p_actor and action_key=p_key and request_id=p_request and kind=p_kind;
  if found then return target; end if;
  select * into settings from public.maintenance_work_settings where singleton;
  if p_photo is not null and (p_kind not in ('progress','internal','resolve','reopen')
    or p_photo<>p_actor::text||'/work/'||p_key::text||'.jpg'
    or not exists(select 1 from storage.objects where bucket_id='request-photos' and name=p_photo)) then
    raise exception 'Invalid maintenance photo' using errcode='22023';
  end if;

  select * into current_cycle from public.maintenance_work_events where request_id=p_request and kind='start'
    order by created_at desc,id desc limit 1;
  select * into resolution from public.maintenance_work_events where cycle_id=current_cycle.id and kind='resolve';

  if p_kind='start' then
    danger:=req.possible_danger or exists(select 1 from public.emergency_alerts a where a.request_id=p_request and a.resolved_at is null)
      or coalesce((select a.priority='Emergency' or a.emergency_flag from public.request_assessments a
        where a.request_id=p_request and not a.provisional order by a.assessed_at desc,a.id desc limit 1),false);
    if danger then
      if req.status not in ('Submitted','Reopened','Scheduled','Awaiting Human Review','Awaiting Student Information')
        or text_body is null or not exists(select 1 from public.emergency_alerts a where a.request_id=p_request
           and a.resolved_at is null and a.acknowledged_at is not null) then
        raise exception 'Emergency work requires an acknowledged open alert and a documented reason' using errcode='55000';
      end if;
    elsif req.status<>'Scheduled' or not exists(select 1 from public.maintenance_visits v
      where v.request_id=p_request and v.state='Confirmed'
        and (resolution.id is null or v.confirmed_at>resolution.created_at)) then
      raise exception 'Routine work requires a confirmed visit for this repair' using errcode='55000';
    end if;
    update public.maintenance_requests set status='In Progress' where id=p_request;
    label:=case when danger then 'Emergency maintenance started' else 'Maintenance started' end;
  elsif p_kind in ('progress','internal','resolve') then
    if req.status<>'In Progress' or current_cycle.id is null then
      raise exception 'Start maintenance before recording work' using errcode='55000';
    end if;
    if p_kind='resolve' then
      if coalesce(settings.require_completion_evidence,true) and proof is null and p_photo is null then
        raise exception 'Provide completion evidence or a final photo' using errcode='22023';
      end if;
      update public.maintenance_requests set status='Resolved' where id=p_request;
      label:='Maintenance marked resolved';
    else
      label:='Maintenance progress updated';
    end if;
  else
    if resolution.id is null or resolution.id is distinct from p_resolution then
      raise exception 'This repair cycle changed. Reload the request.' using errcode='55000';
    end if;
    select id into target from public.maintenance_work_events where resolution_id=p_resolution and kind=p_kind;
    if found then
      if p_kind='feedback' then raise exception 'Feedback already exists for this repair' using errcode='55000'; end if;
      return target;
    end if;
    if req.status<>'Resolved' then raise exception 'The request is not resolved' using errcode='55000'; end if;
    if p_kind='reopen' then
      if settings.reopen_days is not null and stamp>resolution.created_at+make_interval(days=>settings.reopen_days) then
        raise exception 'The reopening window has ended' using errcode='55000';
      end if;
      if settings.require_reopen_photo and p_photo is null then
        raise exception 'A supporting photo is required to reopen' using errcode='22023';
      end if;
      update public.maintenance_requests set status='Reopened',possible_danger=possible_danger or coalesce(p_danger,false) where id=p_request;
      if p_danger then perform public.open_emergency_alert(p_request,null,true); end if;
      label:='Student reopened the request';
    elsif p_kind='confirm' then label:='Student confirmed resolution';
    else label:='Student submitted satisfaction feedback';
    end if;
  end if;

  insert into public.maintenance_work_events(request_id,actor_id,action_key,kind,cycle_id,resolution_id,title,
    body,evidence,photo_path,rating,actor_role,created_at)
  values(p_request,p_actor,p_key,p_kind,case when p_kind<>'start' then current_cycle.id end,
    case when actor_role='student' then p_resolution end,nullif(btrim(p_title),''),text_body,proof,p_photo,p_rating,actor_role,stamp)
  returning id into target;
  if p_kind<>'internal' then
    insert into public.request_audit(request_id,actor_id,action,occurred_at) values(p_request,p_actor,label,stamp);
    insert into public.visit_notifications(recipient_id,request_id,work_event_id,kind,message,created_at)
      select recipient,p_request,target,'work_'||p_kind,label,stamp
      from (select req.student_id as recipient where actor_role='gm'
        union all select m.user_id from public.memberships m where actor_role='student'
          and m.role='gm' and (p_kind<>'feedback' or settings.notify_feedback)) recipients;
  end if;
  return target;
end;
$$;
revoke all on function public.act_on_maintenance_work(uuid,uuid,uuid,text,uuid,text,text,text,text,integer,boolean)
from public,anon,authenticated,service_role;
grant execute on function public.act_on_maintenance_work(uuid,uuid,uuid,text,uuid,text,text,text,text,integer,boolean) to service_role;

create view public.gm_resolution_history with(security_invoker=true) as
select r.id as request_id,r.building_slot,r.building_name,r.room,r.priority,r.status,
  e.id as resolution_id,e.created_at as resolved_at,
  (e.created_at at time zone 'Africa/Casablanca')::date as campus_date,
  confirmation.created_at as confirmed_at,reopening.created_at as reopened_at,feedback.rating
from public.gm_requests r
join public.maintenance_work_events e on e.request_id=r.id and e.kind='resolve'
left join public.maintenance_work_events confirmation on confirmation.resolution_id=e.id and confirmation.kind='confirm'
left join public.maintenance_work_events reopening on reopening.resolution_id=e.id and reopening.kind='reopen'
left join public.maintenance_work_events feedback on feedback.resolution_id=e.id and feedback.kind='feedback';
revoke all on public.gm_resolution_history from public,anon,authenticated;
grant select on public.gm_resolution_history to authenticated;
create function public.gm_work_metrics()
returns table(in_progress bigint,resolved bigint,reopened bigint,awaiting_confirmation bigint,average_rating numeric,responses bigint)
language sql stable security invoker set search_path='' as $$
  select
    (select count(*) from public.gm_requests where status='In Progress'),
    (select count(*) from public.gm_requests where status='Resolved'),
    (select count(*) from public.gm_requests where status='Reopened'),
    (select count(*) from public.gm_resolution_history h where h.status='Resolved' and h.confirmed_at is null and h.reopened_at is null),
    round(avg(h.rating),2),count(h.rating)
  from public.gm_resolution_history h;
$$;
revoke all on function public.gm_work_metrics() from public,anon;
grant execute on function public.gm_work_metrics() to authenticated;

-- Include reopening evidence in the existing staff-initiated reassessment workflow.
create or replace function public.submit_review_action(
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
  elsif p_kind='reassess' and (req.status not in ('Awaiting Human Review','Reopened') or not (exists (
    select 1 from public.review_events where request_id=p_request and kind='answer') or exists (
    select 1 from public.maintenance_work_events where request_id=p_request and kind='reopen'))) then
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
    update public.maintenance_requests set assessment_state='pending',status='Awaiting Human Review' where id=p_request;
    message := 'General Maintenance queued a reassessment.';
  else
    insert into public.request_assessments(request_id,priority,emergency_flag,explanation,source,reviewer_id)
      values(p_request,p_priority,p_flag,btrim(p_body),'human',actor);
    update public.maintenance_requests set assessment_state='assessed',possible_danger=possible_danger or p_flag,
      status=case when p_priority='Needs Review' then 'Awaiting Human Review' when req.status='Reopened' or exists (
        select 1 from public.maintenance_work_events w where w.request_id=p_request and w.kind='reopen'
          and not exists(select 1 from public.maintenance_work_events c where c.request_id=p_request and c.kind='start' and c.created_at>w.created_at)
      ) then 'Reopened' else 'Submitted' end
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
       from (
         select x.body,x.created_at from public.review_events x where x.request_id=r.id and x.kind in ('answer','student_report')
         union all
         select w.body,w.created_at from public.maintenance_work_events w where w.request_id=r.id and w.kind='reopen'
       ) e)) end,
    coalesce((select e.photo_path from (
      select x.photo_path,x.created_at,x.id from public.review_events x where x.request_id=r.id
      union all
      select w.photo_path,w.created_at,w.id from public.maintenance_work_events w where w.request_id=r.id and w.kind='reopen'
    ) e where j.review_event_id is not null and e.photo_path is not null order by e.created_at desc,e.id desc limit 1),r.photo_path) from public.maintenance_requests r join public.ai_assessment_jobs j on j.request_id=r.id where r.id = target;
end;
$$;

commit;
