import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = (index) => `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const [studentA, studentB, gm, reviewer, otherGM] = [1, 2, 3, 4, 5].map(uuid);

test("GM dashboard migration preserves intake and enforces queue, photo and acknowledgment permissions", async () => {
  const db = new PGlite();
  try {
    // Minimal Supabase catalog fixtures. Run the real MaintSI migrations unchanged.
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
    const migrate = async (file) =>
      db.exec(await readFile(new URL(`../supabase/migrations/${file}`, import.meta.url), "utf8"));
    await migrate("202611120001_foundation.sql");

    for (const [index, actor] of [studentA, studentB, gm, reviewer, otherGM].entries()) {
      await db.query("insert into auth.users values ($1, $2)", [actor, `pilot${index}@example.test`]);
    }
    await db.exec(`
      insert into public.memberships values ('${studentA}','student'), ('${studentB}','student'),
        ('${gm}','gm'), ('${otherGM}','gm');
      insert into public.pilot_buildings values (1,'Residence A'), (2,'Residence B');
    `);
    const as = async (role, actor = "") => {
      await db.exec(`reset role; set role ${role}`);
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [actor]);
    };
    const submit = async (index, actor, building, photo = `photo-${index}`) => {
      await as("service_role");
      const { rows } = await db.query(`
        select * from public.submit_maintenance_request($1, $2, $3::smallint, '101',
          'Broken drawer handle', 'Monday', $4)`, [actor, uuid(index + 10), building, photo]);
      await db.exec("reset role");
      return rows[0];
    };
    const legacy = await submit(0, studentA, 1);
    await migrate("202611120002_gm_dashboard.sql");
    await db.exec(`
      insert into public.memberships values ('${reviewer}','reviewer');
      insert into public.reviewer_buildings values ('${reviewer}',1);
    `);

    const seed = [
      [1, studentA, 1, "High", "Submitted", false],
      [2, studentA, 1, "Emergency", "Submitted", true],
      [3, studentB, 2, "Emergency", "Resolved", true],
      [4, studentB, 2, "Normal", "Submitted", false],
      [5, studentA, 1, "Needs Review", "Submitted", true],
      [6, studentB, 2, null, "Awaiting Human Review", null],
    ];
    const fixtures = [legacy];
    for (const [index, actor, slot, priority, status, emergency] of seed) {
      const saved = await submit(index, actor, slot);
      fixtures.push(saved);
      await db.query("update public.maintenance_requests set submitted_at = $2, status = $3 where id = $1",
        [saved.id, `2026-11-1${index}T10:00:00Z`, status]);
      if (priority) await db.query(`
        insert into public.request_assessments
          (request_id, priority, emergency_flag, explanation, source, model_version, prompt_version)
        values ($1, $2, $3, 'Report text supports this test decision', 'ai', 'fixture-model', 'v1')
      `, [saved.id, priority, emergency]);
    }
    // An older AI result must remain in history without controlling the active queue.
    await db.query(`
      insert into public.request_assessments
        (request_id, priority, emergency_flag, explanation, source, model_version, prompt_version, assessed_at)
      values ($1, 'Normal', false, 'Earlier fixture', 'ai', 'old', 'v0', '2025-01-01')
    `, [fixtures[2].id]);
    await db.exec(`insert into storage.objects values
      ('request-photos','photo-0'), ('request-photos','photo-4');`);
    assert.equal((await submit(0, studentA, 1, "replay")).id, legacy.id);

    const rows = async (statement, args = []) => (await db.query(statement, args)).rows;
    const queue = (review, overrides = {}) => {
      const { search = null, priority = null, status = null, building = null, date = null,
        ack = null, offset = 0 } = overrides;
      return rows("select * from public.gm_request_queue($1,$2,$3,$4,$5,$6,$7,$8)",
        [review, search, priority, status, building, date, ack, offset]);
    };
    const counts = async () => (await rows("select * from public.gm_request_counts()"))[0];
    const acknowledge = (id) => rows("select * from public.acknowledge_maintenance_request($1)", [id]);

    await as("authenticated", studentA);
    assert.equal((await rows("select * from public.maintenance_requests")).length, 4);
    assert.deepEqual(await rows("select name from storage.objects"), [{ name: "photo-0" }]);
    assert.deepEqual(await queue(false), []);
    assert.equal((await counts()).total, 0);
    assert.deepEqual(await rows("select * from public.request_assessments"), []);
    assert.deepEqual(await rows("select public.staff_request_student_email($1) as email", [fixtures[4].id]), [{ email: null }]);
    await assert.rejects(acknowledge(legacy.id), { code: "42501" });

    await as("authenticated", reviewer);
    assert.equal((await counts()).total, 4);
    assert.deepEqual(await rows("select name from storage.objects"), [{ name: "photo-0" }]);
    assert.deepEqual(await rows("select id from public.gm_requests where id = $1", [fixtures[4].id]), []);
    assert.deepEqual(await rows("select * from public.request_audit where request_id = $1", [fixtures[4].id]), []);
    await assert.rejects(acknowledge(legacy.id), { code: "42501" });

    await as("authenticated", gm);
    assert.deepEqual(await counts(), {
      total: 7, emergency: 2, high: 1, normal: 1, awaiting_review: 2, unacknowledged: 7, resolved: 1,
    });
    assert.deepEqual((await queue(false)).map(item => item.request_id), [2, 3, 1, 4, 0].map(i => fixtures[i].id));
    assert.deepEqual((await queue(true)).map(item => item.request_id), [5, 6].map(i => fixtures[i].id));
    assert.equal((await queue(false, { priority: "Pending Assessment" }))[0].priority, null);
    assert.equal((await queue(true, { priority: "Needs Review" }))[0].request_id, fixtures[5].id);
    assert.equal((await rows("select emergency_flag from public.gm_requests where id = $1", [fixtures[5].id]))[0].emergency_flag, true);
    assert.equal((await queue(false, { search: "PILOT1@EXAMPLE.TEST", priority: "Emergency", status: "Resolved",
      building: 2, date: "2026-11-13", ack: "no" }))[0].request_id, fixtures[3].id);
    assert.equal((await queue(false, { offset: 1 }))[0].request_id, fixtures[3].id);
    assert.equal((await rows("select name from storage.objects")).length, 2);
    assert.deepEqual(await acknowledge(uuid(999)), []);

    const [firstAck] = await acknowledge(legacy.id);
    assert.equal(firstAck.acknowledged_by, gm);
    assert.ok(firstAck.acknowledged_at);
    await as("authenticated", otherGM);
    assert.deepEqual(await acknowledge(legacy.id), [firstAck]);
    assert.equal((await counts()).unacknowledged, 6);
    assert.equal((await queue(false, { ack: "yes" }))[0].request_id, legacy.id);
    const history = await rows("select action, actor_id, occurred_at from public.request_audit where request_id = $1 order by id", [legacy.id]);
    assert.equal(history.length, 2);
    assert.equal(history[0].action, "Submitted");
    assert.deepEqual(history[1], {
      action: "GM acknowledged request", actor_id: gm, occurred_at: firstAck.acknowledged_at,
    });
    await assert.rejects(rows("update public.maintenance_requests set acknowledged_at = null"), { code: "42501" });
    await as("anon");
    await assert.rejects(acknowledge(legacy.id), { code: "42501" });
  } finally {
    await db.close();
  }
});
