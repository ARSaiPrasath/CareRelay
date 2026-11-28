import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { CareState, Role } from "./domain";

export function pilotConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !publishable || !secret) throw new Error("Pilot configuration is incomplete.");
  return { url, publishable, secret };
}

export async function pilotAuth() {
  const { url, publishable } = pilotConfig();
  const jar = await cookies();
  return createServerClient(url, publishable, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (entries) => entries.forEach(({ name, value, options }) => {
        jar.set(name, value, { ...options, httpOnly: true, sameSite: "lax", secure: Boolean(process.env.VERCEL) });
      }),
    },
  });
}

export function pilotDatabase() {
  const { url, secret } = pilotConfig();
  return createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false } });
}

export function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function pilotIdentity() {
  const auth = await pilotAuth();
  const { data: { user }, error } = await auth.auth.getUser();
  return !error && user?.email_confirmed_at && user.email ? user : null;
}

export async function getMembership(db: ReturnType<typeof pilotDatabase>, userId: string) {
  const { data, error } = await db.from("care_memberships").select("workspace_id,role").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data as { workspace_id: string; role: Role } | null;
}

export function projectWorkspace(state: CareState, role: Role): CareState {
  if (role === "clinician") return state;
  const stripSource = <T extends { sourceRefs: unknown[] }>(item: T): T => ({ ...item, sourceRefs: [] });
  return {
    ...state,
    draft: null,
    versions: [],
    plan: { ...state.plan, sourceRefs: [], items: state.plan.status === "draft" ? [] : state.plan.items.map(stripSource) },
    audit: [],
    escalations: state.escalations.filter((entry) => entry.participantId === role),
    reminders: state.reminders.filter((entry) => entry.participantId === role),
    discrepancies: state.discrepancies.filter((entry) => entry.type !== "source-conflict")
      .map((entry) => ({ ...entry, sources: [] })),
  };
}

export function pilotResponse(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  // Next.js can normalize its internal request URL to localhost after accepting the request.
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? url.host;
  const protocol = request.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  return (protocol === "http" || protocol === "https") && origin === `${protocol}://${host}`;
}

export async function authorizeProviderCall(request: Request, feature: "voice" | "extract") {
  if (!sameOrigin(request)) return pilotResponse({ error: "Cross-origin requests are unavailable." }, 403);
  try {
    const user = await pilotIdentity();
    if (!user) return pilotResponse({ error: "Sign in to use this service." }, 401);
    const db = pilotDatabase();
    const member = await getMembership(db, user.id);
    if (!member || (feature === "extract" && member.role !== "clinician")) {
      return pilotResponse({ error: "This account cannot use this service." }, 403);
    }
    const { data, error } = await db.rpc("care_reserve_provider_request", { actor: user.id, requested_feature: feature });
    if (error) throw error;
    return data ? null : pilotResponse({ error: "Daily pilot limit reached." }, 429);
  } catch {
    return pilotResponse({ error: "Could not verify access to this service." }, 503);
  }
}
