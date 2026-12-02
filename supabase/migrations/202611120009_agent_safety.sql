begin;
create table public.agent_limits (
  singleton boolean primary key default true check(singleton),
  emergency_levels integer not null default 5 check(emergency_levels between 1 and 10),
  ai_attempts integer not null default 3 check(ai_attempts between 1 and 10),
  ai_deadline_seconds integer not null default 600 check(ai_deadline_seconds between 90 and 3600),
  clarification_limit integer not null default 3 check(clarification_limit between 1 and 10),
  reassessment_limit integer not null default 3 check(reassessment_limit between 1 and 10)
);
insert into public.agent_limits default values;
alter table public.agent_limits enable row level security;
revoke all on public.agent_limits from public,anon,authenticated,service_role;

alter function public.claim_maintenance_assessment() rename to claim_maintenance_assessment_base;
revoke execute on function public.claim_maintenance_assessment_base() from service_role;
create function public.claim_maintenance_assessment()
returns table(request_id uuid,lease_token uuid,description text,photo_path text)
language plpgsql security definer set search_path='' as $$
declare
  settings public.agent_limits;
  expired record;
begin
  select * into settings from public.agent_limits where singleton;
  for expired in select j.request_id from public.ai_assessment_jobs j
    where (j.state='queued' or (j.state='running' and j.lease_until<=clock_timestamp()))
      and (j.attempts>=settings.ai_attempts or j.queued_at+make_interval(secs=>settings.ai_deadline_seconds)<=clock_timestamp())
    order by j.request_id limit 25 for update skip locked
  loop
    update public.ai_assessment_jobs set state='failed',error_code='execution_limit_reached',
      finished_at=clock_timestamp(),lease_token=null,lease_until=null where ai_assessment_jobs.request_id=expired.request_id;
    update public.maintenance_requests set assessment_state='failed',
      status=case when status in ('Submitted','Reopened') then 'Awaiting Human Review' else status end
      where id=expired.request_id;
    insert into public.request_audit(request_id,action)
      values(expired.request_id,'Assessment execution limit reached · Human review required');
  end loop;
  return query select c.* from public.claim_maintenance_assessment_base() c;
end;
$$;

-- Preserve the existing state machine behind a bounded wrapper.
alter function public.submit_review_action(uuid,uuid,uuid,text,text,text,text,public.assessment_priority,boolean,boolean,boolean)
  rename to submit_review_action_base;
revoke execute on function public.submit_review_action_base(uuid,uuid,uuid,text,text,text,text,public.assessment_priority,boolean,boolean,boolean)
  from service_role;
create function public.submit_review_action(p_actor uuid,p_request uuid,p_key uuid,p_kind text,p_body text,
  p_notes text,p_photo text,p_priority public.assessment_priority,p_flag boolean,p_safety boolean,p_danger boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare target uuid; settings public.agent_limits; actor_role text; req_owner uuid;
begin
  select role into actor_role from public.memberships where user_id=p_actor for share;
  select student_id into req_owner from public.maintenance_requests where id=p_request;
  if actor_role is null or (actor_role<>'gm' and not (actor_role='student' and req_owner=p_actor and p_kind in ('student_report','answer'))) then
    raise exception 'Review access denied' using errcode='42501';
  end if;
  perform 1 from public.ai_assessment_jobs where request_id=p_request for update;
  perform 1 from public.maintenance_requests where id=p_request for update;
  select id into target from public.review_events where actor_id=p_actor and action_key=p_key and request_id=p_request and kind=p_kind;
  if found then return target; end if;
  select * into settings from public.agent_limits where singleton;
  if (p_kind='question' and (select count(*) from public.review_events where request_id=p_request and kind='question')>=settings.clarification_limit)
    or (p_kind='reassess' and (select count(*) from public.review_events where request_id=p_request and kind='reassess')>=settings.reassessment_limit) then
    raise exception 'Review cycle limit reached. Continue with a documented GM assessment.' using errcode='55000';
  end if;
  return public.submit_review_action_base(p_actor,p_request,p_key,p_kind,p_body,p_notes,p_photo,p_priority,p_flag,p_safety,p_danger);
end;
$$;

create table public.emergency_delivery_approvals (
  send_key uuid primary key,
  alert_id uuid not null references public.emergency_alerts(id),
  payload_hash text not null check(payload_hash ~ '^[a-f0-9]{64}$'),
  payload jsonb not null,
  requested_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.memberships(user_id),
  approval_reason text,
  check((approved_at is null and approved_by is null and approval_reason is null)
    or (approved_at is not null and approved_by is not null and length(btrim(approval_reason)) between 1 and 1000))
);
alter table public.emergency_delivery_approvals enable row level security;
revoke all on public.emergency_delivery_approvals from public,anon,authenticated,service_role;
grant select on public.emergency_delivery_approvals to authenticated;
create policy gm_delivery_approvals on public.emergency_delivery_approvals for select to authenticated using(public.is_emergency_gm());

create function public.check_emergency_delivery_approval(p_alert uuid,p_lease uuid,p_hash text,p_payload jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare job public.emergency_jobs;
begin
  perform 1 from public.emergency_alerts where id=p_alert and acknowledged_at is null and resolved_at is null for update;
  if not found then return false; end if;
  select * into job from public.emergency_jobs where alert_id=p_alert and lease=p_lease and lease_until>clock_timestamp() for update;
  if not found then return false; end if;
  insert into public.emergency_delivery_approvals(send_key,alert_id,payload_hash,payload) values(job.send_key,p_alert,p_hash,p_payload)
    on conflict do nothing;
  return exists(select 1 from public.emergency_delivery_approvals where send_key=job.send_key
    and payload_hash=p_hash and approved_at is not null);
end;
$$;

create function public.approve_emergency_delivery(p_key uuid,p_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare draft public.emergency_delivery_approvals; actor uuid:=auth.uid();
begin
  perform 1 from public.memberships where user_id=actor and role='gm' for share;
  if not found then raise exception 'GM access required' using errcode='42501'; end if;
  if coalesce(length(btrim(p_reason)),0) not between 1 and 1000 then
    raise exception 'Provide the delivery authorization reason' using errcode='22023'; end if;
  select * into draft from public.emergency_delivery_approvals where send_key=p_key;
  if not found then return false; end if;
  -- Same lock order as notification dispatch and acknowledgment.
  perform 1 from public.emergency_alerts where id=draft.alert_id and acknowledged_at is null and resolved_at is null for update;
  if not found then return false; end if;
  perform 1 from public.emergency_jobs where alert_id=draft.alert_id and send_key=p_key
    and (lease_until is null or lease_until<=clock_timestamp()) for update;
  if not found then return false; end if;
  update public.emergency_delivery_approvals set approved_at=clock_timestamp(),approved_by=actor,approval_reason=btrim(p_reason)
    where send_key=p_key and approved_at is null;
  if found then
    -- Retain the exact idempotency key and recipient snapshot. Permit one resumed send.
    update public.emergency_jobs set exhausted=false,waiting=false,next_at=clock_timestamp(),
      deadline=clock_timestamp()+make_interval(secs=>(select r.acknowledgment_seconds from public.emergency_rules r
        join public.emergency_alerts a on a.escalation_level=r.level where a.id=draft.alert_id)),
      first_attempt_at=clock_timestamp(),attempt_count=0 where alert_id=draft.alert_id;
    insert into public.emergency_audit(alert_id,event,actor_id,metadata)
      values(draft.alert_id,'GM authorized external notification',actor,jsonb_build_object('send_key',p_key));
  end if;
  return true;
end;
$$;
revoke all on function public.claim_maintenance_assessment(),
 public.submit_review_action(uuid,uuid,uuid,text,text,text,text,public.assessment_priority,boolean,boolean,boolean),
 public.check_emergency_delivery_approval(uuid,uuid,text,jsonb),public.approve_emergency_delivery(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_maintenance_assessment(),
 public.submit_review_action(uuid,uuid,uuid,text,text,text,text,public.assessment_priority,boolean,boolean,boolean),
 public.check_emergency_delivery_approval(uuid,uuid,text,jsonb) to service_role;
grant execute on function public.approve_emergency_delivery(uuid,text) to authenticated;
create or replace function public.finish_emergency_notification(p_alert uuid,p_attempt uuid,p_lease uuid,
  p_status text,p_provider_id text,p_failure text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare a public.emergency_alerts; j public.emergency_jobs; retry_at timestamptz; wait_for_escalation boolean;
begin
  if p_status not in ('accepted','sandbox','failed','configuration_failed','cancelled') or p_status is null
    or (p_status='accepted' and nullif(btrim(p_provider_id),'') is null) then
    raise exception 'Invalid notification outcome' using errcode='22023';
  end if;
  select * into a from public.emergency_alerts where id=p_alert for update;
  select * into j from public.emergency_jobs where alert_id=p_alert for update;
  if j.lease is distinct from p_lease or j.lease_until is null or j.lease_until <= clock_timestamp() then return false; end if;
  update public.emergency_notification_attempts set status=case when p_status='configuration_failed' then 'failed' else p_status end,
    provider_message_id=left(p_provider_id,200),failure_reason=left(p_failure,120)
    where id=p_attempt and alert_id=p_alert and status='started';
  if not found then return false; end if;
  if p_failure='human_approval_required' then
    update public.emergency_jobs set lease=null,lease_until=null,exhausted=true where alert_id=p_alert;
    update public.emergency_alerts set notification_state='configuration_failed' where id=p_alert;
    insert into public.emergency_audit(alert_id,event) values(p_alert,'External notification awaiting human approval');
    return true;
  end if;
  wait_for_escalation := p_status <> 'failed' or j.attempt_count>j.max_retries;
  retry_at := clock_timestamp()+make_interval(secs=>least(j.retry_seconds::double precision*power(2,least(j.attempt_count-1,10)),82800));
  if p_status <> 'cancelled' then
    update public.emergency_alerts set notification_state=p_status where id=p_alert;
  elsif a.acknowledged_at is null and a.resolved_at is null then
    update public.emergency_alerts set notification_state='configuration_failed' where id=p_alert;
  end if;
  update public.emergency_jobs set lease=null,lease_until=null,waiting=wait_for_escalation,
    next_at=case when wait_for_escalation then j.deadline else least(j.deadline,retry_at) end,
    destination=case when wait_for_escalation or a.acknowledged_at is not null or a.resolved_at is not null then null else destination end
    where alert_id=p_alert;
  insert into public.emergency_audit(alert_id,event,metadata) values
    (p_alert,'Notification result',jsonb_strip_nulls(jsonb_build_object('status',p_status,'code',left(p_failure,120),'level',a.escalation_level)));
  return true;
end;
$$;

create or replace function public.claim_maintenance_assessment_base()
returns table (request_id uuid, lease_token uuid, description text, photo_path text)
language plpgsql security definer set search_path = ''
as $$
declare
  target uuid;
  token uuid := gen_random_uuid();
begin
  select j.request_id into target from public.ai_assessment_jobs j
    where (j.state = 'queued' or (j.state = 'running' and j.lease_until <= clock_timestamp()))
      and j.attempts < (select ai_attempts from public.agent_limits where singleton)
      and j.queued_at + make_interval(secs=>(select ai_deadline_seconds from public.agent_limits where singleton)) > clock_timestamp()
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

-- Bound escalation stages even if additional rules are configured.
alter function public.claim_emergency_notification() rename to claim_emergency_notification_base;
revoke execute on function public.claim_emergency_notification_base() from service_role;
create function public.claim_emergency_notification()
returns table (alert_id uuid,attempt_id uuid,lease uuid,send_key uuid,channel text,destination text,
  request_id uuid,building_name text,room text,description text,submitted_at timestamptz,
  trigger_reason text,escalation_level integer)
language plpgsql security definer set search_path='' as $$
declare claimed record;
begin
  select * into claimed from public.claim_emergency_notification_base();
  if not found then return; end if;
  if (select count(*)+1 from public.emergency_audit a
      where a.alert_id=claimed.alert_id and a.event='Escalation started')
      > (select emergency_levels from public.agent_limits where singleton) then
    update public.emergency_jobs set exhausted=true,lease=null,lease_until=null,destination=null
      where emergency_jobs.alert_id=claimed.alert_id;
    update public.emergency_notification_attempts set status='failed',failure_reason='escalation_limit_reached'
      where id=claimed.attempt_id;
    update public.emergency_alerts set notification_state='configuration_failed' where id=claimed.alert_id;
    insert into public.emergency_audit(alert_id,event) values(claimed.alert_id,'Escalation stage limit reached · Manual handling required');
    return;
  end if;
  return query select claimed.alert_id,claimed.attempt_id,claimed.lease,claimed.send_key,claimed.channel,
    claimed.destination,claimed.request_id,claimed.building_name,claimed.room,claimed.description,
    claimed.submitted_at,claimed.trigger_reason,claimed.escalation_level;
end;
$$;
revoke all on function public.claim_emergency_notification() from public,anon,authenticated;
grant execute on function public.claim_emergency_notification() to service_role;

create or replace function public.pilot_operational_metrics(p_from timestamptz,p_to timestamptz,p_overdue_minutes integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not exists(select 1 from public.memberships where user_id=auth.uid() and role='gm') then
    raise exception 'GM access required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or p_from>=p_to or p_overdue_minutes<1 then
    raise exception 'Invalid reporting window' using errcode='22023';
  end if;
  with requests as (
    select r.*,decision.priority,case when decision.source='ai' then 'Automatic'
      when decision.source='human' then 'Human reviewed' else 'Unclassified' end as path
    from public.maintenance_requests r left join lateral(
      select a.priority,a.source from public.request_assessments a
      where a.request_id=r.id and not a.provisional and a.assessed_at<=coalesce(r.acknowledged_at,p_to)
      order by a.assessed_at desc,a.id desc limit 1
    ) decision on true where r.submitted_at>=p_from and r.submitted_at<p_to
  ), ack as (
    select priority,path,count(*) as requests,count(acknowledged_at) as acknowledged,
    round((percentile_cont(.5) within group(order by extract(epoch from acknowledged_at-submitted_at)))::numeric,1) as median_seconds
    from requests where priority in ('Emergency','High') group by priority,path
  ), baseline as (
    select priority,count(*) as samples,
      round((percentile_cont(.5) within group(order by extract(epoch from acknowledged_at-submitted_at)))::numeric,1) as median_seconds
    from public.pilot_ack_baseline group by priority
  ), visits as (
    select count(*) as proposals,count(confirmed_at) as confirmed
    from public.maintenance_visits where created_at>=p_from and created_at<p_to
  ), feedback as (
    select count(*) as responses,round(avg(rating),2) as average,
      jsonb_build_array(count(*) filter(where rating=1),count(*) filter(where rating=2),count(*) filter(where rating=3),
        count(*) filter(where rating=4),count(*) filter(where rating=5)) as distribution
    from public.maintenance_work_events where kind='feedback' and created_at>=p_from and created_at<p_to
  ), emergency as (
    select count(*) as alerts,count(*) filter(where escalation_level>0) as escalated,
      count(*) filter(where acknowledged_at is null and resolved_at is null) as unacknowledged,
      count(acknowledged_at) as acknowledged,
      round((percentile_cont(.5) within group(order by extract(epoch from acknowledged_at-created_at)))::numeric,1) as median_ack_seconds
    from public.emergency_alerts where created_at>=p_from and created_at<p_to
  )
  select jsonb_build_object('acknowledgment',coalesce((select jsonb_agg(to_jsonb(a)||jsonb_build_object(
      'baseline_samples',b.samples,'baseline_median_seconds',b.median_seconds,
      'improvement_percent',round(100*(b.median_seconds-a.median_seconds)/nullif(b.median_seconds,0),2))) from ack a left join baseline b using(priority)),'[]'),
    'visits',(select to_jsonb(v) from visits v),'feedback',(select to_jsonb(f) from feedback f),
    'emergency',(select to_jsonb(e) from emergency e),
    'provider_failures',(select count(*) from public.emergency_notification_attempts
      where status in ('failed','unknown') and attempted_at>=p_from and attempted_at<p_to),
    'review',jsonb_build_object(
      'cohort_requests',(select count(*) from public.maintenance_requests where submitted_at>=p_from and submitted_at<p_to),
      'referred_requests',(select count(distinct r.id) from public.maintenance_requests r
        where r.submitted_at>=p_from and r.submitted_at<p_to and (exists(
          select 1 from public.request_audit a where a.request_id=r.id and a.action ilike '%human review%')
          or exists(select 1 from public.review_events e where e.request_id=r.id and e.kind in ('student_report','gm_report')))),
      'pending_review_cases',(select count(*) from public.gm_review_queue where status='Awaiting Human Review'),
      'median_pending_review_seconds',(select round((percentile_cont(.5) within group(order by extract(epoch from now()-review_since)))::numeric,1)
        from public.gm_review_queue where status='Awaiting Human Review')
    ),
    'health',jsonb_build_object(
      'ai_failed',(select count(*) from public.ai_assessment_jobs where state='failed'),
      'ai_provider_http_failures',(select count(*) from public.ai_assessment_jobs where error_code like 'provider_http%'),
      'ai_backlog',(select count(*) from public.ai_assessment_jobs where state in ('queued','running')),
      'ai_expired_leases',(select count(*) from public.ai_assessment_jobs where state='running' and lease_until<now()),
      'emergency_backlog',(select count(*) from public.emergency_jobs j join public.emergency_alerts a on a.id=j.alert_id
        where not j.exhausted and a.resolved_at is null and a.acknowledged_at is null and j.next_at<=now()),
      'emergency_unacknowledged',(select count(*) from public.emergency_alerts where acknowledged_at is null and resolved_at is null),
      'emergency_configuration_failures',(select count(*) from public.emergency_alerts where notification_state='configuration_failed' and resolved_at is null),
      'pending_review',(select count(*) from public.maintenance_requests where status='Awaiting Human Review'),
      'overdue',case when p_overdue_minutes is not null then
        (select count(*) from public.maintenance_requests where status<>'Resolved' and submitted_at<now()-make_interval(mins=>p_overdue_minutes)) end
    )) into result;
  return result;
end;
$$;
commit;
