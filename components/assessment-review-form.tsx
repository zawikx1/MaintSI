"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui";
import { priorities, type Priority } from "@/lib/requests";

export function AssessmentReviewForm({ id, priority, flag }: {
  id: string; priority?: Priority; flag?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setSaved(false);
    setMessage("");
    try {
      const response = await fetch(`/api/gm/requests/${id}/review`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          priority: form.get("priority"), flag: form.get("flag") === "yes", explanation: form.get("explanation"),
        }),
      });
      if (!response.ok) {
        setMessage(response.status === 400 || response.status === 409 ? await response.text() : "Could not save the review.");
        return;
      }
      setSaved(true);
      setMessage("Review saved.");
      router.refresh();
    } catch {
      setMessage("Could not confirm the review. Reload to check its status.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="mt-4 space-y-3">
    <fieldset disabled={busy} className="space-y-3">
      <label>Reviewed priority<select name="priority" required defaultValue={priority ?? ""}>
        <option value="" disabled>Select priority</option>
        {priorities.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Possible immediate danger<select name="flag" required defaultValue={flag === undefined ? "" : flag ? "yes" : "no"}>
        <option value="" disabled>Select a decision</option>
        <option value="yes">Yes</option><option value="no">No</option>
      </select></label>
      <label>Evidence and reason<textarea name="explanation" maxLength={2000} rows={3} required /></label>
    </fieldset>
    <Button disabled={busy}>{busy ? "Saving…" : "Save reviewed assessment"}</Button>
    {message && <p role={saved ? "status" : "alert"} className={`text-sm ${saved ? "text-emerald-800" : "text-red-800"}`}>{message}</p>}
  </form>;
}
