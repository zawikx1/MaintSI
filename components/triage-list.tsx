"use client";
import {useState} from "react";
import Link from "next/link";
import {PriorityBadge} from "./priority-badge";
import {AcknowledgeButton} from "./acknowledge-button";
import {campusTime} from "@/lib/format";
import {assessmentStateText,type QueueRow} from "@/lib/requests";
export function TriageList({rows,gm}:{rows:QueueRow[];gm:boolean}){
 const [selected,setSelected]=useState<string>();
 const row=rows.find(r=>r.request_id===selected)??rows[0];
 return <div className="mt-4 grid gap-5 xl:grid-cols-[1fr_1fr]">
  <ul aria-label="Select a request" className="space-y-2">{rows.map(r=><li key={r.request_id}><button type="button" aria-pressed={r.request_id===row?.request_id} onClick={()=>setSelected(r.request_id)} className={`task-card w-full text-left ${r.request_id===row?.request_id?"border-navy bg-slate-50":""}`}>
   <div className="flex flex-wrap items-center justify-between gap-2"><PriorityBadge priority={r.priority}/><span className="text-xs text-muted">{r.status}</span></div>
   <p className="mt-3 font-semibold">{r.description_preview}</p><p className="mt-1 text-sm text-muted">{r.building_name} · Room {r.room}</p>
   {r.possible_danger&&<p className="mt-2 text-sm font-bold text-red-800">Possible immediate danger</p>}
   <p className="mt-3 text-xs text-muted">{campusTime(r.submitted_at)} · {r.acknowledged_at?"Acknowledged":"Acknowledgment needed"}</p>
  </button></li>)}</ul>
  {row&&<section aria-label="Selected request preview" className="task-card self-start xl:sticky xl:top-5">
   <p className="text-xs font-semibold uppercase tracking-widest text-muted">Request preview · {row.request_id.slice(0,8)}</p>
   <h3 className="mt-3 text-xl font-bold">{row.description_preview}</h3>
   <p className="mt-2 text-sm">{row.building_name} · Room {row.room}</p>
   {row.possible_danger&&<p role="status" className="mt-3 rounded-lg bg-red-50 p-3 text-sm font-bold text-red-900">Possible danger — inspect the evidence and follow the approved procedure.</p>}
   <div className="my-4 flex flex-wrap gap-2"><PriorityBadge priority={row.priority}/><span className="text-sm">{row.status}</span></div>
   <p className="text-sm text-muted">{assessmentStateText[row.assessment_state]}</p>
   <img src={`/api/requests/${row.request_id}/photo`} alt="Submitted maintenance evidence" className="my-4 max-h-52 w-full rounded-xl bg-slate-50 object-contain" />
   <div className="flex flex-wrap items-center gap-3"><Link className="inline-flex min-h-11 items-center rounded-lg bg-navy px-4 text-sm font-semibold text-white" href={`/gm/${row.request_id}${row.possible_danger && gm ? "/safety" : row.status === "Awaiting Human Review" ? "/review" : ""}`}>{row.possible_danger?"Review safety & alert":row.status==="Awaiting Human Review"?"Review case":"Open request & actions"}</Link>
   {gm&&!row.acknowledged_at&&<AcknowledgeButton id={row.request_id}/>}</div>
   <nav className="mt-4 flex flex-wrap gap-4 text-xs font-semibold text-burgundy" aria-label="Selected request tools"><Link href={`/gm/${row.request_id}/review`}>Review</Link><Link href={`/gm/${row.request_id}/visits`}>Visits</Link><Link href={`/gm/${row.request_id}/progress`}>Repair progress</Link><Link href={`/gm/${row.request_id}/history`}>History</Link></nav>
   <details className="mt-4 text-sm"><summary>Request information</summary><p>{row.student_email??row.student_id}</p><p className="break-all">{row.request_id}</p><p>Submitted {campusTime(row.submitted_at)}</p></details>
  </section>}
 </div>;
}
