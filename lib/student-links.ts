export const studentSections = ["overview", "visits", "progress", "review", "history"] as const;
export type StudentSection = (typeof studentSections)[number];
export function studentRequestLink(id: string, section: StudentSection = "overview") {
  return `/requests/${id}${section === "overview" ? "" : `/${section}`}`;
}
export function studentUpdateLink(update: { request_id: string; category: "review" | "visit" | "work" }) {
  return studentRequestLink(update.request_id, update.category === "review" ? "review" : update.category === "work" ? "progress" : "visits");
}
