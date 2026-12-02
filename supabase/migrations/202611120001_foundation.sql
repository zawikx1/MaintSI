begin;

create table public.memberships (
  user_id uuid primary key references auth.users(id),
  role text not null check (role in ('student', 'gm'))
);

create table public.pilot_buildings (
  slot smallint primary key check (slot in (1, 2)),
  name text not null unique check (length(btrim(name)) > 0)
);

create table public.maintenance_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.memberships(user_id),
  submission_key uuid not null,
  building_slot smallint not null references public.pilot_buildings(slot),
  building_name text not null,
  room text not null check (length(btrim(room)) between 1 and 40),
  description text not null check (length(btrim(description)) between 1 and 3000),
  availability text not null check (length(btrim(availability)) between 1 and 500),
  photo_path text not null unique,
  status text not null default 'Submitted' check (status = 'Submitted'),
  submitted_at timestamptz not null default now(),
  unique (student_id, submission_key)
);

create index maintenance_requests_student_history
  on public.maintenance_requests (student_id, submitted_at desc, id);

create table public.request_audit (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.maintenance_requests(id),
  actor_id uuid not null references public.memberships(user_id),
  action text not null,
  occurred_at timestamptz not null default now()
);

alter table public.memberships enable row level security;
alter table public.pilot_buildings enable row level security;
alter table public.maintenance_requests enable row level security;
alter table public.request_audit enable row level security;

revoke all on public.memberships, public.pilot_buildings,
  public.maintenance_requests, public.request_audit from anon, authenticated;
grant select on public.memberships, public.pilot_buildings,
  public.maintenance_requests, public.request_audit to authenticated;

create policy own_membership on public.memberships for select to authenticated
  using (user_id = (select auth.uid()));
create policy pilot_members on public.pilot_buildings for select to authenticated
  using (exists (select 1 from public.memberships where user_id = (select auth.uid())));
create policy student_requests on public.maintenance_requests for select to authenticated
  using (student_id = (select auth.uid()) and exists (
    select 1 from public.memberships where user_id = (select auth.uid()) and role = 'student'
  ));
create policy visible_request_audit on public.request_audit for select to authenticated
  using (exists (select 1 from public.maintenance_requests where id = request_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('request-photos', 'request-photos', false, 3145728, array['image/jpeg']);

create policy visible_request_photo on storage.objects for select to authenticated
  using (bucket_id = 'request-photos' and exists (
    select 1 from public.maintenance_requests where photo_path = storage.objects.name
  ));

create function public.submit_maintenance_request(
  p_student uuid, p_key uuid, p_slot smallint, p_room text,
  p_description text, p_availability text, p_photo text
) returns public.maintenance_requests
language plpgsql security definer set search_path = ''
as $$
declare
  saved public.maintenance_requests;
begin
  perform 1 from public.memberships where user_id = p_student and role = 'student' for share;
  if not found then
    raise exception 'Student membership required' using errcode = '42501';
  end if;

  insert into public.maintenance_requests (
    student_id, submission_key, building_slot, building_name, room, description, availability, photo_path
  )
  select p_student, p_key, slot, name, p_room, p_description, p_availability, p_photo
  from public.pilot_buildings where slot = p_slot
  on conflict (student_id, submission_key) do nothing
  returning * into saved;

  if found then
    insert into public.request_audit (request_id, actor_id, action)
    values (saved.id, p_student, 'Submitted');
  else
    select * into saved from public.maintenance_requests
    where student_id = p_student and submission_key = p_key;
    if not found then
      raise exception 'Invalid pilot building' using errcode = '22023';
    end if;
  end if;
  return saved;
end;
$$;

revoke all on function public.submit_maintenance_request(uuid, uuid, smallint, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_maintenance_request(uuid, uuid, smallint, text, text, text, text)
  to service_role;

commit;
