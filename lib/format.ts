export function campusTime(timestamp: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Casablanca",
  }).format(new Date(timestamp));
}
