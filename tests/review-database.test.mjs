import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [student, other, gm, reviewer] = [1, 2, 3, 4].map(uuid);

test("Clarification, protected evidence, human correction and reassessment", async () => {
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
    await as("service_role");
    const [{id}] = await rows(`select id from public.submit_maintenance_request(
     $1,$2,1::smallint,'101','Drawer damage','Monday','original-photo')`,[student,uuid(50)]);
    const claim = async () => (await rows("select * from public.claim_maintenance_assessment()"))[0];
    const finish = async (job, priority, error = null) => rows(
      "select public.finish_maintenance_assessment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as saved",
      [id,job.lease_token,priority,error?null:false,error?null:"Fixture evidence","fixture-model","v1","a".repeat(64),true,error]);
    assert.deepEqual(await finish(await claim(),"Needs Review"),[{saved:true}]);
    const action = async (actor,key,kind,body,opts={}) => {
      await as("service_role");
      return (await rows("select public.submit_review_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as event",
        [actor,id,uuid(key),kind,body,opts.notes??null,opts.photo??null,opts.priority??null,opts.flag??false,opts.safety??false,opts.danger??false]))[0].event;
    };
    await assert.rejects(action(reviewer,60,"question","What broke?",{notes:"Need details"}),{code:"42501"});
    const question = await action(gm,60,"question","What broke?",{notes:"Need details"});
    assert.equal(await action(gm,60,"question","What broke?",{notes:"Need details"}),question);
    await assert.rejects(action(other,61,"answer","Another student's request"),{code:"42501"});
    await as("authenticated",student);
    assert.equal((await rows("select status from public.maintenance_requests"))[0].status,"Awaiting Student Information");
    assert.equal((await rows("select * from public.student_review_notifications")).length,1);
    await rows("select public.mark_review_notifications_read($1)",[id]);
    assert.ok((await rows("select read_at from public.student_review_notifications"))[0].read_at);
    await db.exec("reset role");
    const path = `${student}/review/${uuid(61)}.jpg`;
    await rows("insert into storage.objects values ('request-photos',$1)",[path]);
    await action(student,61,"answer","The hinge is bent.",{photo:path});
    await as("authenticated",other);
    assert.deepEqual(await rows("select * from public.review_events"),[]);
    assert.deepEqual(await rows("select * from storage.objects"),[]);
    await as("authenticated",student);
    assert.equal((await rows("select * from storage.objects")).length,1);
    await action(gm,62,"correct","Based on the bent hinge, expedited repair is needed.",{priority:"High"});
    await action(student,63,"student_report","This is more severe than reported.");
    await assert.rejects(action(student,64,"student_report","Duplicate active report"),{code:"55000"});
    await action(gm,65,"reassess","Use updated evidence");
    await assert.rejects(action(gm,66,"reassess","Duplicate reassessment"),{code:"55000"});
    await as("service_role");
    const job = await claim();
    assert.match(job.description,/The hinge is bent/);
    assert.equal(job.photo_path,path);
    await finish(job,null,"provider_http_403");
    await as("authenticated",gm);
    const [failed] = await rows("select priority,status,assessment_state from public.gm_requests");
    assert.deepEqual(failed,{priority:"High",status:"Awaiting Human Review",assessment_state:"failed"});
    assert.equal((await rows("select * from public.gm_review_queue")).length,1);
    await action(gm,67,"correct","Exposed sharp moving part presents immediate danger.",{priority:"Emergency",flag:true});
    await assert.rejects(action(gm,68,"correct","Lower priority",{priority:"Normal"}),{code:"22023"});
    await as("authenticated",gm);
    assert.equal((await rows("select priority from public.gm_requests"))[0].priority,"Emergency");
    assert.equal((await rows("select * from public.emergency_alerts")).length,1);
    assert.equal((await rows("select * from public.request_assessments")).length,3);
    await action(gm,68,"correct","Reviewed guard and documented the residual risk.",{priority:"Normal",safety:true});
    await as("authenticated",gm);
    assert.equal((await rows("select possible_danger from public.gm_requests"))[0].possible_danger,true);
    assert.equal((await rows("select * from public.emergency_alerts where resolved_at is null")).length,1);
    assert.equal((await rows("select photo_path from public.maintenance_requests"))[0].photo_path,"original-photo");

    // The reported failure: a provisional Emergency result must become visible to
    // BOTH roles after one successful GM confirmation, with a timeline entry.
    await as("service_role");
    const [{id: emergencyRequest}] = await rows(`select id from public.submit_maintenance_request(
      $1,$2,1::smallint,'102','Synthetic visible flames','Monday','confirmation-photo')`, [student,uuid(80)]);
    const emergencyJob = await claim();
    assert.equal(emergencyJob.request_id, emergencyRequest);
    await rows("select public.finish_maintenance_assessment($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
      [emergencyRequest,emergencyJob.lease_token,"Emergency",true,"Synthetic visible flames","fixture-model","v1","a".repeat(64),false,null]);
    await as("authenticated",gm);
    assert.deepEqual(await rows("select priority,assessment_state from public.gm_requests where id=$1",[emergencyRequest]),
      [{priority:null,assessment_state:"provisional"}]);
    await as("service_role");
    const confirmationArgs = [gm,emergencyRequest,uuid(81),"confirm","Reviewed synthetic visible flames.",null,null,"Emergency",true,true,false];
    const confirmationSql = "select public.submit_review_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as event";
    const saved = await rows(confirmationSql,confirmationArgs);
    assert.deepEqual(await rows(confirmationSql,confirmationArgs),saved);
    await as("authenticated",gm);
    assert.deepEqual(await rows("select priority,assessment_state,source from public.gm_requests where id=$1",[emergencyRequest]),
      [{priority:"Emergency",assessment_state:"assessed",source:"human"}]);
    assert.equal((await rows("select * from public.review_events where request_id=$1 and kind='confirm'",[emergencyRequest])).length,1);
    await as("authenticated",student);
    assert.deepEqual(await rows("select priority from public.student_request_assessment where id=$1",[emergencyRequest]),[{priority:"Emergency"}]);
  } finally {
    await db.close();
  }
});
