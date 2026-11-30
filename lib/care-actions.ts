import {
  activePlan,
  careItemSignature,
  findWarningSign,
  getDraftBlockers,
  latestAssessment,
  normalizeCareText,
  roleLabels,
  updateDiscrepancy,
  type AssessmentInput,
  type CareItem,
  type CarePlan,
  type CareState,
  type CheckInInput,
  type Discrepancy,
  type EscalationInput,
  type HandoverInput,
  type Language,
  type Role,
  type Settings,
  type SourceRef,
} from "./domain";

const familyRoles: Role[] = ["patient", "caregiver1", "caregiver2"];

export type Update = (current: CareState) => CareState;

export interface CareActions {
  setLanguage(participantId: Role, language: Language): void;
  setSetting<Key extends keyof Settings>(key: Key, value: Settings[Key]): void;
  openRevision(): void;
  updateDraftItem(item: CareItem): void;
  removeDraftItem(id: string): void;
  importSource(source: SourceRef, items: CareItem[], conflicts?: Discrepancy[]): void;
  removeSource(id: string): void;
  resolveDiscrepancy(id: string): void;
  publishDraft(): boolean;
  recordAssessment(assessment: AssessmentInput, expectedPlanVersion?: number): boolean;
  createHandover(handover: HandoverInput): void;
  acknowledgeHandover(id: string): void;
  removeHandover(id: string): void;
  addCheckIn(checkIn: CheckInInput): CareItem | undefined;
  addEscalation(escalation: EscalationInput): void;
  resolveEscalation(id: string, response: string): void;
  dismissReminder(id: string): void;
}

function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function log(state: CareState, actorId: Role, action: string, detail: string): CareState {
  return {
    ...state,
    audit: [{ id: createId(), actorId, action, detail, createdAt: new Date().toISOString() }, ...state.audit],
  };
}

function workingDraft(state: CareState): CarePlan {
  return state.draft ?? {
    version: state.plan.version + 1,
    status: "draft",
    items: state.plan.items,
    sourceRefs: state.plan.sourceRefs,
  };
}

function setWorkingDraft(state: CareState, draft: CarePlan): CareState {
  return { ...state, draft };
}

function recalculateParticipantStatus(state: CareState): CareState {
  if (!activePlan(state)) return state;
  const reviewableItems = state.plan.items.filter((item) => item.kind !== "duty");
  return {
    ...state,
    participants: state.participants.map((participant) => {
      if (participant.role === "clinician") return participant;
      const lastResults = reviewableItems.map((item) => latestAssessment(state.assessments, participant.id, item.id));
      let status = participant.status;
      if (lastResults.some((result) => result && (result.stale || result.status !== "understood"))) {
        status = "needs-review";
      } else if (lastResults.length && lastResults.every((result) => result?.status === "understood")) {
        status = "understood";
      } else {
        status = "pending";
      }
      return { ...participant, status };
    }),
  };
}

function reconcileCaregiverRecall(state: CareState, item: CareItem): Discrepancy[] {
  const id = `caregiver-recall-${item.id}`;
  const first = latestAssessment(state.assessments, "caregiver1", item.id);
  const second = latestAssessment(state.assessments, "caregiver2", item.id);
  const mismatch = first && second && !first.stale && !second.stale &&
    ((first.status === "understood" && second.status === "incorrect") ||
      (second.status === "understood" && first.status === "incorrect"));
  if (!mismatch && !state.discrepancies.some((entry) => entry.id === id)) return state.discrepancies;
  return updateDiscrepancy(state.discrepancies, {
    id,
    itemId: item.id,
    type: "misunderstanding",
    title: `Caregivers recalled ${item.title.toLowerCase()} differently`,
    description: "One caregiver recalled the approved instruction while the other gave a contradictory answer. Ask the caregiver to complete a new teach-back.",
    sources: item.sourceRefs,
    status: mismatch ? "open" : "resolved",
  });
}

function dismissIssuesForRemovedItems(state: CareState, items: CareItem[]): Discrepancy[] {
  return state.discrepancies.map((issue) =>
    issue.itemId && !items.some((item) => item.id === issue.itemId) ? { ...issue, status: "resolved" } : issue,
  );
}

function deriveDutyIssues(state: CareState, item: CareItem): CareState {
  const transfers = state.handovers.filter((handover) => handover.itemId === item.id);
  const acknowledged = transfers.some((handover) => handover.status === "acknowledged");
  const overlapping = new Set(transfers.map((handover) => handover.assigneeId)).size > 1;
  let discrepancies = updateDiscrepancy(state.discrepancies, {
    id: `duty-gap-${item.id}`,
    type: "duty-gap",
    title: `${item.title} is unassigned`,
    description: transfers.length ? "The proposed caregiver still needs to acknowledge responsibility." : "The family has yet to agree who will own this responsibility.",
    sources: item.sourceRefs,
    status: acknowledged ? "resolved" : "open",
    itemId: item.id,
  });
  const overlapId = `duty-overlap-${item.id}`;
  if (overlapping || discrepancies.some((entry) => entry.id === overlapId)) {
    discrepancies = updateDiscrepancy(discrepancies, {
      id: overlapId,
      type: "duty-overlap",
      title: `Overlapping responsibility for ${item.title.toLowerCase()}`,
      description: "Multiple caregivers are assigned. Agree on one owner and withdraw the extra assignment.",
      sources: item.sourceRefs,
      status: overlapping ? "open" : "resolved",
      itemId: item.id,
    });
  }
  return { ...state, discrepancies };
}

function importItems(state: CareState, source: SourceRef, candidates: CareItem[], conflicts: Discrepancy[]): CareState {
  const draft = workingDraft(state);
  const items = [...draft.items];
  let discrepancies = state.discrepancies;
  for (const candidate of candidates) {
    const index = items.findIndex((item) =>
      item.kind === candidate.kind && normalizeCareText(item.title) === normalizeCareText(candidate.title),
    );
    if (index === -1) {
      items.push(candidate);
      continue;
    }
    const existing = items[index];
    const conflictingFields = (["timing", "dosage", "date"] as const).filter((key) =>
      existing[key] && candidate[key] && normalizeCareText(existing[key]) !== normalizeCareText(candidate[key]),
    );
    const sourceRefs = [
      ...existing.sourceRefs,
      ...candidate.sourceRefs.filter((ref) => !existing.sourceRefs.some((entry) => entry.id === ref.id && entry.locator === ref.locator)),
    ];
    items[index] = { ...existing, sourceRefs };
    const currentWording = normalizeCareText(existing.instruction).replace(/[.!]+$/, "");
    const candidateWording = normalizeCareText(candidate.instruction).replace(/[.!]+$/, "");
    if (conflictingFields.length || currentWording !== candidateWording) {
      discrepancies = updateDiscrepancy(discrepancies, {
        id: `source-conflict-${existing.id}-${source.id}`,
        type: "source-conflict",
        title: `${existing.title} source conflict`,
        description: conflictingFields.length
          ? conflictingFields.map((key) => `${key}: “${existing[key]}” and “${candidate[key]}”`).join(". ")
          : "The wording differs across sources. Compare both instructions before approving the draft.",
        sources: sourceRefs,
        status: "open",
        itemId: existing.id,
      });
    }
  }
  for (const conflict of conflicts) {
    discrepancies = updateDiscrepancy(discrepancies, conflict);
  }
  const sourceRefs = [...draft.sourceRefs.filter((entry) => entry.id !== source.id), source];
  return { ...setWorkingDraft(state, { ...draft, items, sourceRefs }), discrepancies };
}

function publish(state: CareState): CareState {
  if (!state.draft || getDraftBlockers(state).length) return state;
  const revised = state.plan.status !== "draft";
  const plan: CarePlan = {
    ...state.draft,
    status: revised ? "updated" : "verified",
    approvedAt: new Date().toISOString(),
    approvedBy: "clinician",
  };
  const changedItems = new Set(
    plan.items.filter((item) => {
      const previous = state.plan.items.find((entry) => entry.id === item.id);
      return !previous || careItemSignature(previous) !== careItemSignature(item);
    }).map((item) => item.id),
  );
  const removedItems = new Set(
    state.plan.items.filter((item) => !plan.items.some((entry) => entry.id === item.id)).map((item) => item.id),
  );
  const assessments = state.assessments.map((assessment) =>
    changedItems.has(assessment.itemId) || removedItems.has(assessment.itemId) ? { ...assessment, stale: true } : assessment,
  );
  let discrepancies = dismissIssuesForRemovedItems(state, plan.items);
  const reminders = [...state.reminders].map((reminder) =>
    changedItems.has(reminder.itemId) || removedItems.has(reminder.itemId) ? { ...reminder, dismissed: true } : reminder,
  );
  for (const item of plan.items) {
    if (!changedItems.has(item.id)) continue;
    for (const participantId of familyRoles) {
      const assessment = latestAssessment(assessments, participantId, item.id);
      const requiresReassessment = item.kind !== "duty";
      reminders.unshift({
        id: createId(), participantId, itemId: item.id, version: plan.version, dismissed: false, requiresReassessment,
        message: `${item.title} changed in v${plan.version}.${requiresReassessment ? " Review the update and complete a new teach-back." : " Review the updated responsibility."}`,
      });
      if (assessment?.stale && requiresReassessment) {
        discrepancies = discrepancies.map((issue) =>
          issue.id === `recall-${participantId}-${item.id}` ? { ...issue, status: "resolved" } : issue,
        );
        discrepancies = updateDiscrepancy(discrepancies, {
          id: `outdated-${participantId}-${item.id}`,
          type: "outdated",
          title: `${item.title} needs reassessment`,
          description: `${roleLabels[participantId]} last answered against an earlier instruction. Plan v${plan.version} changes this item.`,
          sources: item.sourceRefs,
          status: "open",
          participantId,
          itemId: item.id,
        });
      }
    }
  }
  const handovers = state.handovers.filter((handover) => !removedItems.has(handover.itemId) && !changedItems.has(handover.itemId));
  let result = recalculateParticipantStatus({
    ...state, plan, versions: [plan, ...state.versions], draft: null, assessments, handovers, discrepancies, reminders,
  });
  for (const item of plan.items.filter((entry) => changedItems.has(entry.id))) {
    result = item.kind === "duty" ? deriveDutyIssues(result, item) : {
      ...result,
      discrepancies: reconcileCaregiverRecall(result, item),
    };
  }
  return log(result, "clinician", revised ? "Care plan updated" : "Care plan verified", `Approved and activated plan v${plan.version}.`);
}

export function createCareActions(role: Role, commit: (update: Update) => boolean): CareActions {
  return {
  setLanguage(participantId, language) {
    if (participantId !== role && role !== "clinician") return;
    commit((current) => ({
      ...current,
      participants: current.participants.map((participant) =>
        participant.id === participantId ? { ...participant, language } : participant,
      ),
    }));
  },
  setSetting(key, next) {
    commit((current) => ({ ...current, settings: { ...current.settings, [key]: next } }));
  },
  openRevision() {
    if (role !== "clinician") return;
    commit((current) => current.draft ? current : log(
      setWorkingDraft(current, workingDraft(current)), role, "Revision opened", `Editing draft v${current.plan.version + 1}.`,
    ));
  },
  updateDraftItem(item) {
    if (role !== "clinician") return;
    commit((current) => {
      const draft = workingDraft(current);
      const existing = draft.items.find((entry) => entry.id === item.id);
      const canonicalChanged = existing && (["kind", "instruction", "timing", "dosage", "date"] as const)
        .some((key) => item[key] !== existing[key]);
      const translationsUnchanged = JSON.stringify(existing?.translations) === JSON.stringify(item.translations);
      const next = {
        ...item,
        ...(canonicalChanged && translationsUnchanged ? { translations: undefined } : {}),
        ...(canonicalChanged && JSON.stringify(item.schedule) === JSON.stringify(existing?.schedule) ? { schedule: undefined } : {}),
      };
      const items = existing ? draft.items.map((entry) => entry.id === next.id ? next : entry) : [...draft.items, next];
      return log(setWorkingDraft(current, { ...draft, items }), role, "Draft instruction edited", item.title);
    });
  },
  removeDraftItem(id) {
    if (role !== "clinician") return;
    commit((current) => {
      const draft = workingDraft(current);
      const items = draft.items.filter((entry) => entry.id !== id);
      const discrepancies = current.discrepancies.map((entry) =>
        entry.type === "source-conflict" && entry.itemId === id ? { ...entry, status: "resolved" as const } : entry,
      );
      return log(
        { ...setWorkingDraft(current, { ...draft, items }), discrepancies },
        role, "Draft instruction removed", draft.items.find((entry) => entry.id === id)?.title ?? id,
      );
    });
  },
  importSource(source, items, conflicts = []) {
    if (role !== "clinician") return;
    commit((current) => current.settings.importConsent ? log(
      importItems(current, source, items, conflicts), role, "Synthetic source imported", source.label,
    ) : current);
  },
  removeSource(id) {
    if (role !== "clinician") return;
    commit((current) => {
      const draft = workingDraft(current);
      const source = draft.sourceRefs.find((entry) => entry.id === id);
      if (!source) return current;
      const sourceRefs = draft.sourceRefs.filter((entry) => entry.id !== id);
      const items = draft.items.map((entry) => ({
        ...entry, sourceRefs: entry.sourceRefs.filter((ref) => ref.id !== id),
      }));
      return log(setWorkingDraft(current, { ...draft, items, sourceRefs }), role, "Draft source removed", source.label);
    });
  },
  resolveDiscrepancy(id) {
    if (role !== "clinician") return;
    commit((current) => {
      const issue = current.discrepancies.find((entry) => entry.id === id && entry.type === "source-conflict" && entry.status === "open");
      if (!issue) return current;
      const discrepancies = updateDiscrepancy(current.discrepancies, { ...issue, status: "resolved" });
      return log({ ...current, discrepancies }, role, "Discrepancy resolved", issue.title);
    });
  },
  publishDraft() {
    return role === "clinician" && commit(publish);
  },
  recordAssessment(input, expectedPlanVersion) {
    if (role !== input.participantId && role !== "clinician") return false;
    return commit((current) => {
      const item = activePlan(current)?.items.find((entry) => entry.id === input.itemId);
      if (
        !item || !input.response.trim() ||
        (expectedPlanVersion !== undefined && current.plan.version !== expectedPlanVersion)
      ) return current;
      const assessment = {
        ...input, id: createId(), version: current.plan.version, createdAt: new Date().toISOString(),
    };
      const understood = input.status === "understood";
      const issueId = `recall-${input.participantId}-${input.itemId}`;
      let discrepancies = current.discrepancies.map((entry) =>
        entry.id === `outdated-${input.participantId}-${input.itemId}` ? { ...entry, status: "resolved" as const } : entry,
      );
      if (!understood || discrepancies.some((entry) => entry.id === issueId)) {
        const participant = current.participants.find((entry) => entry.id === input.participantId);
        discrepancies = updateDiscrepancy(discrepancies, {
          id: issueId, type: "misunderstanding", participantId: input.participantId, itemId: input.itemId,
          title: `${participant?.name ?? roleLabels[input.participantId]} · ${item.title}`,
          description: input.feedback, sources: item.sourceRefs, status: understood ? "resolved" : "open",
        });
      }
      const reminders = understood ? current.reminders.map((entry) =>
        entry.participantId === input.participantId && entry.itemId === input.itemId ? { ...entry, dismissed: true } : entry,
      ) : current.reminders;
      const next = {
        ...current,
        assessments: [assessment, ...current.assessments],
        discrepancies,
        reminders,
      };
      return log(recalculateParticipantStatus({
        ...next,
        discrepancies: reconcileCaregiverRecall(next, item),
      }), role, "Teach-back assessed", `${item.title}: ${input.status}.`);
    });
  },
  createHandover(input) {
    if (!input.text.trim() || !["caregiver1", "caregiver2"].includes(input.assigneeId)) return;
    commit((current) => {
      const item = activePlan(current)?.items.find((entry) => entry.id === input.itemId && entry.kind === "duty");
      if (!item) return current;
      if (current.handovers.some((entry) => entry.itemId === item.id && entry.assigneeId === input.assigneeId)) {
        return current;
      }
      const handovers = [{
        ...input, id: createId(), authorId: role, status: "pending" as const, createdAt: new Date().toISOString(),
      }, ...current.handovers];
      return log(deriveDutyIssues({ ...current, handovers }, item), role, "Handover proposed", item.title);
    });
  },
  acknowledgeHandover(id) {
    commit((current) => {
      const handover = current.handovers.find((entry) =>
        entry.id === id && entry.status === "pending" && entry.assigneeId === role,
      );
      const item = activePlan(current)?.items.find((entry) => entry.id === handover?.itemId);
      if (!item) return current;
      const handovers = current.handovers.map((entry) => entry.id === id ? { ...entry, status: "acknowledged" as const } : entry);
      return log(deriveDutyIssues({ ...current, handovers }, item), role, "Handover acknowledged", item.title);
    });
  },
  removeHandover(id) {
    commit((current) => {
      const handover = current.handovers.find((entry) =>
        entry.id === id && (entry.authorId === role || entry.assigneeId === role || role === "clinician"),
      );
      const item = activePlan(current)?.items.find((entry) => entry.id === handover?.itemId);
      if (!item) return current;
      const handovers = current.handovers.filter((entry) => entry.id !== id);
      return log(deriveDutyIssues({ ...current, handovers }, item), role, "Handover withdrawn", item.title);
    });
  },
  addCheckIn(input) {
    let warning: CareItem | undefined;
    if (!input.text.trim()) return warning;
    commit((current) => {
      const plan = activePlan(current);
      warning = plan ? findWarningSign(plan.items, input.text) : undefined;
      const participantId = role === "clinician" ? input.participantId ?? role : role;
      const createdAt = new Date().toISOString();
      const checkIns = [{
        id: createId(), text: input.text.trim(), participantId, warningItemId: warning?.id, createdAt,
      }, ...current.checkIns];
      const escalations = warning ? [{
        id: createId(), participantId, question: `Warning sign reported: ${warning.title}`, context: input.text.trim(),
        itemId: warning.id, urgent: true, status: "open" as const, createdAt, version: current.plan.version,
      }, ...current.escalations] : current.escalations;
      return log({ ...current, checkIns, escalations }, role, "Recovery check-in", warning?.title ?? "Check-in saved.");
    });
    return warning;
  },
  addEscalation(input) {
    if (!input.question.trim() || (input.participantId !== role && role !== "clinician")) return;
    commit((current) => log({
      ...current,
      escalations: [{
        ...input, id: createId(), status: "open", version: current.plan.version, createdAt: new Date().toISOString(),
      }, ...current.escalations],
    }, role, "Clinician escalation queued", input.itemId ?? "General care question"));
  },
  resolveEscalation(id, response) {
    if (role !== "clinician" || !response.trim()) return;
    commit((current) => log({
      ...current,
      escalations: current.escalations.map((entry) =>
        entry.id === id ? { ...entry, status: "resolved", response: response.trim() } : entry,
      ),
    }, role, "Clinician escalation resolved", id));
  },
  dismissReminder(id) {
    commit((current) => ({
      ...current,
      reminders: current.reminders.map((entry) =>
        entry.id === id && entry.participantId === role ? { ...entry, dismissed: true } : entry,
      ),
    }));
  },
  };
}
