import { randomUUID } from "node:crypto";
import { Card } from "@/components/ui";
import { ReviewAction } from "@/components/review-action";
import { campusTime } from "@/lib/format";
import type { Priority } from "@/lib/requests";
import type { sessionClient } from "@/lib/supabase";

const labels: Record<string,string> = {
  student_report: "Student reported an incorrect priority",
  gm_report: "GM flagged the priority for review",
  question: "Clarification requested",
  answer: "Student clarification",
  confirm: "AI priority confirmed",
  correct: "Human priority correction",
  reassess: "AI reassessment requested",
};

export async function RequestReview({ id, status, state, role, ai, client }: {
  id: string; status: string; state: string; role: "student" | "gm" | "reviewer";
  ai?: { priority: Priority; emergency_flag: boolean };
  client: Awaited<ReturnType<typeof sessionClient>>;
}) {
  const [events, notifications, reopen] = await Promise.all([
    client.from("review_events").select("*").eq("request_id", id).order("created_at").order("id"),
    role === "student" ? client.from("student_review_notifications").select("*").eq("request_id", id).order("created_at", { ascending: false }) : null,
    role === "gm" ? client.from("maintenance_work_events").select("id",{head:true,count:"exact"}).eq("request_id",id).eq("kind","reopen") : null,
  ]);
  if (events.error || notifications?.error) return <Card id="request-review"><p role="alert">Review history could not be loaded.</p></Card>;
  const history = events.data ?? [];
  const pending = history.find(e => e.kind === "question" && !history.some(a => a.related_event === e.id && a.kind === "answer"));
  const isEligible = ["Submitted","Awaiting Human Review","Awaiting Student Information","Reopened"].includes(status)
    && state !== "pending" && state !== "processing";
  return <Card id="request-review" className="mt-5">
    <h2 className="text-lg font-bold">Human review and clarification</h2>
    {pending && <div className="mt-3 rounded-lg bg-slate-100 p-3">
      <p className="font-semibold">Waiting for student information</p>
      <p className="whitespace-pre-wrap break-words text-sm">{pending.body}</p>
    </div>}
    {isEligible && <div className="mt-4 flex flex-wrap gap-2">
      {role === "student" && <>
        <ReviewAction actionKey={randomUUID()} id={id} kind="student_report" label="Report Incorrect Priority" />
        {pending && <ReviewAction actionKey={randomUUID()} id={id} kind="answer" label="Answer clarification" />}
      </>}
      {role === "gm" && <>
        <ReviewAction actionKey={randomUUID()} id={id} kind="gm_report" label="Flag for review" />
        {!pending && <>
          <ReviewAction actionKey={randomUUID()} id={id} kind="question" label="Request Clarification" />
          {ai && <ReviewAction actionKey={randomUUID()} id={id} kind="confirm" label="Confirm AI Priority" ai={ai} />}
          <ReviewAction actionKey={randomUUID()} id={id} kind="correct" label="Correct Priority" ai={ai} />
          {["Awaiting Human Review","Reopened"].includes(status) && (history.some(e => e.kind === "answer") || !!reopen?.count) &&
            <ReviewAction actionKey={randomUUID()} id={id} kind="reassess" label="Re-run AI Assessment" />}
        </>}
      </>}
    </div>}
    <h3 className="mt-4 font-semibold">Review timeline</h3>
    {history.length ? <ol className="divide-y divide-line">{history.map(e => <li key={e.id} className="space-y-1 py-3 text-sm">
      <p className="font-semibold">{labels[e.kind]} · {campusTime(e.created_at)}</p>
      {role !== "student" && <p className="text-xs text-muted">Actor {e.actor_id}</p>}
      <p className="whitespace-pre-wrap break-words">{e.body}</p>
      {e.notes && <p className="whitespace-pre-wrap break-words text-muted">{e.notes}</p>}
      {e.new_priority && <p>{e.prior_priority ?? "Unclassified"} → {e.new_priority}{e.safety_review && " · Safety reviewed"}</p>}
      {role !== "student" && e.prior_error_code && <p className="text-xs text-red-800">Prior assessment failure · {e.prior_error_code}</p>}
      {e.photo_path && <a className="font-semibold text-burgundy underline" href={`/api/review-photos/${e.id}`}>View private supporting photo</a>}
    </li>)}</ol> : <p className="mt-2 text-sm text-muted">No review activity yet.</p>}
    {!!notifications?.data?.length && <section className="mt-4">
      <h3 className="font-semibold">Notifications</h3>
      <ul className="divide-y divide-line">{notifications.data.map(n => <li key={n.id} className="py-2 text-sm">
        {n.message} · {campusTime(n.created_at)}{!n.read_at && " · Unread"}
      </li>)}</ul>
      {notifications.data.some(n => !n.read_at) && <ReviewAction actionKey={randomUUID()} id={id} kind="mark_read" label="Mark notifications as read" />}
    </section>}
  </Card>;
}
