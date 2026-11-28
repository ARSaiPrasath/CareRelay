import { z } from "zod";
import { createEmptyState } from "@/lib/domain";
import { pilotEnabled } from "@/lib/pilot-mode";
import { getMembership, pilotAuth, pilotDatabase, pilotResponse, sameOrigin, tokenHash } from "@/lib/pilot-server";

const input = z.object({
  email: z.string().trim().pipe(z.email().max(254)), password: z.string().min(1).max(1024),
  invite: z.string().regex(/^[\da-f]{64}$/).optional(),
});

export async function POST(request: Request) {
  if (!pilotEnabled) return pilotResponse({ error: "Pilot mode is off." }, 404);
  if (!sameOrigin(request)) return pilotResponse({ error: "Cross-origin requests are unavailable." }, 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return pilotResponse({ error: "Enter a valid email and password." }, 400);
  try {
    const auth = await pilotAuth();
    const { data, error } = await auth.auth.signInWithPassword({ email: parsed.data.email, password: parsed.data.password });
    if (error?.code === "invalid_credentials") {
      return pilotResponse({ error: "Supabase rejected the email or password. Use the password set for this pilot user in Supabase Authentication." }, 401);
    }
    if (error?.status === 429) {
      return pilotResponse({ error: "Supabase is limiting sign-in attempts. Wait a few minutes and try again." }, 429);
    }
    if (error && error.code !== "email_not_confirmed") {
      console.warn("CareRelay Supabase sign-in failed", { code: error.code, status: error.status });
      return pilotResponse({ error: "Supabase could not complete sign-in. Check the pilot Auth configuration and try again." }, 503);
    }
    const email = data.user?.email;
    if (error || !data.user?.email_confirmed_at || !email) {
      return pilotResponse({ error: "Confirm the pilot account’s email in Supabase Authentication before signing in." }, 401);
    }
    const db = pilotDatabase();
    const user = data.user;
    if (!await getMembership(db, user.id)) {
      if (parsed.data.invite) {
        const { data: accepted, error: acceptError } = await db.rpc("care_accept_invitation", {
          actor: user.id, verified_email: email, invite_hash: tokenHash(parsed.data.invite),
        });
        if (acceptError) throw acceptError;
        if (!accepted) return pilotResponse({ error: "The invitation expired, was used, or belongs to a different email address." }, 403);
      } else if (email.toLowerCase() === process.env.CARERELAY_BOOTSTRAP_CLINICIAN_EMAIL?.trim().toLowerCase()) {
        const { error: creationError } = await db.rpc("care_create_workspace", { actor: user.id, initial_state: createEmptyState() });
        if (creationError && !await getMembership(db, user.id)) throw creationError;
      } else {
        return pilotResponse({ error: "Open the invitation link for this account to join the pilot." }, 403);
      }
    }
    return pilotResponse({ ok: true });
  } catch {
    return pilotResponse({ error: "Pilot sign-in is temporarily unavailable." }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!pilotEnabled) return pilotResponse({ error: "Pilot mode is off." }, 404);
  if (!sameOrigin(request)) return pilotResponse({ error: "Cross-origin requests are unavailable." }, 403);
  try {
    const auth = await pilotAuth();
    const { error } = await auth.auth.signOut({ scope: "local" });
    if (error) throw error;
    return pilotResponse({ ok: true });
  } catch {
    return pilotResponse({ error: "Could not sign out. Try again." }, 503);
  }
}
