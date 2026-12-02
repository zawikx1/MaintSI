"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { staffLegacyTarget } from "@/lib/staff-links";
export function StaffLegacyRequest({ id }: { id: string }) {
  const router = useRouter();
  useEffect(() => {
    const move = () => { const target = staffLegacyTarget(id, window.location.hash); if (target) router.replace(target); };
    move(); window.addEventListener("hashchange", move);
    return () => window.removeEventListener("hashchange", move);
  }, [id, router]);
  return null;
}
export function StaffLegacyDashboard() {
  const router = useRouter();
  useEffect(() => {
    const move = () => { const hash = window.location.hash; if (hash === "#queue") router.replace("/gm/requests"); if (hash === "#review") router.replace("/gm/review"); if (hash === "#emergency-alerts") router.replace("/gm/emergencies"); };
    move(); window.addEventListener("hashchange", move);
    return () => window.removeEventListener("hashchange", move);
  }, [router]);
  return null;
}
