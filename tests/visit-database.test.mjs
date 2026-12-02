import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [student, other, gm, reviewer] = [1, 2, 3, 4].map(uuid);

test("Visit proposal, confirmation, rescheduling, cancellation, reminders and access", async () => {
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
    await as("service_role");
    const [{id}] = await rows(`select id from public.submit_maintenance_request(
     $1,$2,1::smallint,'101','Busted drawer','Monday','original-photo')`,[student,uuid(50)]);
    const [{lease_token}] = await rows("select * from public.claim_maintenance_assessment()");
    await rows("select public.finish_maintenance_assessment($1,$2,'Needs Review',false,'Fixture','test-model','v1',$3,false,null)",
      [id,lease_token,"a".repeat(64)]);
    const act = async (actor,key,action,visit=null,start=null,end=null,message=null) => {
      await as("authenticated",actor);
      return (await rows("select public.act_on_visit($1,$2,$3,$4,$5,$6,$7) as id",
        [id,visit,uuid(key),action,start,end,message]))[0].id;
    };
    const d = new Date(Date.now()+7*86400000).toISOString().slice(0,10);
    const [start,end,later,latest] = ["10:00","11:00","12:00","13:00"].map(t=>`${d}T${t}`);
    await assert.rejects(act(gm,60,"propose",null,start,end),{code:"55000"});
    await as("service_role");
    await rows("select public.submit_review_action($1,$2,$3,'correct','Confirmed routine damage',null,null,'Normal',false,false,false)",
      [gm,id,uuid(53)]);
    await assert.rejects(act(student,60,"propose",null,start,end),{code:"42501"});
    await assert.rejects(act(reviewer,60,"propose",null,start,end),{code:"42501"});
    await assert.rejects(act(gm,60,"propose",null,"2000-01-01T10:00","2000-01-01T11:00"),{code:"22023"});
    await assert.rejects(act(gm,60,"propose",null,"2026-02-30T10:00",end),{code:"22008"});
    await assert.rejects(act(gm,60,"propose",null,end,start),{code:"22023"});
    await assert.rejects(act(gm,60,"propose",null,start,`${d}T10:05`),{code:"22023"});
    const first = await act(gm,60,"propose",null,start,end,"Visit proposal");
    assert.equal(await act(gm,60,"propose",null,start,end),first);
    await assert.rejects(act(gm,61,"propose",null,start,end),{code:"55000"});
    assert.equal((await rows("select status from public.maintenance_requests"))[0].status,"Submitted");
    assert.equal((await rows("select campus_date from public.gm_visit_schedule"))[0].campus_date.toISOString().slice(0,10),d);
    await as("authenticated",other);
    assert.deepEqual(await rows("select * from public.maintenance_visits"),[]);
    assert.deepEqual(await rows("select * from public.visit_notifications"),[]);
    await assert.rejects(act(other,62,"confirm",first),{code:"42501"});
    await as("authenticated",reviewer);
    assert.deepEqual(await rows("select * from public.gm_visit_schedule"),[]);
    await as("authenticated",student);
    assert.equal((await rows("select * from public.visit_notifications")).length,1);
    await rows("select public.mark_visit_notices_read($1)",[id]);
    assert.ok((await rows("select read_at from public.visit_notifications"))[0].read_at);
    const [stored] = await rows("select starts_at, to_char(starts_at at time zone 'Africa/Casablanca','YYYY-MM-DD HH24:MI') as local_start from public.maintenance_visits");
    assert.equal(stored.local_start.replace(" ","T"),start);
    await assert.rejects(rows("update public.maintenance_visits set state='Confirmed'"),{code:"42501"});
    await db.exec("reset role");
    await rows("update public.visit_settings set reminder_minutes=1");
    await rows("update public.maintenance_visits set created_at=now()-interval '2 minutes'");
    await as("service_role");
    assert.equal((await rows("select public.create_overdue_visit_notices() as count"))[0].count,1);
    assert.equal((await rows("select public.create_overdue_visit_notices() as count"))[0].count,0);
    await act(student,62,"change",first,null,null,"After noon please");
    await as("authenticated",gm);
    assert.deepEqual((await rows("select kind from public.visit_notifications order by created_at")).map(n=>n.kind),["overdue","change"]);
    const second = await act(gm,63,"reschedule",first,later,latest);
    await assert.rejects(act(student,64,"confirm",first),{code:"55000"});
    await as("authenticated",student);
    const confirm = "select public.act_on_visit($1,$2,$3,'confirm',null,null,null) as id";
    const confirmations = await Promise.all([rows(confirm,[id,second,uuid(64)]),rows(confirm,[id,second,uuid(65)])]);
    assert.deepEqual(confirmations,[[{id:second}],[{id:second}]]);
    assert.equal((await rows("select count(*) as total from public.visit_events where kind='confirm'"))[0].total,1);
    assert.equal((await rows("select status from public.maintenance_requests"))[0].status,"Scheduled");
    const third = await act(gm,66,"reschedule",second,start,end);
    const [old] = await rows("select state,confirmed_at from public.maintenance_visits where id=$1",[second]);
    assert.equal(old.state,"Superseded");
    assert.ok(old.confirmed_at);
    assert.equal((await rows("select status from public.maintenance_requests"))[0].status,"Submitted");
    await act(student,67,"confirm",third);
    await assert.rejects(act(gm,68,"cancel",third),{code:"22023"});
    await act(gm,68,"cancel",third,null,null,"Operational conflict");
    assert.equal((await rows("select status from public.maintenance_requests"))[0].status,"Submitted");
    await as("authenticated",student);
    assert.equal((await rows("select kind from public.visit_notifications where kind='cancel'")).length,1);
    const fourth = await act(gm,69,"propose",null,start,end);
    await db.exec("reset role");
    await rows("update public.maintenance_requests set possible_danger=true where id=$1",[id]);
    await assert.rejects(act(student,70,"confirm",fourth),{code:"55000"});
    await assert.rejects(act(gm,71,"reschedule",fourth,later,latest),{code:"55000"});
    await act(gm,72,"cancel",fourth,null,null,"Safety follow-up");
    assert.equal((await rows("select count(*) as total from public.emergency_alerts where resolved_at is null"))[0].total,1);
    assert.equal((await rows("select possible_danger from public.maintenance_requests"))[0].possible_danger,true);
  } finally {
    await db.close();
  }
});
