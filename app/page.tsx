import { AuthPage } from "@/components/auth-page";
import { SiteHeader } from "@/components/site-header";
import { Card } from "@/components/ui";
import { redirect } from "next/navigation";
import { sessionClient } from "@/lib/supabase";
export const dynamic = "force-dynamic";
export default async function Home({ searchParams }: { searchParams: Promise<{ auth?: string; page?: string }> }) {
  const params = await searchParams;
  const configured = !!(process.env.SUPABASE_URL && process.env.SUPABASE_PUBLISHABLE_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!configured) return <><SiteHeader signedIn={false} /><main id="main-content" className="mx-auto max-w-lg p-6"><Card><h1 className="text-2xl font-bold">MaintSI setup</h1><p className="mt-2 text-muted">Connect the pilot Supabase project to enable sign-in and submissions.</p></Card></main></>;
  const client = await sessionClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return <AuthPage invalid={params.auth === "invalid"} />;
  const member = await client.from("memberships").select("role").eq("user_id", user.id).maybeSingle();
  if (params.auth === "logout") return <><SiteHeader signedIn /><main id="main-content" className="mx-auto max-w-lg p-6"><Card><h1 className="text-xl font-bold">Sign-out failed</h1><p role="alert" className="mt-2">Please try signing out again.</p><a href="/" className="mt-4 inline-block underline">Return to my workspace</a></Card></main></>;
  if (member.data?.role === "gm" || member.data?.role === "reviewer") redirect("/gm");
  if (member.data?.role === "student") redirect(params.page ? `/student/requests?page=${Math.max(1, Number.parseInt(params.page, 10) || 1)}` : "/student");
  return <><SiteHeader signedIn /><main id="main-content" className="mx-auto max-w-lg p-6"><Card><h1 className="text-2xl font-bold">Pilot access</h1><p className="mt-2 text-muted">{member.error ? "Account access could not be verified. Reload to try again." : "Your account needs a pilot membership. Contact your pilot administrator."}</p></Card></main></>;
}
