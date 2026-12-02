export const staffSections = ["overview", "review", "safety", "visits", "progress", "history"] as const;
export type StaffSection = (typeof staffSections)[number];
export function staffRequestLink(id: string, section: StaffSection = "overview") {
  return section === "overview" ? `/gm/${id}` : `/gm/${id}/${section}`;
}
export function staffLegacyTarget(id: string, hash: string) {
  if (hash === "#visits") return staffRequestLink(id, "visits");
  if (hash === "#maintenance-work") return staffRequestLink(id, "progress");
  if (hash === "#request-review") return staffRequestLink(id, "review");
  if (/^#emergency-[0-9a-f-]+$/i.test(hash)) return `${staffRequestLink(id, "safety")}${hash}`;
  return null;
}
export function legacyStaffDashboard(params: Record<string, string | string[] | undefined>) {
  const alertKeys = ["alertState", "alertBuilding", "alertDate", "alertLevel", "alertPage"];
  const queueKeys = ["q", "priority", "status", "building", "date", "ack", "page", "reviewPage"];
  const alerts = alertKeys.some(key => typeof params[key] === "string");
  const queue = queueKeys.some(key => typeof params[key] === "string");
  if (!alerts && !queue) return null;
  const query = new URLSearchParams();
  for (const key of alerts ? alertKeys : queueKeys) {
    if (typeof params[key] === "string") query.set(key === "reviewPage" ? "page" : key, params[key]);
  }
  return `${alerts ? "/gm/emergencies" : params.reviewPage ? "/gm/review" : "/gm/requests"}?${query}`;
}
