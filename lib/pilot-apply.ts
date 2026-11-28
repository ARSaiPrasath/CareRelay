import { assessResponse } from "./assessment";
import { createCareActions } from "./care-actions";
import { activePlan, findWarningSign, type CareItem, type CareState, type Role } from "./domain";
import type { PilotCommand } from "./pilot-commands";
import { voiceCopy } from "./voice-copy";

const clinicianOnly = new Set([
  "openRevision", "updateDraftItem", "removeDraftItem", "importSource", "removeSource",
  "resolveDiscrepancy", "publishDraft", "resolveEscalation",
]);

export function allowedPilotCommand(role: Role, command: PilotCommand): boolean {
  if (clinicianOnly.has(command.action)) return role === "clinician";
  if (command.action === "setLanguage") return command.args[0] === role;
  if (command.action === "recordAssessment") return role !== "clinician";
  return true;
}

export function applyPilotCommand(original: CareState, role: Role, command: PilotCommand) {
  let state = original;
  let warning: CareItem | undefined;
  const actions = createCareActions(role, (update) => {
    const next = update(state);
    if (next === state) return false;
    state = next;
    return true;
  });
  if (!allowedPilotCommand(role, command)) return { state, warning };
  switch (command.action) {
    case "setLanguage": actions.setLanguage(...command.args); break;
    case "openRevision": actions.openRevision(); break;
    case "updateDraftItem": actions.updateDraftItem(...command.args); break;
    case "removeDraftItem": actions.removeDraftItem(...command.args); break;
    case "importSource": {
      actions.setSetting("importConsent", true);
      actions.importSource(command.args[0], command.args[1]);
      state = { ...state, settings: original.settings };
      break;
    }
    case "removeSource": actions.removeSource(...command.args); break;
    case "resolveDiscrepancy": actions.resolveDiscrepancy(...command.args); break;
    case "publishDraft": actions.publishDraft(); break;
    case "recordAssessment": {
      const [answer, version] = command.args;
      const item = activePlan(state)?.items.find((entry) => entry.id === answer.itemId);
      if (!item || state.plan.version !== version) break;
      const language = state.participants.find((person) => person.id === role)?.language ?? "en";
      const score = assessResponse(item, answer.response, language);
      const copy = voiceCopy[language];
      const feedback = [copy.status[score.status], score.details.map((key) => copy.details[key]).join(", ")].filter(Boolean).join(" ");
      actions.recordAssessment({ ...answer, participantId: role, status: score.status, feedback }, version);
      break;
    }
    case "createHandover": actions.createHandover(...command.args); break;
    case "acknowledgeHandover": actions.acknowledgeHandover(...command.args); break;
    case "removeHandover": actions.removeHandover(...command.args); break;
    case "addCheckIn": warning = actions.addCheckIn({ text: command.args[0].text, participantId: role === "clinician" ? "patient" : role }); break;
    case "addEscalation": {
      const input = command.args[0];
      const sign = findWarningSign(activePlan(state)?.items ?? [], input.question);
      actions.addEscalation({ ...input, participantId: role, itemId: sign?.id ?? input.itemId, urgent: Boolean(sign) });
      break;
    }
    case "resolveEscalation": actions.resolveEscalation(...command.args); break;
    case "dismissReminder": actions.dismissReminder(...command.args); break;
  }
  return { state, warning };
}
