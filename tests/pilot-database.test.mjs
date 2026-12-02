import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [student, other, gm, reviewer] = [1, 2, 3, 4].map(uuid);

test("Evaluator isolation, grading, operational aggregates and public RLS", async () => {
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
    assert.deepEqual(await rows("select tablename from pg_tables where schemaname='public' and not rowsecurity"),[]);
    const config="a".repeat(64);
    await rows("insert into public.pilot_evaluators values ($1)",[gm]);
    await as("service_role");
    await rows(`insert into public.pilot_evaluations(id,dataset_version,dataset_kind,fingerprint,model,prompt_version,results)
      values ($1,'test','illustrative',$2,'fixture-model','v1',$3)`,
    [uuid(75),config,JSON.stringify([{case_id:"A",repeat:1,explanation:"Fixture"}])]);
    await rows(`insert into public.pilot_ack_baseline values ('sample','High','2026-11-01T10:00Z','2026-11-01T10:10Z')`);
    const [{id}]=await rows(`select id from public.submit_maintenance_request(
      $1,$2,1::smallint,'101','Routine fixture','Monday','original-photo')`,[student,uuid(50)]);
    const ops="select public.pilot_operational_metrics(now()-interval '1 day',now()+interval '1 day',60) as metrics";
    const grade="select public.grade_pilot_explanation($1,'A',1,true,'Reviewed fixture')";
    for (const actor of [student,other,reviewer]) {
      await as("authenticated",actor);
      assert.deepEqual(await rows("select * from public.pilot_evaluations"),[]);
      await assert.rejects(rows(ops),{code:"42501"});
      await assert.rejects(rows(grade,[uuid(75)]),{code:"42501"});
    }
    await db.exec("reset role");
    await rows("update public.maintenance_requests set submitted_at=now()-interval '10 minutes', acknowledged_at=now()-interval '5 minutes', acknowledged_by=$2 where id=$1",[id,gm]);
    await rows(`insert into public.request_assessments(request_id,priority,emergency_flag,explanation,source,reviewer_id,assessed_at)
      values($1,'High',false,'Fixture','human',$2,now()-interval '6 minutes')`,[id,gm]);
    await as("authenticated",gm);
    assert.equal((await rows("select * from public.pilot_evaluations")).length,1);
    await rows(grade,[uuid(75)]);
    await rows(grade,[uuid(75)]);
    assert.equal((await rows("select * from public.pilot_grounding_grades")).length,1);
    const [{metrics}]=await rows(ops);
    assert.deepEqual(metrics.acknowledgment,[{priority:"High",path:"Human reviewed",requests:1,acknowledged:1,
      median_seconds:300,baseline_samples:1,baseline_median_seconds:600,improvement_percent:50}]);
    assert.deepEqual(metrics.visits,{proposals:0,confirmed:0});
    assert.equal(metrics.feedback.average,null);
  } finally {
    await db.close();
  }
});
