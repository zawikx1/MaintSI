import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

const filename=process.argv[2];
if (!filename) throw new Error("Provide an approved baseline JSON file");
const records=JSON.parse(await readFile(filename,"utf8"));
const validDate = value => typeof value==="string" && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
if (!Array.isArray(records) || !records.length || !records.every(r=>r && typeof r.source_id==="string" &&
    r.source_id.trim() && r.source_id.length<=100 && ["Emergency","High"].includes(r.priority) &&
    validDate(r.submitted_at) && validDate(r.acknowledged_at) && Date.parse(r.submitted_at)<=Date.parse(r.acknowledged_at))) {
  throw new Error("Baseline requires anonymous source_id, Emergency or High priority, and ordered offset-bearing timestamps");
}
const baseline=records.map(({source_id,priority,submitted_at,acknowledged_at})=>({source_id:source_id.trim(),priority,submitted_at,acknowledged_at}));
if (new Set(baseline.map(row=>row.source_id)).size!==baseline.length) throw new Error("Duplicate baseline identifiers");
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
const {error}=await db.from("pilot_ack_baseline").insert(baseline);
if (error) throw new Error(`Import failed: ${error.code??"unavailable"}`);
console.log(`Imported ${baseline.length} baseline records.`);
