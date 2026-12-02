begin;

alter table public.memberships drop constraint memberships_role_check;
alter table public.memberships add constraint memberships_role_check
  check (role in ('student', 'gm', 'reviewer'));

create table public.reviewer_buildings (
  user_id uuid references public.memberships(user_id),
  building_slot smallint references public.pilot_buildings(slot),
  primary key (user_id, building_slot)
);
alter table public.reviewer_buildings enable row level security;
revoke all on public.reviewer_buildings from anon, authenticated;
grant select on public.reviewer_buildings to authenticated;
create policy own_reviewer_buildings on public.reviewer_buildings for select to authenticated
  using (user_id = (select auth.uid()));

create function public.staff_can_read_building(p_slot smallint)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = (select auth.uid())
      and (m.role = 'gm' or (m.role = 'reviewer' and exists (
        select 1 from public.reviewer_buildings b
        where b.user_id = m.user_id and b.building_slot = p_slot
      )))
  );
$$;
revoke all on function public.staff_can_read_building(smallint) from public, anon;
grant execute on function public.staff_can_read_building(smallint) to authenticated;

create policy staff_requests on public.maintenance_requests for select to authenticated
  using (public.staff_can_read_building(building_slot));

alter table public.maintenance_requests
  drop constraint maintenance_requests_status_check,
  add constraint maintenance_requests_status_check check (
    status in ('Submitted', 'Awaiting Human Review', 'Awaiting Student Information',
      'Scheduled', 'In Progress', 'Resolved', 'Reopened')
  ),
  add column acknowledged_at timestamptz,
  add column acknowledged_by uuid references public.memberships(user_id),
  add constraint acknowledgment_pair check ((acknowledged_at is null) = (acknowledged_by is null));

create type public.assessment_priority as enum ('Emergency', 'High', 'Normal', 'Needs Review');

create table public.request_assessments (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.maintenance_requests(id),
  priority public.assessment_priority not null,
  emergency_flag boolean not null,
  explanation text not null check (length(btrim(explanation)) > 0),
  assessed_at timestamptz not null default now(),
  source text not null check (source in ('ai', 'human')),
  model_version text,
  prompt_version text,
  reviewer_id uuid references public.memberships(user_id),
  check (
    (source = 'ai' and nullif(btrim(model_version), '') is not null
      and nullif(btrim(prompt_version), '') is not null and reviewer_id is null)
    or (source = 'human' and reviewer_id is not null and model_version is null and prompt_version is null)
  )
);
create index request_assessments_latest
  on public.request_assessments (request_id, assessed_at desc, id desc);

alter table public.request_assessments enable row level security;
revoke all on public.request_assessments from anon, authenticated;
grant select on public.request_assessments to authenticated;
grant select, insert on public.request_assessments to service_role;
grant usage on sequence public.request_assessments_id_seq to service_role;
create policy staff_assessments on public.request_assessments for select to authenticated
  using (exists (
    select 1 from public.maintenance_requests r
    where r.id = request_id and public.staff_can_read_building(r.building_slot)
  ));

create function public.staff_request_student_email(p_request uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select u.email::text
  from public.maintenance_requests r join auth.users u on u.id = r.student_id
  where r.id = p_request and public.staff_can_read_building(r.building_slot);
$$;
revoke all on function public.staff_request_student_email(uuid) from public, anon;
grant execute on function public.staff_request_student_email(uuid) to authenticated;

create view public.gm_requests with (security_invoker = true) as
select r.id, r.student_id, r.building_slot, r.building_name, r.room, r.description,
  r.availability, r.status, r.submitted_at, r.acknowledged_at, r.acknowledged_by,
  public.staff_request_student_email(r.id) as student_email,
  a.priority, a.emergency_flag, a.explanation, a.assessed_at, a.source,
  a.model_version, a.prompt_version,
  (coalesce(a.priority = 'Needs Review', false) or r.status = 'Awaiting Human Review') as in_review,
  case a.priority when 'Emergency' then 1 when 'High' then 2 when 'Normal' then 3 else 4 end as priority_order
from public.maintenance_requests r
left join lateral (
  select s.* from public.request_assessments s
  where s.request_id = r.id order by s.assessed_at desc, s.id desc limit 1
) a on true
where public.staff_can_read_building(r.building_slot);

revoke all on public.gm_requests from anon, authenticated;
grant select on public.gm_requests to authenticated;

create function public.gm_request_counts()
returns table (total bigint, emergency bigint, high bigint, normal bigint,
  awaiting_review bigint, unacknowledged bigint, resolved bigint)
language sql stable security invoker set search_path = ''
as $$
  select count(*), count(*) filter (where priority = 'Emergency'),
    count(*) filter (where priority = 'High'), count(*) filter (where priority = 'Normal'),
    count(*) filter (where in_review), count(*) filter (where acknowledged_at is null),
    count(*) filter (where status = 'Resolved')
  from public.gm_requests;
$$;

create function public.gm_request_queue(
  p_review boolean, p_search text, p_priority text, p_status text,
  p_building smallint, p_date date, p_ack text, p_offset integer
)
returns table (request_id uuid, student_id uuid, student_email text, building_name text,
  room text, description_preview text, submitted_at timestamptz,
  priority public.assessment_priority, status text, acknowledged_at timestamptz,
  total_count bigint)
language sql stable security invoker set search_path = ''
as $$
  select r.id, r.student_id, r.student_email, r.building_name, r.room,
    left(r.description, 140), r.submitted_at, r.priority, r.status, r.acknowledged_at, count(*) over ()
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
  order by case when p_review then 0 else r.priority_order end, r.submitted_at, r.id
  limit 15 offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.gm_request_counts(),
  public.gm_request_queue(boolean, text, text, text, smallint, date, text, integer) from public, anon;
grant execute on function public.gm_request_counts(),
  public.gm_request_queue(boolean, text, text, text, smallint, date, text, integer) to authenticated;

create function public.acknowledge_maintenance_request(p_request uuid)
returns table (acknowledged_at timestamptz, acknowledged_by uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  stamp timestamptz;
begin
  perform 1 from public.memberships where user_id = actor and role = 'gm' for share;
  if not found then
    raise exception 'GM membership required' using errcode = '42501';
  end if;

  update public.maintenance_requests r
  set acknowledged_at = clock_timestamp(), acknowledged_by = actor
  where r.id = p_request and r.acknowledged_at is null
  returning r.acknowledged_at into stamp;

  if found then
    insert into public.request_audit (request_id, actor_id, action, occurred_at)
    values (p_request, actor, 'GM acknowledged request', stamp);
  end if;

  return query select r.acknowledged_at, r.acknowledged_by
  from public.maintenance_requests r where r.id = p_request;
end;
$$;

revoke all on function public.acknowledge_maintenance_request(uuid) from public, anon;
grant execute on function public.acknowledge_maintenance_request(uuid) to authenticated;

commit;
