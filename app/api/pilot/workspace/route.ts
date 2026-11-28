import type { CareState } from "@/lib/domain";
import { allowedPilotCommand, applyPilotCommand } from "@/lib/pilot-apply";
import { pilotCommand } from "@/lib/pilot-commands";
import { pilotEnabled } from "@/lib/pilot-mode";
import { getMembership, pilotDatabase, pilotIdentity, pilotResponse, projectWorkspace, sameOrigin } from "@/lib/pilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function workspaceAccess() {
  const user = await pilotIdentity();
  if (!user) return pilotResponse({ error: "Sign in to open the care workspace." }, 401);
  const db = pilotDatabase();
  const member = await getMembership(db, user.id);
  if (!member) return pilotResponse({ error: "This account needs a care team invitation." }, 403);
  const { data: row, error } = await db.from("care_workspaces").select("state,revision").eq("id", member.workspace_id).single();
  if (error) throw error;
  return { db, member, user, state: row.state as CareState, revision: Number(row.revision) };
}

export async function GET() {
  if (!pilotEnabled) return pilotResponse({ error: "Pilot mode is off." }, 404);
  try {
    const access = await workspaceAccess();
    if (access instanceof Response) return access;
    return pilotResponse({ state: projectWorkspace(access.state, access.member.role), role: access.member.role, revision: access.revision });
  } catch {
    return pilotResponse({ error: "The shared workspace is unavailable." }, 503);
  }
}

export async function POST(request: Request) {
  if (!pilotEnabled) return pilotResponse({ error: "Pilot mode is off." }, 404);
  if (!sameOrigin(request)) return pilotResponse({ error: "Cross-origin requests are unavailable." }, 403);
  if (Number(request.headers.get("content-length")) > 900_000) return pilotResponse({ error: "Request is too large." }, 413);
  try {
    const access = await workspaceAccess();
    if (access instanceof Response) return access;
    const raw = await request.text();
    if (raw.length > 900_000) return pilotResponse({ error: "Request is too large." }, 413);
    let body: { command?: unknown; revision?: number };
    try { body = JSON.parse(raw); } catch { return pilotResponse({ error: "Malformed request." }, 400); }
    const parsed = pilotCommand.safeParse(body?.command);
    if (!parsed.success || !Number.isSafeInteger(body?.revision)) return pilotResponse({ error: "Invalid care action." }, 400);
    if (!allowedPilotCommand(access.member.role, parsed.data)) return pilotResponse({ error: "This account cannot perform that action." }, 403);
    if (body.revision !== access.revision) return pilotResponse({ error: "The workspace changed. Review the latest version and try again." }, 409);
    const result = applyPilotCommand(access.state, access.member.role, parsed.data);
    if (result.state === access.state) return pilotResponse({ error: "The action no longer applies to this workspace." }, 409);
    const { data: saved, error } = await access.db.rpc("care_commit_workspace", {
      actor: access.user.id,
      target: access.member.workspace_id,
      expected_revision: access.revision,
      expected_role: access.member.role,
      next_state: result.state,
    });
    if (error) throw error;
    if (!saved) return pilotResponse({ error: "The workspace changed. Review the latest version and try again." }, 409);
    return pilotResponse({
      state: projectWorkspace(result.state, access.member.role), role: access.member.role, revision: access.revision + 1,
      warning: result.warning ? { ...result.warning, sourceRefs: [] } : undefined,
    });
  } catch {
    return pilotResponse({ error: "The shared workspace could not save this change." }, 503);
  }
}
