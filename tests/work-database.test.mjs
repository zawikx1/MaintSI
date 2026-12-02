import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [student, other, gm, reviewer] = [1, 2, 3, 4].map(uuid);

test("Maintenance progress, two repair cycles, private evidence, feedback, and emergency isolation", async () => {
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
    await as("service_role");
    const [{id}] = await rows(`select id from public.submit_maintenance_request(
      $1,$2,1::smallint,'101','Drawer damage','Monday','original-photo')`,[student,uuid(50)]);
    const claim = async () => (await rows("select * from public.claim_maintenance_assessment()"))[0];
    const finish = (job) => rows("select public.finish_maintenance_assessment($1,$2,'Needs Review',false,'Fixture','model','v1',$3,false,null)",
      [id,job.lease_token,"a".repeat(64)]);
    await finish(await claim());
    const review = (key,kind,priority) => rows(
      "select public.submit_review_action($1,$2,$3,$4,'Evidence checked',null,null,$5,false,false,false)",
      [gm,id,uuid(key),kind,priority]);
    await review(51,"correct","Normal");

    const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
    const visit = async (actor,key,action,old,start=null,end=null) => {
      await as("authenticated",actor);
      return (await rows("select public.act_on_visit($1,$2,$3,$4,$5,$6,null) as id",
        [id,old,uuid(key),action,start,end]))[0].id;
    };
    const work = async (actor,key,kind,opts={}) => {
      await as("service_role");
      return (await rows("select public.act_on_maintenance_work($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as id",
        [actor,id,uuid(key),kind,opts.resolution??null,opts.title??null,opts.body??null,opts.evidence??null,
          opts.photo??null,opts.rating??null,opts.danger??false]))[0].id;
    };
    await assert.rejects(work(gm,60,"start"),{code:"55000"});
    const firstVisit=await visit(gm,55,"propose",null,`${date}T10:00`,`${date}T11:00`);
    await visit(student,56,"confirm",firstVisit);
    await assert.rejects(work(student,60,"start"),{code:"42501"});
    await assert.rejects(work(reviewer,60,"start"),{code:"42501"});
    const started=await work(gm,60,"start");
    assert.equal(await work(gm,60,"start"),started);
    await work(gm,61,"progress",{body:"Inspected drawer tracks"});
    await db.exec("reset role");
    const path=`${gm}/work/${uuid(62)}.jpg`;
    await rows("insert into storage.objects values ('request-photos',$1)",[path]);
    await work(gm,62,"internal",{body:"Private staff note",photo:path});
    await assert.rejects(work(gm,63,"resolve",{body:"Fixed"}),{code:"22023"});
    await assert.rejects(work(gm,63,"resolve",{evidence:"Inspected"}),{code:"22023"});
    await db.exec("reset role");
    const completionPhoto=`${gm}/work/${uuid(63)}.jpg`;
    await rows("insert into storage.objects values ('request-photos',$1)",[completionPhoto]);
    const first=await work(gm,63,"resolve",{body:"Replaced track",photo:completionPhoto});
    assert.equal(await work(gm,63,"resolve",{body:"Replaced track",photo:completionPhoto}),first);
    await as("authenticated",student);
    assert.deepEqual((await rows("select kind from public.maintenance_work_events order by created_at")).map(r=>r.kind),
      ["start","progress","resolve"]);
    assert.deepEqual(await rows("select name from storage.objects"),[{name:completionPhoto}]);
    await as("authenticated",other);
    assert.deepEqual(await rows("select * from public.maintenance_work_events"),[]);
    await assert.rejects(work(other,64,"confirm",{resolution:first}),{code:"42501"});
    await assert.rejects(work(other,64,"reopen",{resolution:first,body:"Still broken"}),{code:"42501"});
    const confirmed=await work(student,64,"confirm",{resolution:first});
    assert.equal(await work(student,65,"confirm",{resolution:first}),confirmed);
    await assert.rejects(work(student,66,"feedback",{resolution:first,rating:6}),{code:"22023"});
    await work(student,66,"feedback",{resolution:first,rating:5});
    await assert.rejects(work(student,67,"feedback",{resolution:first,rating:1}),{code:"55000"});
    await assert.rejects(work(student,68,"reopen",{resolution:first}),{code:"22023"});
    await work(student,68,"reopen",{resolution:first,body:"The replacement is jammed"});
    await as("authenticated",gm);
    assert.equal((await rows("select status from public.maintenance_requests"))[0].status,"Reopened");
    assert.equal((await rows("select priority from public.gm_requests"))[0].priority,"Normal");
    assert.deepEqual((await rows("select kind from public.visit_notifications where work_event_id is not null order by created_at")).map(r=>r.kind),
      ["work_confirm","work_reopen"]);
    await as("service_role");
    await review(70,"reassess",null);
    const secondJob=await claim();
    assert.match(secondJob.description,/replacement is jammed/);
    await finish(secondJob);
    await review(71,"correct","Normal");
    const secondVisit=await visit(gm,72,"reschedule",firstVisit,`${date}T12:00`,`${date}T13:00`);
    await visit(student,73,"confirm",secondVisit);
    await work(gm,74,"start");
    const second=await work(gm,75,"resolve",{body:"Aligned the new track",evidence:"Opened drawer several times"});
    assert.notEqual(second,first);
    await assert.rejects(work(student,76,"confirm",{resolution:first}),{code:"55000"});
    await work(student,76,"confirm",{resolution:second});
    await work(student,77,"feedback",{resolution:second,rating:3});
    await as("authenticated",gm);
    const [metrics]=await rows("select * from public.gm_work_metrics()");
    assert.equal(Number(metrics.average_rating),4);
    assert.equal(metrics.responses,2);
    assert.equal(metrics.awaiting_confirmation,0);
    assert.equal((await rows("select count(*) from public.gm_resolution_history"))[0].count,2);
    await work(student,78,"reopen",{resolution:second,body:"Water and sparks at the socket",danger:true});
    await assert.rejects(work(gm,79,"start",{body:"Emergency work authorized"}),{code:"55000"});
    await as("authenticated",gm);
    const [{id:alert}]=await rows("select id from public.emergency_alerts");
    await rows("select * from public.manage_emergency_alert($1,'acknowledge',null)",[alert]);
    await work(gm,79,"start",{body:"Emergency work authorized"});
    await work(gm,80,"resolve",{body:"Recorded emergency repairs",evidence:"GM recorded physical inspection"});
    await as("authenticated",gm);
    assert.deepEqual(await rows("select resolved_at from public.emergency_alerts"),[{resolved_at:null}]);
    assert.equal((await rows("select possible_danger from public.maintenance_requests"))[0].possible_danger,true);
    await assert.rejects(rows("select public.act_on_maintenance_work($1,$2,$3,'start',null,null,null,null,null,null,false)",[gm,id,uuid(99)]),
      {code:"42501"});
  } finally {
    await db.close();
  }
});
