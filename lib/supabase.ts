import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export async function sessionClient() {
  const jar = await cookies();
  return createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        for (const { name, value, options } of values) {
          try {
            jar.set(name, value, { ...options, sameSite: "lax", httpOnly: true, secure: process.env.MAINTSI_SECURE_COOKIES === "true" || options.secure });
          } catch {
            // Server Components can read cookies. Route handlers can persist them.
          }
        }
      },
    },
  });
}

export function storageAdmin(global?: { fetch: typeof fetch }) {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    global,
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!origin && !!host && [`https://${host}`, `http://${host}`].includes(origin);
}
