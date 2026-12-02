import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { sessionClient } from "@/lib/supabase";

export async function staffSession() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) {
    return { state: "unconfigured" } as const;
  }
  const client = await sessionClient();
  const { data: { user }, error } = await client.auth.getUser();
  if (!user && error && error.name !== "AuthSessionMissingError") console.error("Staff auth", error.name, error.status, error.code);
  if (!user) return { state: error && error.name !== "AuthSessionMissingError" ? "unavailable" : "anonymous" } as const;

  const membership = await client.from("memberships").select("role").eq("user_id", user.id).maybeSingle();
  if (membership.error) {
    console.error("Staff membership lookup failed", membership.error.code);
    return { state: "unavailable" } as const;
  }
  const role = membership.data?.role;
  if (role !== "gm" && role !== "reviewer") return { state: "forbidden" } as const;
  return { state: "authorized", client, role, user } as const;
}

export const requireStaff = cache(async () => {
  const session = await staffSession();
  if (session.state === "unavailable") throw new Error("Staff access could not be verified.");
  if (session.state !== "authorized") redirect("/");
  return session;
});
