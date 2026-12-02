import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [student, other, gm, reviewer] = [1, 2, 3, 4].map(uuid);

test("Emergency trigger, durable lease, escalation, role checks and separate acknowledgment", async () => {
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
    const submit = async (index) => {
      await as("service_role");
      const [{ id }] = await rows(`select id from public.submit_maintenance_request(
        $1,$2,1::smallint,'101','Example report','Monday',$3)`, [student,uuid(index+20),`photo-${index}`]);
      await db.exec("reset role");
      return id;
    };
    const assess = (id, priority, flag) => rows(`insert into public.request_assessments
      (request_id, priority, emergency_flag, explanation, source, reviewer_id)
      values ($1,$2,$3,'Reviewed fixture','human',$4)`, [id,priority,flag,gm]);
    for (const [index, priority, flag] of [
      [1,"Emergency",true],[2,"Emergency",false],[3,"Needs Review",true],[4,"High",true],[5,"Normal",false],
    ]) {
      const id = await submit(index);
      await assess(id, priority, flag);
      await assess(id, priority, flag);
      assert.equal((await rows("select * from public.emergency_alerts where request_id=$1",[id])).length, index === 5 ? 0 : 1);
    }
    const claim = async () => (await rows("select * from public.claim_emergency_notification()"))[0];
    const missing = (await rows("select id,request_id from public.emergency_alerts order by id"))[0];
    await rows("update public.emergency_jobs set next_at=now()+interval '1 hour' where alert_id<>$1",[missing.id]);
    await as("service_role");
    assert.equal(await claim(), undefined);
    await as("authenticated", gm);
    assert.equal((await rows("select notification_state from public.emergency_alerts where id=$1",[missing.id]))[0].notification_state,"configuration_failed");
    await as("authenticated",student);
    assert.deepEqual(await rows("select * from public.emergency_alerts"), []);
    assert.equal((await rows("select * from public.student_emergency_state($1)",[missing.request_id])).length,1);
    await assert.rejects(rows("select * from public.manage_emergency_alert($1,'acknowledge',null)",[missing.id]),{code:"42501"});
    await as("authenticated",other);
    assert.deepEqual(await rows("select * from public.student_emergency_state($1)",[missing.request_id]),[]);
    await db.exec("reset role");
    await rows("insert into public.emergency_contacts(id,gm_user_id,label,channel,destination,active,on_duty) values ($1,$2,'Primary','email','gm@example.test',true,true),($3,$2,'Backup','email','backup@example.test',true,false)",[uuid(70),gm,uuid(71)]);
    await rows("insert into public.emergency_rules values (0,60,1,3,null,true),(1,60,1,2,$1,true)",[uuid(71)]);
    await rows("update public.emergency_jobs set exhausted=false,next_at=now() where alert_id=$1",[missing.id]);
    await as("service_role");
    const first = await claim();
    assert.equal(first.alert_id,missing.id);
    assert.equal(await claim(),undefined);
    const current = async job => (await rows("select public.emergency_dispatch_is_current($1,$2) as current",
      [job.alert_id,job.lease]))[0].current;
    assert.equal(await current(first),true);
    await db.exec("reset role");
    await rows("update public.emergency_jobs set lease_until=now()-interval '1 second' where alert_id=$1",[missing.id]);
    await as("service_role");
    const retry = await claim();
    assert.equal(first.send_key,retry.send_key);
    assert.notEqual(first.lease,retry.lease);
    const finish = async (job, status, providerId, code) => (await rows(
      "select public.finish_emergency_notification($1,$2,$3,$4,$5,$6) as saved",
      [job.alert_id,job.attempt_id,job.lease,status,providerId,code]))[0].saved;
    assert.equal(await finish(first,"accepted","stale",null),false);
    assert.equal(await finish(retry,"failed",null,"provider_error"),true);
    await db.exec("reset role");
    await rows("update public.emergency_jobs set deadline=now()-interval '1 second',next_at=now() where alert_id=$1",[missing.id]);
    await as("service_role");
    const escalation = await claim();
    assert.equal(escalation.escalation_level,1);
    assert.notEqual(escalation.send_key,retry.send_key);
    await as("authenticated",gm);
    const action = "select * from public.manage_emergency_alert($1,'acknowledge',null)";
    const acknowledged = await rows(action,[missing.id]);
    assert.deepEqual(await rows(action,[missing.id]),acknowledged);
    assert.equal((await rows("select acknowledged_at from public.maintenance_requests where id=$1",[missing.request_id]))[0].acknowledged_at,null);
    const statuses = await rows("select status from public.emergency_notification_attempts where alert_id=$1 order by attempted_at",[missing.id]);
    assert.deepEqual(statuses.map(row=>row.status),["unknown","failed","started"]);
    await as("service_role");
    assert.equal(await current(escalation),false);
    assert.equal(await finish(escalation,"accepted","provider-receipt",null),true);
    assert.equal(await claim(),undefined);
    await as("authenticated",gm);
    await rows("select * from public.manage_emergency_alert($1,'resolve','Checked safety condition')",[missing.id]);
    assert.equal((await rows("select status from public.maintenance_requests where id=$1",[missing.request_id]))[0].status,"Submitted");
    assert.equal((await rows("select * from public.acknowledge_maintenance_request($1)",[missing.request_id])).length,1);
    await db.exec("reset role");
    await assess(missing.request_id,"Normal",false);
    assert.equal((await rows("select * from public.emergency_alerts where request_id=$1",[missing.request_id])).length,1);
    await assess(missing.request_id,"Needs Review",true);
    assert.equal((await rows("select * from public.emergency_alerts where request_id=$1",[missing.request_id])).length,2);
  } finally {
    await db.close();
  }
});
