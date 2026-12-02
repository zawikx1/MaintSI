import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [student, other, gm, reviewer] = [1, 2, 3, 4].map(uuid);

test("Evaluation RLS, immutable grading, private evidence and release evidence gate", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated; create role anon; create role service_role;
      create schema auth; create schema storage;
      create table auth.users (id uuid primary key, email text);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth, storage to authenticated;
      create table storage.buckets (id text primary key, name text, public boolean,
        file_size_limit int, allowed_mime_types text[]);
      create table storage.objects (bucket_id text, name text);
      alter table storage.objects enable row level security;
      grant select on storage.objects to authenticated;
    `);
    const migrate = async file =>
      db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
    const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
    const as = async (role, actor = "") => {
      await db.exec(`reset role; set role ${role}`);
      await rows("select set_config('request.jwt.claim.sub', $1, false)", [actor]);
    };
    await migrate("202611120001_foundation.sql");
    await migrate("202611120002_gm_dashboard.sql");
    await db.exec(`
      insert into auth.users values ('${student}','student@example.test'), ('${other}','other@example.test'),
        ('${gm}','gm@example.test'), ('${reviewer}','reviewer@example.test');
      insert into public.memberships values ('${student}','student'), ('${other}','student'),
        ('${gm}','gm'), ('${reviewer}','reviewer');
      insert into public.pilot_buildings values (1,'Residence A'), (2,'Residence B');
      insert into public.reviewer_buildings values ('${reviewer}', 2);
    `);
    await migrate("202611120003_ai_assessment.sql");
    await migrate("202611120004_emergency_alerts.sql");
    await migrate("202611120005_human_review.sql");
    await migrate("202611120006_visit_scheduling.sql");
    await migrate("202611120007_resolution_feedback.sql");
    await migrate("202611120008_final_hardening.sql");
    await migrate("202611120009_agent_safety.sql");
    await migrate("202611120010_ai_evaluation.sql");
    assert.deepEqual(await rows("select tablename from pg_tables where schemaname='public' and not rowsecurity"),[]);
    const fingerprint='a'.repeat(64), labeled=uuid(70), fresh=uuid(71);
    const metrics={valid_output_pct:100,priority_accuracy_pct:100,danger_handling_pct:100,uncertainty_pct:100,grounding_pct:100,false_emergency_pct:0};
    await rows('insert into public.pilot_evaluators values ($1)',[gm]);
    const results=[{case_id:'A',repeat:1,explanation:'Synthetic evidence',priority:'Normal',emergency_flag:false}];
    const evidence=id=>Array.from({length:50},(_,i)=>({case_id:i===0?'A':`case-${i}`,photo_path:`${id}/${i===0?'A':`case-${i}`}.jpg`,photo_hash:'b'.repeat(64),description_hash:'c'.repeat(64)}));
    for(const [id,kind] of [[labeled,'labeled'],[fresh,'fresh']]) await rows(`insert into public.pilot_evaluations(id,dataset_version,dataset_kind,fingerprint,model,prompt_version,results,evidence) values($1,$2,$3,$4,'fixture','v1',$5,$6)`,[id,kind,kind,fingerprint,JSON.stringify(results),JSON.stringify(evidence(id))]);
    await rows(`insert into public.ai_release_approvals(fingerprint,labeled_evaluation_reference,fresh_evaluation_reference,labeled_metrics,fresh_metrics,gm_approval_reference,aui_approval_reference) values($1,$2,$3,$4,$4,'test-GM','test-AUI')`,[fingerprint,labeled,fresh,JSON.stringify(metrics)]);
    assert.equal((await rows('select public.ai_release_evidence_verified($1) as ok',[fingerprint]))[0].ok,false);
    await db.exec(`insert into storage.objects values('evaluation-photos','${labeled}/A.jpg')`);
    for(const actor of [student,reviewer]){
      await as('authenticated',actor);
      assert.equal((await rows('select * from public.pilot_evaluations')).length,0);
      assert.equal((await rows("select * from storage.objects where bucket_id='evaluation-photos'")).length,0);
      await assert.rejects(rows("select public.grade_pilot_explanation($1,'A',1,true,'Attempt')",[labeled]),{code:'42501'});
      await assert.rejects(rows('select * from public.pilot_evaluation_seals').then(()=>rows("insert into public.pilot_evaluation_seals default values")),{code:'42501'});
    }
    await as('authenticated',gm);
    assert.equal((await rows("select * from storage.objects where bucket_id='evaluation-photos'")).length,1);
    for(const id of [labeled,fresh]){
      await rows("select public.grade_pilot_explanation($1,'A',1,true,'Compared photo and reported facts')",[id]);
      await rows("select public.grade_pilot_explanation($1,'A',1,false,'Duplicate must not overwrite')",[id]);
    }
    const grades=await rows('select * from public.pilot_grounding_grades');
    assert.ok(grades.every(g=>g.grounded&&g.evaluator_id===gm&&g.created_at));
    await assert.rejects(rows("select public.grade_pilot_explanation($1,'missing',1,true,'No photo')",[labeled]),{code:'22023'});
    await assert.rejects(rows("select public.grade_pilot_explanation_v9($1,'A',1,true,'Bypass')",[labeled]),{code:'42501'});
    await as('service_role');
    await assert.rejects(rows('select public.ai_release_evidence_verified($1)',[fingerprint]),{code:'42501'});
    await assert.rejects(rows(`select public.finish_maintenance_assessment_v9($1,$2,null,false,null,'fixture','v1',$3,true,null)`,[uuid(90),uuid(91),fingerprint]),{code:'42501'});
    // Seals are synthetic privileged fixtures here; script/scorer tests cover real eligibility.
    for(const id of [labeled,fresh]) await rows(`insert into public.pilot_evaluation_seals(evaluation_id,label_approval_reference,tuning_register_hash,scorer_version,results_snapshot,evidence_snapshot,grade_count,metrics,evaluated_at) values($1,'fixture-labels',$2,'srd-v10',$3,$4,1,$5,now())`,[id,'d'.repeat(64),JSON.stringify(results),JSON.stringify(evidence(id)),JSON.stringify(metrics)]);
    await as('postgres');
    await rows('update public.ai_release_approvals set approved_at=clock_timestamp()');
    assert.equal((await rows('select public.ai_release_evidence_verified($1) as ok',[fingerprint]))[0].ok,true);
    await rows('update public.ai_release_approvals set revoked_at=now()');
    assert.equal((await rows('select public.ai_release_evidence_verified($1) as ok',[fingerprint]))[0].ok,false);
  } finally { await db.close(); }
});
