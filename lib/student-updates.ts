import type { StudentUpdate } from "@/lib/student";
export type UpdateCursor = { at: string; id: string; source: "review" | "visit" };
export function updateSource(row: StudentUpdate) { return row.category === "review" ? "review" as const : "visit" as const; }
export function sortStudentUpdates(rows: StudentUpdate[]) {
  return [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || updateSource(b).localeCompare(updateSource(a)) || b.id.localeCompare(a.id));
}
export function encodeUpdateCursor(row: StudentUpdate) {
  return Buffer.from(JSON.stringify({ at: row.created_at, id: row.id, source: updateSource(row) })).toString("base64url");
}
export function readUpdateCursor(value?: string): UpdateCursor | null {
  if (!value || value.length > 400) return null;
  try {
    const c = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (typeof c.at !== "string" || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|\+00:00)$/.test(c.at) || !Number.isFinite(Date.parse(c.at)) ||
        typeof c.id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(c.id) || !["review", "visit"].includes(c.source)) return null;
    return { at: c.at, id: c.id, source: c.source };
  } catch { return null; }
}
