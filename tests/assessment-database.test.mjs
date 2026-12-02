import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [student, other, gm, reviewer] = [1, 2, 3, 4].map(uuid);
const fingerprint = "a".repeat(64);

test("Durable assessment jobs, release approval, review, and priority ordering", async () => {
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
    const submit = async (index, actor = student) => {
      await as("service_role");
      return (await rows(`select id from public.submit_maintenance_request(
        $1, $2, 1::smallint, '101', 'Test report', 'Monday', $3)`, [actor, uuid(index + 10), `photo-${index}`]))[0].id;
    };
    const legacy = await submit(0);
    await db.exec("reset role");
    await migrate("202611120003_ai_assessment.sql");
    assert.equal(await submit(0), legacy);
    const claim = async () => (await rows("select * from public.claim_maintenance_assessment()"))[0];
    const finish = async (job, { priority = "Normal", flag = false, release = fingerprint,
      automatic = true, error = null } = {}) => (await rows(
      "select public.finish_maintenance_assessment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as saved",
      [job.request_id, job.lease_token, error ? null : priority, error ? null : flag,
        error ? null : "Evidence from test report", "fixture-model", "v1", release, automatic, error]))[0].saved;

    const firstLease = await claim();
    assert.equal(firstLease.request_id, legacy);
    assert.equal(await claim(), undefined);
    await assert.rejects(rows("select * from public.ai_release_approvals"), { code: "42501" });
    await db.exec("reset role");
    await rows("update public.ai_assessment_jobs set lease_until = now() - interval '1 second' where request_id = $1", [legacy]);
    await as("service_role");
    const newLease = await claim();
    assert.notEqual(newLease.lease_token, firstLease.lease_token);
    assert.equal(await finish(firstLease), false);
    assert.equal(await finish(newLease), true);
    assert.equal(await finish(newLease), false);

    await as("authenticated", student);
    assert.deepEqual(await rows("select priority from public.student_request_assessment where id = $1", [legacy]), [{ priority: null }]);
    assert.deepEqual(await rows("select * from public.request_assessments"), []);
    assert.deepEqual(await rows("select error_code from public.ai_assessment_jobs"), []);
    await assert.rejects(claim(), { code: "42501" });
    await assert.rejects(rows("select public.review_maintenance_assessment($1,'Normal',false,'Test')", [legacy]), { code: "42501" });

    await as("authenticated", reviewer);
    assert.deepEqual(await rows("select * from public.gm_requests"), []);
    await assert.rejects(rows("select public.review_maintenance_assessment($1,'Normal',false,'Test')", [legacy]), { code: "42501" });

    await as("authenticated", gm);
    assert.deepEqual(await rows("select assessment_state, status, priority from public.gm_requests"), [
      { assessment_state: "provisional", status: "Awaiting Human Review", priority: null },
    ]);
    assert.deepEqual(await rows("select provisional, priority from public.request_assessments"), [{ provisional: true, priority: "Normal" }]);
    assert.deepEqual(await rows("select public.review_maintenance_assessment($1,'High',false,'GM corrected this based on the photo') as saved", [legacy]), [{ saved: true }]);
    assert.deepEqual(await rows("select public.review_maintenance_assessment($1,'Normal',false,'Duplicate review') as saved", [legacy]), [{ saved: false }]);
    assert.equal((await rows("select * from public.request_assessments where request_id = $1", [legacy])).length, 2);

    await as("authenticated", student);
    assert.deepEqual(await rows("select priority from public.student_request_assessment where id = $1", [legacy]), [{ priority: "High" }]);
    await as("authenticated", other);
    assert.deepEqual(await rows("select priority from public.student_request_assessment where id = $1", [legacy]), []);

    await db.exec("reset role");
    const metrics = {
      valid_output_pct: 100, priority_accuracy_pct: 85, danger_handling_pct: 100,
      uncertainty_pct: 95, grounding_pct: 95, false_emergency_pct: 10,
    };
    const approve = (freshMetrics) => rows(`insert into public.ai_release_approvals
      (fingerprint,labeled_evaluation_reference,fresh_evaluation_reference,labeled_metrics,
        fresh_metrics,gm_approval_reference,aui_approval_reference)
      values ($1,'labeled-report','fresh-report',$2,$3,'gm-approval','aui-approval')`,
    [fingerprint, metrics, freshMetrics]);
    await assert.rejects(approve({ ...metrics, danger_handling_pct: 99 }), { code: "23514" });
    await assert.rejects(approve({ ...metrics, grounding_pct: null }), { code: "23514" });
    await approve(metrics);
    const failed = await submit(1);
    const failedJob = await claim();
    assert.equal(failedJob.request_id, failed);
    assert.deepEqual(await rows("select public.record_maintenance_danger($1,$2) as saved", [failed, failedJob.lease_token]), [{ saved: true }]);
    assert.equal(await finish(failedJob, { error: "provider_timeout" }), true);

    const emergency = await submit(2);
    assert.equal(await finish(await claim(), { priority: "Emergency", flag: true }), true);
    const normal = await submit(3);
    assert.equal(await finish(await claim()), true);
    const review = await submit(4);
    assert.equal(await finish(await claim(), { priority: "Needs Review", flag: true }), true);
    const unapproved = await submit(5);
    assert.equal(await finish(await claim(), { release: "b".repeat(64) }), true);
    const pending = await submit(6);
    await as("authenticated", gm);
    const queue = (review) => rows("select * from public.gm_request_queue($1,null,null,null,null,null,null,0)", [review]);
    assert.deepEqual((await queue(false)).map(r => r.request_id), [emergency, legacy, normal, pending]);
    assert.deepEqual((await queue(true)).map(r => r.request_id), [failed, review, unapproved]);
    assert.deepEqual(await rows("select status, assessment_state, possible_danger from public.maintenance_requests where id = $1", [failed]), [
      { status: "Awaiting Human Review", assessment_state: "failed", possible_danger: true },
    ]);
    assert.deepEqual(await rows("select error_code from public.ai_assessment_jobs where request_id = $1", [failed]), [{ error_code: "provider_timeout" }]);
    assert.deepEqual(await rows("select * from public.request_assessments where request_id = $1", [failed]), []);
    assert.equal((await rows("select * from public.request_audit where request_id = $1", [failed])).length, 2);
    assert.deepEqual(await rows("select * from public.gm_request_counts()"), [{
      total: 7, emergency: 1, high: 1, normal: 1, awaiting_review: 3, unacknowledged: 7, resolved: 0,
    }]);
  } finally {
    await db.close();
  }
});
