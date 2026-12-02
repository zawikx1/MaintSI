"use client";

import { createActionKey } from "@/lib/action-key";

import { useRef, useState, useEffect, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Camera, CheckCircle2, LoaderCircle } from "lucide-react";
import { campusTime } from "@/lib/format";
import { Button } from "./ui";

type Receipt = { id: string; submitted_at: string };

export function RequestForm({ buildings }: { buildings: { slot: number; name: string }[] }) {
  const router = useRouter();
  const [step,setStep]=useState(0);
  const [preview,setPreview]=useState("");
  const [draft,setDraft]=useState<Record<string,string>>({});
  const formRef=useRef<HTMLFormElement>(null);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview);},[preview]);
  function next(){
    const fields=formRef.current?.querySelectorAll<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>(`[data-step="${step}"] input,[data-step="${step}"] textarea,[data-step="${step}"] select`);
    for(const field of fields??[]){ if(!field.reportValidity())return; if(field.required&&field.type!=="file"&&!field.value.trim()){field.setCustomValidity("Please enter this information.");field.reportValidity();field.setCustomValidity("");return;} }
    setStep(x=>Math.min(3,x+1));setError("");
  }
  const key = useRef<string | null>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step<3){next();return;}
    if (pending.current) return;
    const form = event.currentTarget;
    const body = new FormData(form);
    pending.current = true;
    setBusy(true);
    setError("");
    setReceipt(undefined);
    try {
      key.current ??= createActionKey();
      const result = await fetch("/api/requests", {
        method: "POST", body, headers: { "Idempotency-Key": key.current },
      });
      const data = await result.json().catch(() => null);
      if (!result.ok) {
        if (result.status === 413) throw new Error("Choose a photo of 3 MB or less.");
        throw new Error(data?.message ?? "Could not confirm the submission. Try again.");
      }
      if (!data?.id || !data.submitted_at) throw new Error("No receipt was returned. Try again.");
      setReceipt(data);
      form.reset();
      key.current = null;
      setStep(0);setPreview("");setDraft({});
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit. Try again.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} noValidate onSubmit={submit} onChange={e=>{
      key.current=null;
      const body=new FormData(e.currentTarget);
      setDraft(Object.fromEntries(["description","room","building","availability"].map(k=>[k,String(body.get(k)??"")])));
    }} className="mt-6 space-y-5">
      <ol aria-label="Report progress" className="grid grid-cols-4 gap-2 text-xs">{["Describe","Photo","Location","Review"].map((label,i)=><li key={label} aria-current={step===i?"step":undefined} className={`border-t-4 pt-2 ${i<=step?"border-burgundy font-bold":"border-line text-muted"}`}>{i+1}. {label}</li>)}</ol>
      <p className="text-sm text-muted" role="status">Step {step+1} of 4 · All fields are required.</p>
      <fieldset disabled={busy} className="space-y-4">
        <div data-step="0" hidden={step!==0}>
          <label>What needs fixing?<textarea name="description" rows={5} maxLength={3000} required placeholder="For example: The drawer handle broke, but the drawer still opens." /></label>
          <p className="mt-2 text-xs text-muted">Tell us what happened, where the problem is, and any safety concerns.</p>
        </div>
        <div data-step="1" hidden={step!==1}>
          <label className="rounded-xl border-2 border-dashed border-line bg-slate-50 p-5">
            <span className="flex items-center gap-2 text-lg"><Camera size={22} aria-hidden /> Add a photo</span>
            <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required aria-describedby="photo-hint" onChange={e=>{
              const file=e.currentTarget.files?.[0];
              if(file&&file.size>3*1024*1024){e.currentTarget.value="";setPreview("");setError("Choose a photo of 3 MB or less.");return;}
              setError("");setPreview(file?URL.createObjectURL(file):"");
            }} />
            <span id="photo-hint" className="text-xs font-normal text-muted">Take a photo or choose one · JPEG, PNG or WebP · Up to 3 MB</span>
          </label>
          {preview&&<img src={preview} alt="Your selected issue photo" className="mt-4 max-h-64 w-full rounded-xl object-contain" />}
        </div>
        <div data-step="2" hidden={step!==2} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2"><label>Residence building<select name="building" required defaultValue=""><option value="" disabled>Select your building</option>{buildings.map(b=><option key={b.slot} value={b.slot}>{b.name}</option>)}</select></label>
          <label>Room number<input name="room" maxLength={40} placeholder="e.g. 214" required /></label></div>
          <label>When are you available?<textarea name="availability" rows={3} maxLength={500} placeholder="e.g. Monday and Wednesday after 16:00" required /></label>
          <p className="text-xs text-muted">Staff will coordinate a visit. This does not grant permission to enter your room.</p>
        </div>
        <div hidden={step!==3} className="space-y-3">
          <h3 className="text-lg font-bold">Check your request</h3>
          <p className="whitespace-pre-wrap">{draft.description}</p>
          <p className="text-sm">{buildings.find(b=>String(b.slot)===draft.building)?.name} · Room {draft.room}</p>
          <p className="text-sm text-muted">Availability: {draft.availability}</p>
          {preview&&<img src={preview} alt="Photo ready to submit" className="max-h-40 rounded-lg object-contain" />}
          <p className="text-xs text-muted">Your report will be stored, then assessed. Staff may need to review it or ask for more information.</p>
        </div>
      </fieldset>
      {error&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {receipt&&<div role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900"><p className="flex gap-2 font-bold"><CheckCircle2 size={18} aria-hidden />Your maintenance request has been submitted.</p><p className="mt-2">{campusTime(receipt.submitted_at)} · Reference {receipt.id.slice(0,8)}</p><p>Assessment and staff review are the next steps.</p><a className="mt-2 inline-block font-bold underline" href={`/requests/${receipt.id}`}>Track your request</a></div>}
      <div className="flex flex-wrap gap-3">
        {step>0&&<Button type="button" variant="ghost" disabled={busy} onClick={()=>setStep(s=>s-1)}>Back</Button>}
        <Button disabled={busy} className="flex-1">{busy?<><LoaderCircle className="animate-spin" size={16} aria-hidden />Submitting…</>:<>{step===3?"Submit request":"Continue"}<ArrowRight size={16} aria-hidden /></>}</Button>
      </div>
    </form>
  );
}
