import { randomBytes } from "node:crypto";
import { z } from "zod";
import { pilotEnabled } from "@/lib/pilot-mode";
import { getMembership, pilotDatabase, pilotIdentity, pilotResponse, sameOrigin, tokenHash } from "@/lib/pilot-server";

const input = z.object({ email: z.email().max(254), role: z.enum(["patient", "caregiver1", "caregiver2"]) });

export async function POST(request: Request) {
  if (!pilotEnabled) return pilotResponse({ error: "Pilot mode is off." }, 404);
  if (!sameOrigin(request)) return pilotResponse({ error: "Cross-origin requests are unavailable." }, 403);
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return pilotResponse({ error: "Enter a valid email and care team role." }, 400);
  try {
    const user = await pilotIdentity();
    if (!user) return pilotResponse({ error: "Sign in to create invitations." }, 401);
    const db = pilotDatabase();
    const member = await getMembership(db, user.id);
    if (member?.role !== "clinician") return pilotResponse({ error: "Only the clinician can invite care team members." }, 403);
    const { data: existing, error: lookupError } = await db.from("care_memberships").select("user_id")
      .eq("workspace_id", member.workspace_id).eq("role", parsed.data.role).maybeSingle();
    if (lookupError) throw lookupError;
    if (existing) return pilotResponse({ error: "That role already has an assigned account." }, 409);
    const token = randomBytes(32).toString("hex");
    const { error } = await db.from("care_invitations").insert({
      token_hash: tokenHash(token), workspace_id: member.workspace_id, role: parsed.data.role, email: parsed.data.email.toLowerCase(),
    });
    if (error) throw error;
    return pilotResponse({ path: `/#join=${token}` });
  } catch {
    return pilotResponse({ error: "The invitation could not be created." }, 503);
  }
}
