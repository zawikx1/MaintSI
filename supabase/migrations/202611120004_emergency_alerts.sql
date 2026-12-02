begin;

create table public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  gm_user_id uuid not null references public.memberships(user_id),
  label text not null check (length(btrim(label)) between 1 and 100),
  channel text not null check (channel in ('email','sms','push')),
  destination text not null check (length(btrim(destination)) between 1 and 320),
  active boolean not null default false,
  on_duty boolean not null default false
);
create unique index emergency_single_on_duty on public.emergency_contacts (on_duty)
  where active and on_duty;

create table public.emergency_rules (
  level integer primary key check (level >= 0),
  acknowledgment_seconds integer not null check (acknowledgment_seconds > 0),
  retry_seconds integer not null check (retry_seconds > 0),
  max_retries integer not null check (max_retries between 0 and 20),
  contact_id uuid references public.emergency_contacts(id),
  enabled boolean not null default false,
  check ((level = 0 and contact_id is null) or (level > 0 and contact_id is not null))
);

create table public.emergency_alerts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.maintenance_requests(id),
  trigger_reason text not null check (trigger_reason in ('Emergency priority','Possible immediate danger')),
  triggering_priority public.assessment_priority,
  emergency_flag boolean not null,
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.memberships(user_id),
  resolved_at timestamptz,
  resolved_by uuid references public.memberships(user_id),
  resolution_reason text,
  escalation_level integer not null default 0 check (escalation_level >= 0),
  contact_id uuid references public.emergency_contacts(id),
  contact_label text,
  notification_state text not null default 'pending'
    check (notification_state in ('pending','attempted','accepted','sandbox','failed','configuration_failed','delivered')),
  check ((acknowledged_at is null) = (acknowledged_by is null)),
  check ((resolved_at is null and resolved_by is null and resolution_reason is null)
    or (resolved_at is not null and resolved_by is not null and resolution_reason is not null))
);
create unique index one_open_emergency_alert on public.emergency_alerts(request_id) where resolved_at is null;
create index emergency_alert_request_history on public.emergency_alerts(request_id, created_at desc);

create table public.emergency_jobs (
  alert_id uuid primary key references public.emergency_alerts(id),
  next_at timestamptz not null default now(),
  deadline timestamptz,
  send_key uuid not null default gen_random_uuid(),
  first_attempt_at timestamptz,
  attempt_count integer not null default 0,
  lease uuid,
  lease_until timestamptz,
  contact_id uuid references public.emergency_contacts(id),
  destination text,
  channel text,
  retry_seconds integer,
  max_retries integer,
  waiting boolean not null default false,
  exhausted boolean not null default false
);
create index emergency_jobs_due on public.emergency_jobs(next_at) where not exhausted;

create table public.emergency_notification_attempts (
  id uuid primary key default gen_random_uuid(),
  alert_id uuid not null references public.emergency_alerts(id),
  escalation_level integer not null,
  contact_id uuid not null references public.emergency_contacts(id),
  channel text not null check (channel in ('email','sms','push')),
  provider_message_id text,
  status text not null default 'started' check (status in ('started','accepted','sandbox','failed','unknown','delivered','cancelled')),
  failure_reason text,
  attempted_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index emergency_attempt_history on public.emergency_notification_attempts(alert_id, attempted_at desc);

create table public.emergency_audit (
  id bigint generated always as identity primary key,
  alert_id uuid not null references public.emergency_alerts(id),
  event text not null,
  actor_id uuid references public.memberships(user_id),
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'
);
create index emergency_audit_history on public.emergency_audit(alert_id, id desc);

create function public.is_emergency_gm() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.memberships where user_id = (select auth.uid()) and role = 'gm');
$$;

do $$
declare relation text;
begin
  foreach relation in array array['emergency_alerts','emergency_contacts','emergency_rules','emergency_jobs',
    'emergency_notification_attempts','emergency_audit'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', relation);
  end loop;
end;
$$;
grant select on public.emergency_alerts, public.emergency_notification_attempts, public.emergency_audit to authenticated;
create policy gm_alerts on public.emergency_alerts for select to authenticated using ((select public.is_emergency_gm()));
create policy gm_attempts on public.emergency_notification_attempts for select to authenticated using ((select public.is_emergency_gm()));
create policy gm_emergency_audit on public.emergency_audit for select to authenticated using ((select public.is_emergency_gm()));

create function public.open_emergency_alert(p_request uuid, p_priority public.assessment_priority, p_flag boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if p_priority = 'Emergency' or p_flag then
    insert into public.emergency_alerts(request_id, trigger_reason, triggering_priority, emergency_flag)
    values (p_request, case when p_priority = 'Emergency' then 'Emergency priority' else 'Possible immediate danger' end,
      p_priority, coalesce(p_flag,false))
    on conflict (request_id) where resolved_at is null do nothing returning id into target;
    if target is not null then
      insert into public.emergency_jobs(alert_id) values (target);
      insert into public.emergency_audit(alert_id,event) values (target,'Alert created');
    end if;
  end if;
end;
$$;

create function public.trigger_emergency_alert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'request_assessments' then
    perform public.open_emergency_alert(new.request_id, new.priority, new.emergency_flag);
  elsif new.possible_danger and not old.possible_danger then
    perform public.open_emergency_alert(new.id, null, true);
  end if;
  return new;
end;
$$;
create trigger assessment_emergency_alert after insert on public.request_assessments
  for each row execute function public.trigger_emergency_alert();
create trigger independent_emergency_alert after update of possible_danger on public.maintenance_requests
  for each row execute function public.trigger_emergency_alert();

-- Existing danger records also need attention when Phase 4 is deployed.
select public.open_emergency_alert(r.id, a.priority, r.possible_danger or coalesce(a.emergency_flag,false))
from public.maintenance_requests r
left join lateral (
  select s.priority,s.emergency_flag from public.request_assessments s where s.request_id=r.id
  order by s.assessed_at desc,s.id desc limit 1
) a on true
where r.possible_danger or a.priority='Emergency' or a.emergency_flag;

create function public.claim_emergency_notification()
returns table (alert_id uuid, attempt_id uuid, lease uuid, send_key uuid, channel text, destination text,
  request_id uuid, building_name text, room text, description text, submitted_at timestamptz,
  trigger_reason text, escalation_level integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  a public.emergency_alerts;
  j public.emergency_jobs;
  c public.emergency_contacts;
  rule public.emergency_rules;
  token uuid := gen_random_uuid();
  attempt uuid;
  failure text;
begin
  select e.* into a from public.emergency_alerts e join public.emergency_jobs w on w.alert_id=e.id
    where e.acknowledged_at is null and e.resolved_at is null and not w.exhausted
      and w.next_at <= clock_timestamp() and (w.lease_until is null or w.lease_until <= clock_timestamp())
    order by w.next_at,e.id limit 1 for update of e skip locked;
  if not found then return; end if;
  select w.* into j from public.emergency_jobs w where w.alert_id=a.id for update;

  if j.lease is not null then
    update public.emergency_notification_attempts n set status='unknown', failure_reason='worker_lease_expired'
      where n.alert_id=a.id and n.status='started';
    insert into public.emergency_audit(alert_id,event) values (a.id,'Worker lease expired · Outcome unknown');
    update public.emergency_jobs w set lease=null,lease_until=null where w.alert_id=a.id;
  end if;

  if not j.waiting and j.first_attempt_at is not null and
      (j.deadline <= clock_timestamp() or j.attempt_count > j.max_retries
       or j.first_attempt_at <= clock_timestamp() - interval '23 hours') then
    j.waiting := true;
    update public.emergency_alerts set notification_state='failed' where id=a.id;
  end if;

  if j.waiting then
    select * into rule from public.emergency_rules r where r.enabled and r.level>a.escalation_level
      order by r.level limit 1;
    if not found then
      update public.emergency_jobs w set exhausted=true,destination=null where w.alert_id=a.id;
      insert into public.emergency_audit(alert_id,event) values (a.id,'No further escalation configured');
      return;
    end if;
    a.escalation_level := rule.level;
    update public.emergency_alerts set escalation_level=rule.level, notification_state='pending',
      contact_id=null, contact_label=null where id=a.id;
    insert into public.emergency_audit(alert_id,event,metadata) values
      (a.id,'Escalation started',jsonb_build_object('level',rule.level));
    update public.emergency_jobs w set waiting=false,deadline=null,first_attempt_at=null,
      send_key=gen_random_uuid(),attempt_count=0,contact_id=null,destination=null,channel=null
      where w.alert_id=a.id returning * into j;
  end if;

  if j.first_attempt_at is null then
    select * into rule from public.emergency_rules r where r.enabled and r.level=a.escalation_level;
    if found then
      select e.* into c from public.emergency_contacts e join public.memberships m on m.user_id=e.gm_user_id
        where m.role='gm' and e.active and
        ((rule.level=0 and e.on_duty) or (rule.level>0 and e.id=rule.contact_id));
      if not found then failure := 'missing_authorized_contact'; end if;
    else
      failure := 'missing_initial_rule';
    end if;
    if failure is not null then
      update public.emergency_alerts set notification_state='configuration_failed' where id=a.id;
      insert into public.emergency_audit(alert_id,event,metadata) values
        (a.id,'Notification configuration failure',jsonb_build_object('code',failure));
      if rule.acknowledgment_seconds is null then
        update public.emergency_jobs w set exhausted=true,destination=null where w.alert_id=a.id;
      else
        update public.emergency_jobs w set waiting=true,next_at=clock_timestamp()+make_interval(secs=>rule.acknowledgment_seconds)
          where w.alert_id=a.id;
      end if;
      return;
    end if;
    update public.emergency_jobs w set contact_id=c.id,destination=c.destination,channel=c.channel,
      first_attempt_at=clock_timestamp(),deadline=clock_timestamp()+make_interval(secs=>rule.acknowledgment_seconds),
      retry_seconds=rule.retry_seconds,max_retries=rule.max_retries where w.alert_id=a.id returning * into j;
    update public.emergency_alerts set contact_id=c.id,contact_label=c.label where id=a.id;
  else
    -- Keep a retry payload stable, but do not send it to a revoked or changed contact.
    perform 1 from public.emergency_contacts e join public.memberships m on m.user_id=e.gm_user_id
      where e.id=j.contact_id and e.active and m.role='gm' and (a.escalation_level>0 or e.on_duty)
        and e.destination=j.destination and e.channel=j.channel;
    if not found then
      update public.emergency_alerts set notification_state='configuration_failed' where id=a.id;
      update public.emergency_jobs w set waiting=true,next_at=greatest(clock_timestamp(),j.deadline) where w.alert_id=a.id;
      insert into public.emergency_audit(alert_id,event,metadata) values
        (a.id,'Notification configuration failure','{"code":"contact_changed"}');
      return;
    end if;
  end if;

  update public.emergency_jobs w set lease=token,lease_until=clock_timestamp()+interval '60 seconds',
    attempt_count=w.attempt_count+1 where w.alert_id=a.id;
  update public.emergency_alerts set notification_state='attempted' where id=a.id;
  insert into public.emergency_notification_attempts(alert_id,escalation_level,contact_id,channel)
    values (a.id,a.escalation_level,j.contact_id,j.channel) returning id into attempt;
  return query select a.id,attempt,token,j.send_key,j.channel,j.destination,r.id,r.building_name,r.room,
    left(r.description,240),r.submitted_at,a.trigger_reason,a.escalation_level
    from public.maintenance_requests r where r.id=a.request_id;
end;
$$;

create function public.emergency_dispatch_is_current(p_alert uuid,p_lease uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.emergency_alerts a join public.emergency_jobs j on j.alert_id=a.id
    join public.emergency_contacts c on c.id=j.contact_id
    join public.memberships m on m.user_id=c.gm_user_id
    where a.id=p_alert and a.acknowledged_at is null and a.resolved_at is null
      and j.lease=p_lease and j.lease_until>clock_timestamp()
      and m.role='gm' and c.active and (a.escalation_level>0 or c.on_duty)
      and c.destination=j.destination and c.channel=j.channel
  );
$$;

create function public.finish_emergency_notification(p_alert uuid,p_attempt uuid,p_lease uuid,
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

create function public.manage_emergency_alert(p_alert uuid,p_action text,p_reason text)
returns table (actor uuid, action_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare a public.emergency_alerts; gm uuid := auth.uid(); stamp timestamptz := clock_timestamp();
begin
  perform 1 from public.memberships where user_id=gm and role='gm' for share;
  if not found then raise exception 'GM access required' using errcode='42501'; end if;
  if p_action is null or p_action not in ('acknowledge','resolve') or
    (p_action='resolve' and coalesce(length(btrim(p_reason)),0) not between 1 and 1000) then
    raise exception 'Invalid alert action' using errcode='22023';
  end if;
  select * into a from public.emergency_alerts where id=p_alert for update;
  if not found then return; end if;
  if p_action='acknowledge' and a.acknowledged_at is not null then
    return query select a.acknowledged_by,a.acknowledged_at; return;
  elsif p_action='resolve' and a.resolved_at is not null then
    return query select a.resolved_by,a.resolved_at; return;
  elsif a.resolved_at is not null then return;
  end if;
  if p_action='acknowledge' then
    update public.emergency_alerts set acknowledged_by=gm,acknowledged_at=stamp where id=p_alert;
    insert into public.emergency_audit(alert_id,event,actor_id,occurred_at) values (p_alert,'GM acknowledged alert',gm,stamp);
  else
    update public.emergency_alerts set resolved_by=gm,resolved_at=stamp,resolution_reason=btrim(p_reason) where id=p_alert;
    insert into public.emergency_audit(alert_id,event,actor_id,occurred_at) values (p_alert,'GM resolved alert',gm,stamp);
  end if;
  update public.emergency_jobs set exhausted=true,destination=null where alert_id=p_alert;
  return query select gm,stamp;
end;
$$;

create function public.student_emergency_state(p_request uuid)
returns table (notification_state text, acknowledged boolean, escalated boolean, resolved boolean)
language sql stable security definer set search_path = '' as $$
  select a.notification_state,a.acknowledged_at is not null,a.escalation_level>0,a.resolved_at is not null
  from public.emergency_alerts a join public.maintenance_requests r on r.id=a.request_id
  join public.memberships m on m.user_id=r.student_id
  where a.request_id=p_request and r.student_id=(select auth.uid()) and m.role='student'
  order by (a.resolved_at is null) desc,a.created_at desc,a.id limit 1;
$$;

revoke all on function public.is_emergency_gm(),public.open_emergency_alert(uuid,public.assessment_priority,boolean),
  public.trigger_emergency_alert(),public.claim_emergency_notification(),public.emergency_dispatch_is_current(uuid,uuid),
  public.finish_emergency_notification(uuid,uuid,uuid,text,text,text),
  public.manage_emergency_alert(uuid,text,text),public.student_emergency_state(uuid)
  from public,anon,authenticated;
grant execute on function public.claim_emergency_notification(),public.emergency_dispatch_is_current(uuid,uuid),
  public.finish_emergency_notification(uuid,uuid,uuid,text,text,text) to service_role;
grant execute on function public.is_emergency_gm(),public.manage_emergency_alert(uuid,text,text),
  public.student_emergency_state(uuid) to authenticated;
commit;
