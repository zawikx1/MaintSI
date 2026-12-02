"use client";

import { createActionKey } from "@/lib/action-key";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { priorities, type Priority } from "@/lib/requests";

export function ReviewAction({ id, kind, label, ai, actionKey }: {
  id: string; kind: string; label: string; actionKey: string;
  ai?: { priority: Priority; emergency_flag: boolean };
}) {
  const router = useRouter();
  const panel = useRef<HTMLDetailsElement>(null);
  const key = useRef<string | null>(actionKey);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const decision = kind === "confirm" || kind === "correct";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setMessage("");
    try {
      key.current ??= createActionKey();
      data.set("key", key.current);
      data.set("kind", kind);
      const result = await fetch(`/api/requests/${id}/review`, { method: "POST", body: data });
      if (!result.ok) throw new Error(await result.text());
      form.reset();
      key.current = null;
      if (panel.current) panel.current.open = false;
      setMessage(kind === "mark_read" ? "Marked as read." : "Saved.");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save. Try again.");
    } finally { setBusy(false); }
  }

  return <div className="min-w-0 max-w-full">
    <details ref={panel} onToggle={event => setOpen(event.currentTarget.open)} className="max-w-full">
      <summary onClick={event => { if (busy) event.preventDefault(); }}
        style={{ padding: "0.5rem 1rem" }}
        className="inline-flex min-h-11 cursor-pointer list-none items-center justify-center rounded-lg bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-[#243958]">
        {label}
      </summary>
      <form action={`/api/requests/${id}/review`} method="post" encType="multipart/form-data"
        aria-label={label} aria-busy={busy} onSubmit={save} onChange={() => { key.current = null; }}
        className="mt-3 w-full space-y-3 rounded-xl border border-line bg-white p-4 text-navy sm:min-w-80 sm:max-w-lg">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="key" value={actionKey} />
        <h3 className="text-lg font-bold">{label}</h3>
        <fieldset disabled={busy} className="space-y-3">
        {decision && <p className="text-sm">Latest AI priority · {ai?.priority ?? "Unavailable"}</p>}
        {kind === "confirm" && <><input type="hidden" name="priority" value={ai?.priority} />
          <input type="hidden" name="flag" value={ai?.emergency_flag ? "yes" : "no"} /></>}
        {kind === "correct" && <>
          <label>Reviewed priority<select name="priority" required defaultValue=""><option value="" disabled>Select priority</option>
            {priorities.map(priority => <option key={priority}>{priority}</option>)}</select></label>
          <label>Possible immediate danger<select name="flag" required defaultValue=""><option value="" disabled>Select a decision</option>
            <option value="yes">Yes</option><option value="no">No</option></select></label>
        </>}
        {kind !== "mark_read" && <label>{kind === "question" ? "Clarification question" : kind === "answer" ? "Your response" : "Evidence and reason"}
          <textarea name="body" rows={3} maxLength={3000} required /></label>}
        {(kind === "question" || decision) && <label>{kind === "question" ? "Reason clarification is needed" : "Reviewer notes (optional)"}
          <textarea name="notes" maxLength={1000} required={kind === "question"} /></label>}
        {decision && <label className="flex items-center gap-2"><input className="size-4 min-h-0" type="checkbox" name="safety" />
          I reviewed the safety evidence and documented my justification above.</label>}
        {["answer","student_report"].includes(kind) && <label>Supporting photo (optional)
          <input name="photo" type="file" accept="image/jpeg,image/png,image/webp" /></label>}
        <div className="flex gap-3"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Submit"}</Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => { setMessage(""); if (panel.current) panel.current.open = false; }}>Cancel</Button></div>
        {message && <p role="alert" className="text-sm text-red-800">{message}</p>}
        </fieldset>
      </form>
    </details>
    {message && !open && <p role="status" className="mt-1 text-sm">{message}</p>}
  </div>;
}
