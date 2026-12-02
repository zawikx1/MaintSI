"use client";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { AlertAcknowledge } from "@/components/alert-acknowledge";

export function EmergencyActions({ id, acknowledged }: { id: string; acknowledged: boolean }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const form = event.currentTarget;
    const reason = new FormData(form).get("reason");
    inFlight.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/gm/emergencies/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "resolve", reason }) });
      if (!response.ok) throw new Error(await response.text() || "Could not resolve the alert. Please try again.");
      form.reset(); dialog.current?.close(); setSaved(true); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save the alert action."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <div className="mt-4 flex flex-wrap gap-3 items-start">
    {!acknowledged && <AlertAcknowledge id={id} />}
    <div><Button type="button" disabled={saved} onClick={() => { setError(""); dialog.current?.showModal(); }}>Resolve Emergency Alert</Button>{saved && <p role="status" className="mt-2 text-sm text-green-800">Alert resolution recorded.</p>}</div>
    <dialog ref={dialog} aria-label="Resolve Emergency Alert" onCancel={event => { if (inFlight.current) event.preventDefault(); }} className="m-auto w-[min(92vw,34rem)] rounded-xl border border-line bg-white p-5 text-navy backdrop:bg-black/40"><h3 className="text-lg font-bold">Resolve Emergency Alert</h3><p className="mt-2 text-sm text-muted">Document the safety outcome before closing this alert. The maintenance request keeps its own repair status.</p><form onSubmit={submit} aria-busy={busy} className="mt-4 space-y-3"><fieldset disabled={busy}><label>Safety resolution reason<textarea name="reason" required maxLength={1000} rows={3} /></label></fieldset>{error && <p role="alert" className="text-sm text-red-800">{error}</p>}<div className="flex gap-3"><Button disabled={busy}>{busy ? "Saving…" : "Save resolution"}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</Button></div></form></dialog>
  </div>;
}
