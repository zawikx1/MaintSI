begin;
create table public.pilot_evaluators (
  user_id uuid primary key references public.memberships(user_id)
);
create table public.pilot_evaluations (
  id uuid primary key default gen_random_uuid(),
  dataset_version text not null,
  dataset_kind text not null check(dataset_kind in ('labeled','fresh','illustrative')),
  fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
  model text not null,
  prompt_version text not null,
  results jsonb not null check(jsonb_typeof(results)='array' and jsonb_array_length(results)>0),
  created_at timestamptz not null default now()
);
create table public.pilot_grounding_grades (
  evaluation_id uuid references public.pilot_evaluations(id),
  case_id text not null,
  repeat integer not null check(repeat>0),
  evaluator_id uuid not null references public.pilot_evaluators(user_id),
  grounded boolean not null,
  notes text not null check(length(btrim(notes)) between 1 and 1000),
  created_at timestamptz not null default now(),
  primary key(evaluation_id,case_id,repeat)
);

create table public.pilot_ack_baseline (
  source_id text primary key check(length(btrim(source_id)) between 1 and 100),
  priority public.assessment_priority not null check(priority in ('Emergency','High')),
  submitted_at timestamptz not null,
  acknowledged_at timestamptz not null check(acknowledged_at>=submitted_at)
);

alter table public.pilot_evaluators enable row level security;
alter table public.pilot_evaluations enable row level security;
alter table public.pilot_grounding_grades enable row level security;
alter table public.pilot_ack_baseline enable row level security;
revoke all on public.pilot_evaluators,public.pilot_evaluations,public.pilot_grounding_grades,public.pilot_ack_baseline from public,anon,authenticated,service_role;
grant select on public.pilot_evaluators,public.pilot_evaluations,public.pilot_grounding_grades,public.pilot_ack_baseline to authenticated;
grant insert on public.pilot_evaluations,public.pilot_ack_baseline to service_role;
create policy evaluation_import on public.pilot_evaluations for insert to service_role with check(true);
create policy baseline_import on public.pilot_ack_baseline for insert to service_role with check(true);
create policy evaluator_membership on public.pilot_evaluators for select to authenticated
  using(user_id=(select auth.uid()) and public.is_emergency_gm());
create policy evaluation_reads on public.pilot_evaluations for select to authenticated
  using(exists(select 1 from public.pilot_evaluators where user_id=(select auth.uid())));
create policy grade_reads on public.pilot_grounding_grades for select to authenticated
  using(exists(select 1 from public.pilot_evaluators where user_id=(select auth.uid())));
create policy baseline_reads on public.pilot_ack_baseline for select to authenticated using(public.is_emergency_gm());

create function public.grade_pilot_explanation(p_evaluation uuid,p_case text,p_repeat integer,p_grounded boolean,p_notes text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.pilot_evaluators e join public.memberships m on m.user_id=e.user_id
    where e.user_id=auth.uid() and m.role='gm') then
    raise exception 'Evaluator access required' using errcode='42501';
  end if;
  if not exists(select 1 from public.pilot_evaluations e cross join lateral jsonb_array_elements(e.results) r
    where e.id=p_evaluation and r->>'case_id'=p_case and r->>'repeat'=p_repeat::text and nullif(r->>'explanation','') is not null)
    then raise exception 'Explanation unavailable' using errcode='22023'; end if;
  insert into public.pilot_grounding_grades(evaluation_id,case_id,repeat,evaluator_id,grounded,notes)
    values(p_evaluation,p_case,p_repeat,auth.uid(),p_grounded,btrim(p_notes))
    on conflict do nothing;
end;
$$;
revoke all on function public.grade_pilot_explanation(uuid,text,integer,boolean,text) from public,anon;
grant execute on function public.grade_pilot_explanation(uuid,text,integer,boolean,text) to authenticated;

create function public.pilot_operational_metrics(p_from timestamptz,p_to timestamptz,p_overdue_minutes integer)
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
revoke all on function public.pilot_operational_metrics(timestamptz,timestamptz,integer) from public,anon;
grant execute on function public.pilot_operational_metrics(timestamptz,timestamptz,integer) to authenticated;
commit;
