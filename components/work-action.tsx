"use client";

import { createActionKey } from "@/lib/action-key";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export function WorkAction({ id, kind, label, resolution, emergency }: {
  id: string; kind: string; label: string; resolution?: string; emergency?: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    data.set("kind",kind);
    if (resolution) data.set("resolution",resolution);
    setPending(true);
    setError("");
    try {
      key.current ??= createActionKey();
      data.set("key",key.current);
      const response = await fetch(`/api/requests/${id}/work`, { method:"POST",body:data });
      if (!response.ok) throw new Error(await response.text());
      form.reset();
      key.current = null;
      dialog.current?.close();
      setSaved(true);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save. Try again.");
    } finally { setPending(false); }
  }
  const noteRequired = ["progress","internal","resolve","reopen"].includes(kind) || (kind==="start" && emergency);
  return <div>
    <Button type="button" onClick={() => { setSaved(false); setError(""); dialog.current?.showModal(); }}>{label}</Button>
    {saved && <p role="status" className="text-sm text-green-800">Saved.</p>}
    <dialog ref={dialog} onCancel={event => { if (pending) event.preventDefault(); }} aria-label={label} className="m-auto w-[min(92vw,34rem)] rounded-xl border border-line bg-white p-5 text-navy backdrop:bg-black/40">
      <h3 className="text-lg font-bold">{label}</h3>
      <form onSubmit={submit} onChange={() => { key.current = null; }} className="mt-3 space-y-3">
        <fieldset disabled={pending} className="space-y-3">
        {kind==="start" && <p className="text-sm">{emergency ? "Record why emergency maintenance is starting." : "Record the start of work for the confirmed visit."}</p>}
        {kind==="confirm" && <p className="text-sm">Confirm that the issue appears resolved from your perspective.</p>}
        {["progress","internal"].includes(kind) && <label>Title (optional)<input name="title" maxLength={120} /></label>}
        {kind==="feedback" && <label>Satisfaction rating<select required name="rating" defaultValue="">
          <option disabled value="">Select a rating</option>
          {["Very dissatisfied","Dissatisfied","Neutral","Satisfied","Very satisfied"].map((value,index)=>
            <option key={value} value={index+1}>{index+1} — {value}</option>)}
        </select></label>}
        {(noteRequired || kind==="feedback") && <label>{kind==="resolve" ? "Resolution summary and repair notes" :
          kind==="reopen" ? "What remains unresolved?" : kind==="feedback" ? "Comment (optional)" : "Description"}
          <textarea name="body" required={noteRequired} maxLength={3000} rows={3} /></label>}
        {kind==="resolve" && <label>Completion evidence (description or photo below)
          <textarea name="evidence" maxLength={2000} rows={2} /></label>}
        {["progress","internal","resolve","reopen"].includes(kind) && <label>Supporting photo (if needed)
          <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label>}
        {kind==="internal" && <p className="text-sm">Visible to GM staff only.</p>}
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <div className="flex gap-3"><Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => dialog.current?.close()}>Back</Button></div>
        </fieldset>
      </form>
    </dialog>
  </div>;
}
