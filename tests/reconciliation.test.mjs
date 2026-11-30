import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";

const directory = await mkdtemp(join(tmpdir(), "carerelay-reconciliation-"));
for (const name of ["domain", "demo-fixture", "assessment", "speech-text", "care-actions", "import-care"]) {
  const source = await readFile(new URL(`../lib/${name}.ts`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  await writeFile(join(directory, `${name}.cjs`), outputText.replace(/require\("\.\/(.*?)"\)/g, 'require("./$1.cjs")'));
}
const require = createRequire(import.meta.url);
const { activePlan, createEmptyState, participantRecallStatus } = require(join(directory, "domain.cjs"));
const { createDemoState } = require(join(directory, "demo-fixture.cjs"));
const { assessResponse } = require(join(directory, "assessment.cjs"));
const { createCareActions } = require(join(directory, "care-actions.cjs"));
const { parseSource } = require(join(directory, "import-care.cjs"));
test.after(async () => { await rm(directory, { recursive: true, force: true }); });

function workspace(initialState) {
  let state = initialState;
  return {
    get state() { return state; },
    actions(role) {
      return createCareActions(role, update => {
        const next = update(state);
        if (next === state) return false;
        state = next;
        return true;
      });
    },
  };
}

test("source import retains meal timing, blocks approval on conflict and activates only clinician-reviewed instructions", () => {
  const relay = workspace(createEmptyState());
  const clinician = relay.actions("clinician");
  const caregiver = relay.actions("caregiver1");
  const discharge = { id: "written", kind: "discharge", label: "Synthetic discharge", quote: "Medication: Take one Examplemed 10 mg tablet in the morning, after food." };
  const transcript = {
    id: "spoken", kind: "transcript", label: "Synthetic consultation transcript",
    quote: "Patient: Take Examplemed 20 mg in the morning, after food.\nDoctor: Take Examplemed 10 mg in the morning, before food.",
  };
  const written = parseSource(discharge);
  const spoken = parseSource(transcript);
  assert.equal(spoken.length, 1);
  assert.equal(written[0].title, "Examplemed");
  assert.equal(written[0].timing, "Morning, after food");
  assert.equal(spoken[0].timing, "Morning, before food");

  clinician.setSetting("importConsent", true);
  clinician.importSource(discharge, written);
  assert.equal(clinician.publishDraft(), false);
  clinician.importSource(transcript, spoken);
  assert.equal(relay.state.draft.items.length, 1);
  const conflict = relay.state.discrepancies.find(entry => entry.type === "source-conflict");
  assert.match(conflict.description, /after food.*before food/);
  assert.deepEqual(conflict.sources.map(source => source.id), ["written", "spoken"]);
  assert.equal(activePlan(relay.state), null);

  clinician.updateDraftItem({ ...relay.state.draft.items[0], review: undefined });
  assert.equal(clinician.publishDraft(), false);
  caregiver.resolveDiscrepancy(conflict.id);
  assert.equal(clinician.publishDraft(), false);
  clinician.resolveDiscrepancy(conflict.id);
  assert.equal(caregiver.publishDraft(), false);
  assert.equal(clinician.publishDraft(), true);
  assert.equal(activePlan(relay.state).items[0].instruction, written[0].instruction);
  assert.equal(activePlan(relay.state).items[0].sourceRefs.length, 2);
});

test("importing the seeded medication as written attaches its source without duplicating it", () => {
  const relay = workspace(createDemoState());
  const clinician = relay.actions("clinician");
  const medicine = relay.state.plan.items.find(item => item.id === "demo-amoxicillin");
  const imported = { id: "written-copy", kind: "discharge", label: "Synthetic discharge copy", quote: `Medication: ${medicine.instruction}` };
  const items = parseSource(imported);
  assert.equal(items[0].title, "Amoxicillin");
  clinician.setSetting("importConsent", true);
  clinician.importSource(imported, items);
  assert.equal(relay.state.draft.items.length, relay.state.plan.items.length);
  assert.equal(relay.state.draft.items.find(item => item.id === medicine.id).sourceRefs.at(-1).id, imported.id);
  assert.equal(relay.state.discrepancies.some(entry => entry.type === "source-conflict"), false);
});

test("caregiver mismatch persists until corrected and only revised instructions require reassessment", () => {
  const relay = workspace(createDemoState());
  const clinician = relay.actions("clinician");
  const item = relay.state.plan.items.find(entry => entry.id === "demo-amoxicillin");
  const correct = "One Amoxicillin 500 mg tablet morning and night after food";
  function record(role, response) {
    const result = assessResponse(item, response, "en");
    return relay.actions(role).recordAssessment({ participantId: role, itemId: item.id, response, status: result.status, feedback: result.details.join(", ") }, 1);
  }
  assert.equal(record("caregiver1", correct), true);
  assert.equal(record("caregiver2", "One Amoxicillin 500 mg tablet morning and night before food"), true);
  const conflictId = `caregiver-recall-${item.id}`;
  const conflictStatus = () => relay.state.discrepancies.find(entry => entry.id === conflictId)?.status;
  clinician.resolveDiscrepancy(conflictId);
  assert.equal(conflictStatus(), "open");
  assert.equal(participantRecallStatus(relay.state, "caregiver2"), "Needs clarification");
  assert.equal(record("caregiver2", correct), true);
  assert.equal(conflictStatus(), "resolved");
  assert.equal(participantRecallStatus(relay.state, "caregiver2"), "Recall confirmed");

  clinician.openRevision();
  const appointment = relay.state.draft.items.find(entry => entry.kind === "appointment");
  clinician.updateDraftItem({ ...appointment, instruction: appointment.instruction.replace("10:00 AM", "11:00 AM"), timing: "11:00 AM" });
  assert.equal(clinician.publishDraft(), true);
  assert.equal(relay.state.assessments.some(result => result.stale), false);
  assert.deepEqual([...new Set(relay.state.reminders.map(entry => entry.itemId))], [appointment.id]);
  assert.equal(participantRecallStatus(relay.state, "caregiver2"), "Reassessment due");

  clinician.openRevision();
  clinician.removeDraftItem(appointment.id);
  assert.equal(clinician.publishDraft(), true);
  assert.equal(participantRecallStatus(relay.state, "caregiver2"), "Recall confirmed");
});

test("responsibility overlaps clear on withdrawal and warning check-ins create the urgent queue entry", () => {
  const relay = workspace(createDemoState());
  const caregiver = relay.actions("caregiver1");
  const other = relay.actions("caregiver2");
  const duty = "demo-duty";
  const status = id => relay.state.discrepancies.find(entry => entry.id === id)?.status;
  other.createHandover({ itemId: duty, assigneeId: "caregiver2", text: "I will accompany Amma to follow-up." });
  assert.equal(status(`duty-gap-${duty}`), "open");
  assert.equal(status(`duty-overlap-${duty}`), "open");
  other.acknowledgeHandover("demo-handover");
  assert.equal(relay.state.handovers.find(entry => entry.id === "demo-handover").status, "pending");
  caregiver.acknowledgeHandover("demo-handover");
  other.removeHandover(relay.state.handovers[0].id);
  assert.equal(status(`duty-gap-${duty}`), "resolved");
  assert.equal(status(`duty-overlap-${duty}`), "resolved");

  const patient = relay.actions("patient");
  assert.equal(patient.addCheckIn({ text: "எனக்கு தலை சுத்தல, நல்லா இருக்கேன்" }), undefined);
  assert.equal(relay.state.escalations.length, 0);
  assert.equal(patient.addCheckIn({ text: "எனக்கு இப்போ ரொம்ப தலை சுத்துது" }).id, "demo-warning");
  assert.equal(relay.state.escalations[0].participantId, "patient");
  assert.equal(relay.state.escalations[0].urgent, true);
  relay.actions("clinician").resolveEscalation(relay.state.escalations[0].id, "Reviewed by the demo clinician.");
  assert.equal(relay.state.escalations[0].status, "resolved");
});
