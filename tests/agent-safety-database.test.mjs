import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [student, other, gm, reviewer] = [1, 2, 3, 4].map(uuid);

test("Agent bounds, preserved danger and external-action authorization", async () => {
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
    await as("service_role");
    const [{id}]=await rows(`select id from public.submit_maintenance_request(
      $1,$2,1::smallint,'101','water and sparks','Monday','original-photo')`,[student,uuid(50)]);
    const claim=async()=>(await rows("select * from public.claim_maintenance_assessment()"))[0];
    let job=await claim();
    await rows("select public.record_maintenance_danger($1,$2)",[id,job.lease_token]);
    for(let i=0;i<3;i++) {
      await db.exec("reset role");
      await rows("update public.ai_assessment_jobs set lease_until=now()-interval '1 second' where request_id=$1",[id]);
      await as("service_role");
      job=await claim();
    }
    assert.equal(job,undefined);
    await as("authenticated",gm);
    const [failed]=await rows("select assessment_state,status,possible_danger from public.maintenance_requests where id=$1",[id]);
    assert.deepEqual(failed,{assessment_state:"failed",status:"Awaiting Human Review",possible_danger:true});
    const [{id:alert}]=await rows("select id from public.emergency_alerts");
    assert.equal((await rows("select * from public.request_audit where action like 'Assessment execution limit%'")).length,1);
    await as("service_role");
    assert.equal(await claim(),undefined);
    await db.exec("reset role");
    await rows("update public.agent_limits set clarification_limit=1,reassessment_limit=1");
    const review=async(key,kind)=> {
      await as("service_role");
      return rows("select public.submit_review_action($1,$2,$3,$4,'Provide details','Need evidence',null,null,false,false,false)",
        [kind==="answer"?student:gm,id,uuid(key),kind]);
    };
    await review(60,"question");
    await review(61,"answer");
    await assert.rejects(review(62,"question"),{code:"55000"});
    await review(63,"reassess");
    await as("service_role");
    const rerun=await claim();
    await rows("select public.finish_maintenance_assessment($1,$2,null,null,null,'model','v1',$3,false,'provider_timeout')",
      [id,rerun.lease_token,"a".repeat(64)]);
    await assert.rejects(review(64,"reassess"),{code:"55000"});
    await db.exec("reset role");
    await rows("insert into public.emergency_contacts(gm_user_id,label,channel,destination,active,on_duty) values($1,'Primary','email','gm@example.test',true,true)",[gm]);
    await rows("insert into public.emergency_rules values(0,120,60,2,null,true)");
    await as("service_role");
    const [send]=await rows("select * from public.claim_emergency_notification()");
    const hash="a".repeat(64);
    const check="select public.check_emergency_delivery_approval($1,$2,$3,$4) as approved";
    assert.deepEqual(await rows(check,[alert,send.lease,hash,{destination:"gm@example.test",text:"Fixture"}]),[{approved:false}]);
    await rows("select public.finish_emergency_notification($1,$2,$3,'configuration_failed',null,'human_approval_required')",
      [alert,send.attempt_id,send.lease]);
    for(const actor of [student,reviewer]) {
      await as("authenticated",actor);
      assert.deepEqual(await rows("select * from public.emergency_delivery_approvals"),[]);
      await assert.rejects(rows("select public.approve_emergency_delivery($1,'Authorized')",[send.send_key]),{code:"42501"});
    }
    await as("authenticated",gm);
    assert.deepEqual(await rows("select public.approve_emergency_delivery($1,'Reviewed recipient and message') as approved",[send.send_key]),[{approved:true}]);
    const [approval]=await rows("select approved_at,approved_by from public.emergency_delivery_approvals");
    await rows("select public.approve_emergency_delivery($1,'Duplicate')",[send.send_key]);
    assert.deepEqual(await rows("select approved_at,approved_by from public.emergency_delivery_approvals"),[approval]);
    await as("service_role");
    const [retry]=await rows("select * from public.claim_emergency_notification()");
    assert.equal(retry.send_key,send.send_key);
    assert.deepEqual(await rows(check,[alert,retry.lease,hash,{destination:"gm@example.test",text:"Fixture"}]),[{approved:true}]);
    assert.deepEqual(await rows(check,[alert,retry.lease,"b".repeat(64),{destination:"other@example.test"}]),[{approved:false}]);
    await rows("select public.finish_emergency_notification($1,$2,$3,'accepted','receipt',null)",[alert,retry.attempt_id,retry.lease]);
    await as("authenticated",gm);
    assert.equal((await rows("select * from public.emergency_audit where event='GM authorized external notification'")).length,1);
    assert.equal((await rows("select status from public.maintenance_requests"))[0].status,"Awaiting Human Review");
    await db.exec("reset role");
    await rows("update public.agent_limits set emergency_levels=1");
    const [{id:backup}]=await rows("insert into public.emergency_contacts(gm_user_id,label,channel,destination,active,on_duty) values($1,'Backup','email','backup@example.test',true,false) returning id",[gm]);
    await rows("insert into public.emergency_rules values(1,120,60,2,$1,true)",[backup]);
    await rows("update public.emergency_jobs set next_at=now()-interval '1 second' where alert_id=$1",[alert]);
    await as("service_role");
    assert.deepEqual(await rows("select * from public.claim_emergency_notification()"),[]);
    await as("authenticated",gm);
    assert.equal((await rows("select count(*) from public.emergency_audit where event='Escalation stage limit reached · Manual handling required'"))[0].count,1);
    await as("service_role");
    const [{id:expired}]=await rows(`select id from public.submit_maintenance_request(
      $1,$2,1::smallint,'102','Routine fixture','Monday','other-photo')`,[student,uuid(90)]);
    await db.exec("reset role");
    await rows("update public.ai_assessment_jobs set queued_at=now()-interval '1 hour' where request_id=$1",[expired]);
    await as("service_role");
    assert.equal(await claim(),undefined);
    await as("authenticated",gm);
    assert.equal((await rows("select assessment_state from public.maintenance_requests where id=$1",[expired]))[0].assessment_state,"failed");
    await assert.rejects(rows("select * from public.claim_maintenance_assessment_base()"),{code:"42501"});
    await assert.rejects(rows("select * from public.claim_emergency_notification_base()"),{code:"42501"});
  } finally {
    await db.close();
  }
});
