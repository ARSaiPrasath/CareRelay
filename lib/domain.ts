export type Role = "clinician" | "patient" | "caregiver1" | "caregiver2";
export type Language = "en" | "ta" | "hi" | "hinglish";
export type CareKind = "medication" | "appointment" | "precaution" | "warning" | "duty";
export type SourceKind = "discharge" | "transcript" | "clinician";

export interface SourceRef {
  id: string;
  label: string;
  kind: SourceKind;
  quote: string;
  locator?: string;
}

export interface CareItem {
  id: string;
  kind: CareKind;
  title: string;
  instruction: string;
  detail?: string;
  timing?: string;
  dosage?: string;
  date?: string;
  keywords?: string[];
  sourceRefs: SourceRef[];
  review?: "missing" | "uncertain";
  translations?: Partial<Record<Language, string>>;
  schedule?: {
    dayparts?: ("morning" | "afternoon" | "evening" | "night")[];
    meal?: "before-food" | "after-food" | "with-food";
    pillCount?: number;
  };
}

export interface CarePlan {
  version: number;
  status: "draft" | "verified" | "updated";
  items: CareItem[];
  sourceRefs: SourceRef[];
  approvedAt?: string;
  approvedBy?: Role;
}

export interface Participant {
  id: Role;
  name: string;
  role: Role;
  language: Language;
  status: "pending" | "needs-review" | "understood";
}

export type DiscrepancyType =
  | "source-conflict"
  | "misunderstanding"
  | "outdated"
  | "duty-gap"
  | "duty-overlap";

export interface Discrepancy {
  id: string;
  type: DiscrepancyType;
  title: string;
  description: string;
  sources: SourceRef[];
  status: "open" | "resolved";
  participantId?: Role;
  itemId?: string;
}

export interface AssessmentInput {
  participantId: Role;
  itemId: string;
  response: string;
  status: "understood" | "incorrect" | "incomplete" | "uncertain";
  feedback: string;
  transcriptionConfidence?: number;
}

export interface Assessment extends AssessmentInput {
  id: string;
  version: number;
  createdAt: string;
  stale?: boolean;
}

export interface HandoverInput {
  text: string;
  itemId: string;
  assigneeId: Role;
}

export interface Handover extends HandoverInput {
  id: string;
  authorId: Role;
  status: "pending" | "acknowledged";
  createdAt: string;
}

export interface CheckInInput {
  text: string;
  participantId?: Role;
}

export interface CheckIn {
  id: string;
  text: string;
  participantId: Role;
  warningItemId?: string;
  createdAt: string;
}

export interface EscalationInput {
  participantId: Role;
  question: string;
  context: string;
  itemId?: string;
  urgent?: boolean;
}

export interface EscalationItem extends EscalationInput {
  id: string;
  status: "open" | "resolved";
  createdAt: string;
  response?: string;
  version: number;
}

export interface AuditLog {
  id: string;
  actorId: Role;
  action: string;
  detail: string;
  createdAt: string;
}

export interface Reminder {
  id: string;
  participantId: Role;
  itemId: string;
  message: string;
  version: number;
  dismissed: boolean;
  requiresReassessment?: boolean;
}

export interface Settings {
  recordingConsent: boolean;
  importConsent: boolean;
  contextAwareness: boolean;
  voiceProvider: "browser" | "flow" | "wispr-api";
  playbackSpeed: 0.8 | 1;
}

export interface CareState {
  plan: CarePlan;
  draft: CarePlan | null;
  versions: CarePlan[];
  participants: Participant[];
  discrepancies: Discrepancy[];
  assessments: Assessment[];
  handovers: Handover[];
  checkIns: CheckIn[];
  escalations: EscalationItem[];
  audit: AuditLog[];
  reminders: Reminder[];
  settings: Settings;
}

export const roleLabels: Record<Role, string> = {
  clinician: "Clinician",
  patient: "Patient",
  caregiver1: "Caregiver 1",
  caregiver2: "Caregiver 2",
};

export const languageLabels: Record<Language, string> = {
  en: "English",
  ta: "தமிழ்",
  hi: "हिन्दी",
  hinglish: "Hinglish",
};

export const defaultSettings: Settings = {
  recordingConsent: false,
  importConsent: false,
  contextAwareness: false,
  voiceProvider: "flow",
  playbackSpeed: 1,
};

export function createEmptyState(): CareState {
  const plan: CarePlan = { version: 1, status: "draft", items: [], sourceRefs: [] };
  return {
    plan,
    draft: plan,
    versions: [],
    participants: (Object.keys(roleLabels) as Role[]).map((role) => ({
      id: role, name: roleLabels[role], role, language: "en", status: "pending",
    })),
    discrepancies: [],
    assessments: [],
    handovers: [],
    checkIns: [],
    escalations: [],
    audit: [],
    reminders: [],
    settings: { ...defaultSettings },
  };
}

export function activePlan(state: CareState): CarePlan | null {
  return state.plan.status === "draft" ? null : state.plan;
}

export function latestAssessment(assessments: Assessment[], participantId: Role, itemId: string): Assessment | undefined {
  return assessments.find((entry) => entry.participantId === participantId && entry.itemId === itemId);
}

export function participantRecallStatus(state: CareState, participantId: Role): "Reassessment due" | "Needs clarification" | "Recall confirmed" | "Awaiting care check" {
  const items = activePlan(state)?.items ?? [];
  const results = items.map(item => latestAssessment(state.assessments, participantId, item.id));
  if (results.some(result => result?.stale) || state.reminders.some(reminder =>
    reminder.participantId === participantId && reminder.requiresReassessment && items.some(item => item.id === reminder.itemId) &&
    !results.some(result => result?.itemId === reminder.itemId && !result.stale && result.status === "understood"),
  )) return "Reassessment due";
  if (results.some(result => result && result.status !== "understood")) return "Needs clarification";
  return results.some(result => result?.status === "understood") ? "Recall confirmed" : "Awaiting care check";
}

export function formatCareDate(date?: string): string {
  if (!date) return "";
  const calendarDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00Z`) : new Date(date);
  if (Number.isNaN(calendarDate.getTime())) return date;
  return new Intl.DateTimeFormat("en", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  }).format(calendarDate);
}

export function normalizeCareText(text: string): string {
  return text.normalize("NFKC").toLocaleLowerCase("en").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

export function findWarningSign(items: CareItem[], text: string): CareItem | undefined {
  const normalized = normalizeCareText(text);
  const clauses = normalized.split(/[.!?,;।]+|\bbut\b|\bhowever\b|ஆனால்/gu);
  return items.find((item) => {
    if (item.kind !== "warning") return false;
    return [item.title, ...(item.keywords ?? [])].some((keyword) => {
      const phrase = normalizeCareText(keyword);
      if (!phrase) return false;
      const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      for (const clause of clauses) {
        const mentions = clause.matchAll(new RegExp(`(?<![\\p{L}\\p{M}])${escaped}(?![\\p{L}\\p{M}])`, "gu"));
        for (const mention of mentions) {
          const prefix = clause.slice(0, mention.index);
          const suffix = clause.slice((mention.index ?? 0) + phrase.length);
          const negativeBefore = /\b(?:no|without|denies|not|do not have|don't have|not having|not feeling)\s+(?:(?:any|a|high|severe|very|really)\s+)*$/.test(prefix);
          const negativeAfter = /^\s*(?:இல்லை|இல்ல|கிடையாது|வரவில்லை|வரல|not present|is absent)(?![\p{L}\p{M}])/u.test(suffix);
          if (!negativeBefore && !negativeAfter) return true;
        }
      }
      return false;
    });
  });
}

export function getDraftBlockers(state: CareState): string[] {
  const draft = state.draft;
  if (!draft) return ["Open a draft before publishing."];
  const blockers: string[] = [];
  if (!draft.items.length) blockers.push("Add at least one care instruction.");
  for (const item of draft.items) {
    if (
      item.review || !item.title.trim() || !item.instruction.trim() ||
      (item.kind === "medication" && (!item.dosage?.trim() || !item.timing?.trim())) ||
      (item.kind === "appointment" && !item.date?.trim())
    ) {
      blockers.push(`${item.title || "Untitled item"} needs clinician review.`);
    }
  }
  if (state.discrepancies.some((issue) => issue.type === "source-conflict" && issue.status === "open")) {
    blockers.push("Resolve open source conflicts before publishing.");
  }
  return blockers;
}

export function careItemSignature(item: CareItem): string {
  return JSON.stringify([
    item.kind, item.title, item.instruction, item.detail, item.timing, item.dosage, item.date,
    [...(item.keywords ?? [])].sort(),
    Object.entries(item.translations ?? {}).sort(),
    item.schedule,
  ]);
}

export function updateDiscrepancy(discrepancies: Discrepancy[], issue: Discrepancy): Discrepancy[] {
  const exists = discrepancies.some((entry) => entry.id === issue.id);
  return exists ? discrepancies.map((entry) => entry.id === issue.id ? issue : entry) : [issue, ...discrepancies];
}
