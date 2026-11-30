import { z } from "zod";

const short = z.string().trim().min(1).max(160);
const id = short.regex(/^[\w-]+$/);
const role = z.enum(["clinician", "patient", "caregiver1", "caregiver2"]);
const language = z.enum(["en", "ta", "hi", "hinglish"]);
const content = z.string().trim().min(1).max(3000);
const citation = z.object({
  id, label: short, kind: z.enum(["discharge", "transcript", "clinician"]),
  quote: z.string().trim().min(1).max(32_000), locator: short.optional(),
});
const item = z.object({
  id, title: short, kind: z.enum(["medication", "appointment", "precaution", "warning", "duty"]),
  instruction: z.string().max(3000), detail: content.optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  dosage: short.optional(), timing: short.optional(), keywords: z.array(short).max(30).optional(),
  sourceRefs: z.array(citation).max(20),
  review: z.enum(["missing", "uncertain"]).optional(),
  translations: z.partialRecord(language, content).optional(),
  schedule: z.object({
    dayparts: z.array(z.enum(["morning", "afternoon", "evening", "night"])).max(4).optional(),
    meal: z.enum(["before-food", "after-food", "with-food"]).optional(),
    pillCount: z.number().int().positive().max(20).optional(),
  }).optional(),
});
const action = <N extends string, A extends z.ZodTuple>(name: N, args: A) => z.object({ action: z.literal(name), args });

export const pilotCommand = z.discriminatedUnion("action", [
  action("setLanguage", z.tuple([role, language])),
  action("openRevision", z.tuple([])),
  action("updateDraftItem", z.tuple([item])),
  action("removeDraftItem", z.tuple([id])),
  action("importSource", z.tuple([citation, z.array(item).max(200), z.literal(true)])),
  action("removeSource", z.tuple([id])),
  action("resolveDiscrepancy", z.tuple([z.string().max(360)])),
  action("publishDraft", z.tuple([])),
  action("recordAssessment", z.tuple([z.object({
    itemId: id, response: content, transcriptionConfidence: z.number().min(0).max(1).optional(),
  }), z.number().int().positive()])),
  action("createHandover", z.tuple([z.object({ itemId: id, text: content, assigneeId: z.enum(["caregiver1", "caregiver2"]) })])),
  action("acknowledgeHandover", z.tuple([id])),
  action("removeHandover", z.tuple([id])),
  action("addCheckIn", z.tuple([z.object({ text: content })])),
  action("addEscalation", z.tuple([z.object({ question: content, context: z.string().max(6000), itemId: id.optional() })])),
  action("resolveEscalation", z.tuple([id, content])),
  action("dismissReminder", z.tuple([id])),
]);

export type PilotCommand = z.infer<typeof pilotCommand>;
