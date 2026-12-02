"use client";
import { useEffect } from "react";
import { studentRequestLink } from "@/lib/student-links";
export function LegacyRequestAnchor({ id }: { id: string }) {
  useEffect(() => {
    const section = ({ "#visits": "visits", "#maintenance-work": "progress", "#request-review": "review" } as const)[window.location.hash as "#visits" | "#maintenance-work" | "#request-review"];
    if (section) window.location.replace(studentRequestLink(id, section));
  }, [id]);
  return null;
}
