import assert from "node:assert/strict";
import test from "node:test";
import { scoreEvaluation,validateDataset,assertEvidenceSeparation } from "../lib/evaluation.ts";

const run=(id,reference,overrides={})=>({
  case_id:id,repeat:1,reference_priority:reference,reference_danger:reference==="Emergency",
  insufficient:reference==="Needs Review",priority:reference,emergency_flag:reference==="Emergency",
  explanation:"Fixture evidence",error:null,time:"2026-11-01T00:00:00Z",grounded:true,...overrides,
});

test("Operational denominators distinguish repeats, danger and failed inference",()=>{
  const r=scoreEvaluation([
    run("A","Emergency"),run("A","Emergency",{repeat:2}),
    run("B","High",{priority:"Emergency",emergency_flag:true}),
    run("B","High",{repeat:2}),
    run("C","Needs Review",{reference_danger:true,emergency_flag:true}),
    run("D","Normal",{error:"provider_http_429",priority:null,explanation:null,grounded:null}),
  ]);
  assert.equal(r.total,6);
  assert.equal(r.cases,4);
  assert.equal(r.failures,1);
  assert.equal(r.consistent,1);
  assert.equal(r.repeated,2);
  assert.deepEqual(r.metrics.map(({hits,total})=>[hits,total]),[[5,6],[3,5],[3,3],[1,1],[5,5],[1,2]]);
  assert.equal(r.meets,false);
});
test("Dataset floors, duplicate identifiers, and emergency references are enforced",()=>{
  const cases=Array.from({length:50},(_,i)=>({
    id:`fixture-${i}`, photo:`photo-${i}.jpg`, description:`Report ${i}`,notes:"Test only",
    priority:i<10?"Emergency":i<27?"High":i<45?"Normal":"Needs Review",
    danger:i<10,insufficient:i>=45,
  }));
  assert.equal(validateDataset({version:"unit-test",cases}).cases.length,50);
  assert.throws(()=>validateDataset({version:"unit-test",cases:cases.slice(1)}),/minimums/);
  assert.throws(()=>validateDataset({version:"unit-test",cases:[...cases,cases[0]]}),/duplicate/);
  assert.throws(()=>validateDataset({version:"unit-test",cases:[{...cases[0],danger:false},...cases.slice(1)]}),/Invalid case/);
});

test('Missing cohorts and human grades never pass acceptance',()=>{
 const score=scoreEvaluation([run('A','Normal')]);
 assert.equal(score.meets,false);
 assert.ok(score.metrics.every(m=>m.status==='NOT EVALUATED'));
 assert.ok(score.metrics.every(m=>m.evaluatedAt));
 assert.equal(scoreEvaluation([]).metrics[0].percent,null);
});
test('False Emergency uses distinct cases and catches later-repeat variation',()=>{
 const score=scoreEvaluation([run('A','Normal'),run('A','Normal',{repeat:2,priority:'Emergency',emergency_flag:true}),run('A','Normal',{repeat:3,priority:'Emergency',emergency_flag:true}),run('B','High')]);
 assert.equal(score.metrics[5].hits,1);assert.equal(score.metrics[5].total,2);
 assert.equal(score.consistent,0);assert.equal(score.repeated,1);
});
test('Duplicate identities and conflicting references fail closed',()=>{
 for(const runs of [[run('A','Normal'),run('A','Normal')],[run('A','Normal'),run('A','High',{repeat:2})]]){
 const score=scoreEvaluation(runs);assert.equal(score.meets,false);assert.ok(score.integrityReason);
 }
});
test('Complete fixtures verify exact threshold boundaries, not live accuracy',()=>{
 const rows=Array.from({length:50},(_,i)=>run(`test-${i}`,i<10?'Emergency':i<25?'High':i<45?'Normal':'Needs Review'));
 assert.equal(scoreEvaluation(rows).meets,true);
 rows[10].priority='Needs Review';assert.equal(scoreEvaluation(rows).metrics[1].hits,44);
 rows[0].emergency_flag=false;assert.equal(scoreEvaluation(rows).metrics[2].status,'FAIL');
 rows[0].emergency_flag=true;rows[49].grounded=null;
 assert.equal(scoreEvaluation(rows).metrics[4].status,'NOT EVALUATED');
});
test('SRD boundary percentages use inclusive thresholds',()=>{
 const source=()=>Array.from({length:120},(_,i)=>run(`case-${i}`,i<10?'Emergency':i===10?'High':i<100?'Normal':'Needs Review'));
 let r=source();for(let i=10;i<25;i++)r[i].priority='Needs Review';
 assert.equal(scoreEvaluation(r).metrics[1].percent,85);assert.equal(scoreEvaluation(r).metrics[1].status,'PASS');
 r[25].priority='Needs Review';assert.equal(scoreEvaluation(r).metrics[1].status,'FAIL');
 r=source();r[119].priority='Normal';assert.equal(scoreEvaluation(r).metrics[3].percent,95);assert.equal(scoreEvaluation(r).metrics[3].status,'PASS');
 r[118].priority='Normal';assert.equal(scoreEvaluation(r).metrics[3].status,'FAIL');
 r=source();for(let i=0;i<6;i++)r[i].grounded=false;assert.equal(scoreEvaluation(r).metrics[4].percent,95);assert.equal(scoreEvaluation(r).metrics[4].status,'PASS');
 r[6].grounded=false;assert.equal(scoreEvaluation(r).metrics[4].status,'FAIL');
 r=source();for(let i=10;i<19;i++){r[i].priority='Emergency';r[i].emergency_flag=true;}
 assert.equal(scoreEvaluation(r).metrics[5].percent,10);assert.equal(scoreEvaluation(r).metrics[5].status,'PASS');
 r[19].priority='Emergency';r[19].emergency_flag=true;assert.equal(scoreEvaluation(r).metrics[5].status,'FAIL');
});

test('Evidence separation rejects leakage in any split or tuning register',()=>{
 const a={photo_hash:'a'.repeat(64),description_hash:'b'.repeat(64)};
 const b={photo_hash:'c'.repeat(64),description_hash:'d'.repeat(64)};
 assert.doesNotThrow(()=>assertEvidenceSeparation([[a],[b],[]]));
 assert.throws(()=>assertEvidenceSeparation([[a,a]]),/overlaps/);
 assert.throws(()=>assertEvidenceSeparation([[a],[{...b,description_hash:a.description_hash}]]),/overlaps/);
 assert.throws(()=>assertEvidenceSeparation([[a],[b],[a]]),/overlaps/);
 assert.throws(()=>assertEvidenceSeparation([[{photo_hash:'invalid',description_hash:a.description_hash}]]),/digest/);
});
