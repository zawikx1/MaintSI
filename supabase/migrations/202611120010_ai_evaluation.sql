begin;
-- Retain existing history. Old imports have no original image evidence and cannot seal a release.
alter table public.pilot_evaluations add column evidence jsonb not null default '[]'::jsonb
  check(jsonb_typeof(evidence)='array');
alter table public.pilot_evaluations add column code_grades jsonb;
grant execute on function public.ai_evaluation_meets_thresholds(jsonb) to service_role;
create table public.pilot_evaluation_seals (
  evaluation_id uuid primary key references public.pilot_evaluations(id),
  label_approval_reference text not null check(length(btrim(label_approval_reference))>0),
  tuning_register_hash text not null check(tuning_register_hash ~ '^[a-f0-9]{64}$'),
  scorer_version text not null check(scorer_version='srd-v10'),
  results_snapshot jsonb not null,
  evidence_snapshot jsonb not null,
  grade_count integer not null check(grade_count>0),
  metrics jsonb not null check(public.ai_evaluation_meets_thresholds(metrics)),
  evaluated_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.pilot_evaluation_seals enable row level security;
revoke all on public.pilot_evaluation_seals from public,anon,authenticated,service_role;
grant select,insert on public.pilot_evaluation_seals to service_role;
grant select on public.pilot_evaluation_seals to authenticated;
create policy seal_service on public.pilot_evaluation_seals to service_role using(true) with check(true);
create policy seal_evaluator on public.pilot_evaluation_seals for select to authenticated
 using(exists(select 1 from public.pilot_evaluators where user_id=auth.uid()));
grant select on public.pilot_evaluations,public.pilot_grounding_grades to service_role;
create policy evaluation_service_read on public.pilot_evaluations for select to service_role using(true);
create policy grades_service_read on public.pilot_grounding_grades for select to service_role using(true);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('evaluation-photos','evaluation-photos',false,3145728,array['image/jpeg']);
create policy evaluation_photo_read on storage.objects for select to authenticated using(
 bucket_id='evaluation-photos' and exists(select 1 from public.pilot_evaluators e
 join public.memberships m on m.user_id=e.user_id where e.user_id=auth.uid() and m.role='gm'));

-- Only the existing scorer's complete, immutable evidence seals can support approvals.
-- The trusted offline sealing command calls lib/evaluation.ts, rather than duplicating its graders in SQL.
create function public.ai_release_evidence_verified(p_fingerprint text)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.ai_release_approvals a
 join public.pilot_evaluations l on l.id::text=a.labeled_evaluation_reference and l.dataset_kind='labeled'
 join public.pilot_evaluations f on f.id::text=a.fresh_evaluation_reference and f.dataset_kind='fresh'
 join public.pilot_evaluation_seals ls on ls.evaluation_id=l.id
 join public.pilot_evaluation_seals fs on fs.evaluation_id=f.id
 where a.fingerprint=p_fingerprint and a.revoked_at is null and a.approved_at<=now()
 and l.fingerprint=p_fingerprint and f.fingerprint=p_fingerprint and l.dataset_version<>f.dataset_version
 and ls.results_snapshot=l.results and fs.results_snapshot=f.results
 and ls.evidence_snapshot=l.evidence and fs.evidence_snapshot=f.evidence
 and jsonb_array_length(l.evidence)>=50 and jsonb_array_length(f.evidence)>=50
 and ls.grade_count=(select count(*) from public.pilot_grounding_grades where evaluation_id=l.id)
 and fs.grade_count=(select count(*) from public.pilot_grounding_grades where evaluation_id=f.id)
 and ls.metrics=a.labeled_metrics and fs.metrics=a.fresh_metrics
 and a.approved_at>=greatest(ls.created_at,fs.created_at));
$$;
revoke all on function public.ai_release_evidence_verified(text) from public,anon,authenticated,service_role;
alter function public.finish_maintenance_assessment(uuid,uuid,public.assessment_priority,boolean,text,text,text,text,boolean,text)
 rename to finish_maintenance_assessment_v9;
revoke all on function public.finish_maintenance_assessment_v9(uuid,uuid,public.assessment_priority,boolean,text,text,text,text,boolean,text)
 from public,anon,authenticated,service_role;
create function public.finish_maintenance_assessment(
 p_request uuid,p_token uuid,p_priority public.assessment_priority,p_flag boolean,p_explanation text,
 p_model text,p_prompt text,p_fingerprint text,p_automatic boolean,p_error text)
returns boolean language sql security definer set search_path='' as $$
 select public.finish_maintenance_assessment_v9(p_request,p_token,p_priority,p_flag,p_explanation,
 p_model,p_prompt,p_fingerprint,coalesce(p_automatic,false) and public.ai_release_evidence_verified(p_fingerprint),p_error);
$$;
revoke all on function public.finish_maintenance_assessment(uuid,uuid,public.assessment_priority,boolean,text,text,text,text,boolean,text)
 from public,anon,authenticated;
grant execute on function public.finish_maintenance_assessment(uuid,uuid,public.assessment_priority,boolean,text,text,text,text,boolean,text) to service_role;
alter function public.grade_pilot_explanation(uuid,text,integer,boolean,text) rename to grade_pilot_explanation_v9;
revoke all on function public.grade_pilot_explanation_v9(uuid,text,integer,boolean,text) from public,anon,authenticated,service_role;
create function public.grade_pilot_explanation(p_evaluation uuid,p_case text,p_repeat integer,p_grounded boolean,p_notes text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.pilot_evaluators e join public.memberships m on e.user_id=m.user_id
   where e.user_id=auth.uid() and m.role='gm') then raise exception 'Evaluator access required' using errcode='42501'; end if;
 if not exists(select 1 from public.pilot_evaluations e cross join lateral jsonb_array_elements(e.evidence) photo
   where e.id=p_evaluation and photo->>'case_id'=p_case and photo->>'photo_path'=e.id::text||'/'||p_case||'.jpg')
 then raise exception 'Original photo evidence required' using errcode='22023'; end if;
 perform public.grade_pilot_explanation_v9(p_evaluation,p_case,p_repeat,p_grounded,p_notes);
end;
$$;
revoke all on function public.grade_pilot_explanation(uuid,text,integer,boolean,text) from public,anon;
grant execute on function public.grade_pilot_explanation(uuid,text,integer,boolean,text) to authenticated;
commit;
