begin;
create table public.maintenance_visits (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.maintenance_requests(id),
  proposer_id uuid not null references public.memberships(user_id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  message text,
  state text not null default 'Pending Confirmation' check (state in
    ('Pending Confirmation','Confirmed','Change Requested','Superseded','Cancelled')),
  prior_visit_id uuid unique references public.maintenance_visits(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by uuid references public.memberships(user_id),
  check (ends_at>starts_at and length(message)<=1000),
  check ((confirmed_at is null)=(confirmed_by is null))
);
create unique index one_current_visit on public.maintenance_visits(request_id)
where state in ('Pending Confirmation','Confirmed','Change Requested');
create index visit_schedule on public.maintenance_visits(starts_at,id);
create index visit_history on public.maintenance_visits(request_id,created_at desc);

create table public.visit_events (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references public.maintenance_visits(id),
  request_id uuid not null references public.maintenance_requests(id),
  actor_id uuid not null references public.memberships(user_id),
  action_key uuid not null,
  kind text not null check (kind in ('propose','reschedule','confirm','change','cancel')),
  response text check (length(response)<=1000),
  created_at timestamptz not null default now(),
  unique(actor_id,action_key)
);
create index visit_event_history on public.visit_events(request_id,created_at desc);

-- Phase 5 notification rows reference review events. Scheduling needs its own
-- recipients and event references, including staff recipients.
create table public.visit_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.memberships(user_id),
  request_id uuid not null references public.maintenance_requests(id),
  visit_id uuid not null references public.maintenance_visits(id),
  kind text not null,
  message text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique(recipient_id, visit_id, kind)
);
create index unread_visit_notifications on public.visit_notifications(recipient_id,created_at desc) where read_at is null;
create table public.visit_settings (
  singleton boolean primary key default true check(singleton),
  min_minutes integer not null default 15,
  max_minutes integer not null default 240,
  reminder_minutes integer check(reminder_minutes > 0),
  check(min_minutes>0 and max_minutes>=min_minutes and max_minutes<=1440)
);
insert into public.visit_settings default values;

alter table public.maintenance_visits enable row level security;
alter table public.visit_events enable row level security;
alter table public.visit_notifications enable row level security;
alter table public.visit_settings enable row level security;
revoke all on public.maintenance_visits,public.visit_events,public.visit_notifications,public.visit_settings from public,anon,authenticated;
grant select on public.maintenance_visits,public.visit_events,public.visit_notifications to authenticated;

create policy visit_read on public.maintenance_visits for select to authenticated
using(exists(select 1 from public.maintenance_requests r where r.id=request_id));
create policy visit_event_read on public.visit_events for select to authenticated
using(exists(select 1 from public.maintenance_requests r where r.id=request_id));
create policy visit_notice_read on public.visit_notifications for select to authenticated
using(recipient_id=(select auth.uid()) and exists(select 1 from public.maintenance_requests r where r.id=request_id));

create function public.act_on_visit(
  p_request uuid,p_visit uuid,p_key uuid,p_action text,p_start timestamp,p_end timestamp,p_message text
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  actor_role text;
  req public.maintenance_requests;
  current_visit public.maintenance_visits;
  settings public.visit_settings;
  start_at timestamptz;
  end_at timestamptz;
  target uuid;
  effective public.request_assessments;
  note text:=nullif(btrim(p_message),'');
  event_label text;
  action_time timestamptz;
begin
  if p_action is null or p_action not in ('propose','reschedule','confirm','change','cancel')
    or p_key is null or length(note)>1000 or (p_action in ('change','cancel') and note is null) then
    raise exception 'Invalid visit action or reason' using errcode='22023';
  end if;

  select role into actor_role from public.memberships where user_id=actor for share;
  if actor_role is distinct from (case when p_action in ('confirm','change') then 'student' else 'gm' end) then
    raise exception 'Visit access denied' using errcode='42501';
  end if;
  select * into req from public.maintenance_requests where id=p_request for update;
  if not found or (actor_role='student' and req.student_id<>actor) then
    raise exception 'Visit access denied' using errcode='42501';
  end if;
  action_time:=clock_timestamp();
  select visit_id into target from public.visit_events where actor_id=actor and action_key=p_key
    and request_id=p_request and kind=p_action;
  if found then return target; end if;
  select * into current_visit from public.maintenance_visits where request_id=p_request
    and state in ('Pending Confirmation','Confirmed','Change Requested');
  if p_action='confirm' and current_visit.id=p_visit and current_visit.state='Confirmed' then return p_visit; end if;
  if p_action='change' and current_visit.id=p_visit and current_visit.state='Change Requested' then return p_visit; end if;

  if (p_action='propose' and (p_visit is not null or current_visit.id is not null))
    or (p_action<>'propose' and (p_visit is null or current_visit.id is distinct from p_visit)) then
    raise exception 'The visit changed. Reload the request and try again.' using errcode='55000';
  end if;
  if p_action in ('confirm','change') and (current_visit.state<>'Pending Confirmation'
    or (p_action='confirm' and current_visit.starts_at<=action_time)) then
    raise exception 'This window is no longer open for confirmation' using errcode='55000';
  end if;

  if p_action in ('propose','reschedule','confirm') then
    select * into effective from public.request_assessments where request_id=p_request and not provisional
      order by assessed_at desc,id desc limit 1;
    if req.status not in ('Submitted','Reopened','Scheduled') or req.assessment_state<>'assessed'
      or effective.priority is null or effective.priority not in ('High','Normal') or effective.emergency_flag
      or req.possible_danger or exists(select 1 from public.emergency_alerts where request_id=p_request and resolved_at is null) then
      raise exception 'Routine scheduling requires an assessed High or Normal request without possible danger or an active alert'
        using errcode='55000';
    end if;
  end if;

  target:=current_visit.id;
  if p_action in ('propose','reschedule') then
    start_at:=p_start at time zone 'Africa/Casablanca';
    end_at:=p_end at time zone 'Africa/Casablanca';
    select * into settings from public.visit_settings where singleton;
    if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
      or settings.singleton is null or p_start::date<>p_end::date
      or (start_at at time zone 'Africa/Casablanca')<>p_start
      or (end_at at time zone 'Africa/Casablanca')<>p_end or start_at<=action_time
      or end_at-start_at not between make_interval(mins=>settings.min_minutes) and make_interval(mins=>settings.max_minutes) then
      raise exception 'Choose a future same-day campus window within the configured duration' using errcode='22023';
    end if;
    if p_action='reschedule' then
      update public.maintenance_visits set state='Superseded',updated_at=action_time where id=current_visit.id;
    end if;
    insert into public.maintenance_visits(request_id,proposer_id,starts_at,ends_at,message,prior_visit_id,created_at,updated_at)
      values(p_request,actor,start_at,end_at,note,current_visit.id,action_time,action_time) returning id into target;
    event_label:=case when p_action='propose' then 'Visit proposed' else 'Visit rescheduled' end;
  elsif p_action='confirm' then
    update public.maintenance_visits set state='Confirmed',confirmed_at=action_time,confirmed_by=actor,updated_at=action_time where id=target;
    update public.maintenance_requests set status='Scheduled' where id=p_request;
    event_label:='Student confirmed · Request scheduled';
  elsif p_action='change' then
    update public.maintenance_visits set state='Change Requested',updated_at=action_time where id=target;
    event_label:='Student requested an alternative time';
  else
    update public.maintenance_visits set state='Cancelled',updated_at=action_time where id=target;
    event_label:='Visit cancelled';
  end if;
  if p_action in ('reschedule','cancel') and req.status='Scheduled' then
    update public.maintenance_requests set status='Submitted' where id=p_request;
  end if;

  insert into public.visit_events(visit_id,request_id,actor_id,action_key,kind,response,created_at)
    values(target,p_request,actor,p_key,p_action,note,action_time);
  insert into public.request_audit(request_id,actor_id,action,occurred_at) values(p_request,actor,event_label,action_time);
  insert into public.visit_notifications(recipient_id,request_id,visit_id,kind,message,created_at)
    select recipient,p_request,target,p_action,
      case when p_action in ('propose','reschedule') then event_label||' · Confirmation needed' else event_label end,action_time
    from (select req.student_id as recipient where actor_role='gm'
      union all select m.user_id from public.memberships m where actor_role='student' and m.role='gm'
        and m.user_id=current_visit.proposer_id) recipients;
  return target;
end;
$$;

create function public.mark_visit_notices_read(p_request uuid)
returns void language sql security definer set search_path='' as $$
  update public.visit_notifications set read_at=now()
  where request_id=p_request and recipient_id=(select auth.uid()) and read_at is null;
$$;

create function public.create_overdue_visit_notices() returns bigint
language sql security definer set search_path='' as $$
  with added as (
    insert into public.visit_notifications(recipient_id,request_id,visit_id,kind,message)
    select v.proposer_id,v.request_id,v.id,'overdue','Visit proposal is still awaiting a student response'
    from public.maintenance_visits v join public.visit_settings s on s.singleton
    join public.memberships m on m.user_id=v.proposer_id and m.role='gm'
    where v.state='Pending Confirmation' and v.created_at+make_interval(mins=>s.reminder_minutes)<=now()
    for update of v skip locked
    on conflict do nothing returning id
  ) select count(*) from added;
$$;

revoke all on function public.act_on_visit(uuid,uuid,uuid,text,timestamp,timestamp,text),
 public.mark_visit_notices_read(uuid),public.create_overdue_visit_notices() from public,anon,authenticated,service_role;
grant execute on function public.act_on_visit(uuid,uuid,uuid,text,timestamp,timestamp,text),
 public.mark_visit_notices_read(uuid) to authenticated;
grant execute on function public.create_overdue_visit_notices() to service_role;

create view public.gm_visit_schedule with(security_invoker=true) as
select v.id,v.request_id,v.starts_at,v.ends_at,v.state,g.student_email,g.building_slot,g.building_name,g.room,g.priority,
  (v.starts_at at time zone 'Africa/Casablanca')::date as campus_date
from public.maintenance_visits v join public.gm_requests g on g.id=v.request_id;
revoke all on public.gm_visit_schedule from public,anon,authenticated;
grant select on public.gm_visit_schedule to authenticated;
commit;
