"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui";

export function AcknowledgeButton({ id }: { id: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "pending" | "saved" | "error">("idle");

  async function acknowledge() {
    setState("pending");
    try {
      const response = await fetch(`/api/gm/requests/${id}/acknowledge`, { method: "POST" });
      if (!response.ok) throw new Error();
      setState("saved");
      router.refresh();
    } catch {
      setState("error");
    }
  }

  return <div>
    <Button onClick={acknowledge} disabled={state === "pending" || state === "saved"}>
      {state === "pending" ? <LoaderCircle size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />}
      {state === "pending" ? "Acknowledging…" : state === "saved" ? "Acknowledged" : "Acknowledge Request"}
    </Button>
    {state === "error" && <p role="alert" className="mt-2 text-sm text-red-800">Could not confirm acknowledgment. Try again.</p>}
  </div>;
}
