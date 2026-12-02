"use client";

import { createActionKey } from "@/lib/action-key";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";

export function VisitAction({ id, visit, action, label, summary }: { id: string; visit?: string; action: string; label: string; summary?: string[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const timed = ["propose","reschedule"].includes(action);
  const reason = ["change","cancel"].includes(action);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError("");
    try {
      key.current ??= createActionKey();
      const result = await fetch(`/api/requests/${id}/visits`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: key.current, visit, action, message: data.get("message"),
          start: timed ? `${data.get("date")}T${data.get("start")}` : null,
          end: timed ? `${data.get("date")}T${data.get("end")}` : null }) });
      if (!result.ok) throw new Error(await result.text());
      key.current = null;
      form.reset();
      dialog.current?.close();
      setSaved(true);
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save visit."); }
    finally { setBusy(false); }
  }
  return <div>
    <Button type="button" onClick={() => { setSaved(false); setError(""); dialog.current?.showModal(); }}>{label}</Button>
    {saved && <p role="status" className="text-sm text-green-800">Saved.</p>}
    <dialog ref={dialog} onCancel={event => { if (busy) event.preventDefault(); }} aria-label={label} className="m-auto w-[min(92vw,32rem)] rounded-xl border border-line bg-white p-5 text-navy backdrop:bg-black/40">
      <h3 className="text-lg font-bold">{label}</h3>
      <form onSubmit={save} onChange={() => { key.current = null; }} className="mt-3 space-y-3">
        <fieldset disabled={busy} className="space-y-3">
        {timed && <>
          {summary && <ul className="space-y-1 break-words rounded-lg bg-slate-50 p-3 text-sm">
            {summary.map(item => <li key={item}>{item}</li>)}
          </ul>}
          <p className="text-sm text-muted">All times are campus time (Africa/Casablanca).</p>
          <label>Visit date<input name="date" type="date" required /></label>
          <div className="grid grid-cols-2 gap-3"><label>Start<input name="start" type="time" required /></label>
            <label>End<input name="end" type="time" required /></label></div>
        </>}
        {(timed || reason) && <label>{action === "change" ? "Alternative availability or reason" : action === "cancel" ? "Cancellation reason" : "Message to student (optional)"}
          <textarea name="message" maxLength={1000} required={reason} rows={3} /></label>}
        {action === "confirm" && <p className="text-sm">Confirm the visit window shown on this request.</p>}
        {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
        <div className="flex gap-2"><Button disabled={busy}>{busy ? "Saving…" : "Continue"}</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => dialog.current?.close()}>Back</Button></div>
        </fieldset>
      </form>
    </dialog>
  </div>;
}
