import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

// Run the actual pure TypeScript domain logic without adding a runtime dependency.
const directory = await mkdtemp(join(tmpdir(), "carerelay-tests-"));
for (const name of ["domain", "demo-fixture", "assessment", "plan-conversation", "care-actions", "voice", "speech-text"]) {
  const source = await readFile(new URL(`../lib/${name}.ts`, import.meta.url), "utf8");
  await writeFile(join(directory, `${name}.cjs`), ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText.replace(/require\("\.\/(.*?)"\)/g, 'require("./$1.cjs")'));
}
const require = createRequire(import.meta.url);
const { createDemoState } = require(join(directory, "demo-fixture.cjs"));
const { findWarningSign, careItemSignature } = require(join(directory, "domain.cjs"));
const { conversationItems } = require(join(directory, "plan-conversation.cjs"));
const { assessResponse } = require(join(directory, "assessment.cjs"));
const { createCareActions } = require(join(directory, "care-actions.cjs"));
const { voiceAdapters, claimMicrophone, releaseMicrophone } = require(join(directory, "voice.cjs"));
test.after(async () => { await rm(directory, { recursive: true, force: true }); });

test("demo fixture is isolated, repeatable and has a future appointment", () => {
  const date = new Date("2026-11-30T08:00:00Z");
  const first = createDemoState(date);
  const second = createDemoState(date);
  assert.deepEqual(first, second);
  assert.equal(first.plan.status, "verified");
  assert.equal(first.draft, null);
  assert.equal(first.settings.voiceProvider, "browser");
  assert.equal(first.participants.find(person => person.id === "patient").language, "ta");
  assert.equal(first.plan.items.find(item => item.kind === "appointment").date, "2026-12-05");
  first.plan.items.pop();
  assert.equal(second.plan.items.length, 6);
});

test("supported Tamil/English questions filter structured schedules and decline unsafe changes", () => {
  const { plan } = createDemoState();
  const ask = question => conversationItems(plan, { question }).map(item => item.id);
  assert.deepEqual(ask("What medicine tonight?"), ["demo-amoxicillin"]);
  assert.deepEqual(ask("ராத்திரி சாப்பிட்ட அப்புறம் எந்த மாத்திரை போடணும்?"), ["demo-amoxicillin"]);
  assert.deepEqual(ask("morning medicines"), ["demo-amoxicillin", "demo-metformin"]);
  assert.deepEqual(ask("after food medicines"), ["demo-amoxicillin", "demo-metformin"]);
  assert.deepEqual(ask("மெட்ஃபார்மின் எப்போது?"), ["demo-metformin"]);
  assert.deepEqual(ask("next appointment"), ["demo-appointment"]);
  assert.deepEqual(ask("When is my morning appointment?"), ["demo-appointment"]);
  assert.deepEqual(ask("அடுத்த மறுபரிசோதனை காலையா?"), ["demo-appointment"]);
  assert.deepEqual(ask("सुबह की दवा कब लेनी है?"), ["demo-amoxicillin", "demo-metformin"]);
  assert.deepEqual(ask("What precautions should I follow in the morning?"), ["demo-rest"]);
  assert.deepEqual(ask("Can I drive tonight?"), []);
  assert.deepEqual(ask("I missed amoxicillin, should I double it tonight?"), []);
  assert.deepEqual(ask("மருந்தை நிறுத்தலாமா?"), []);
  assert.deepEqual(ask("सुबह की दवा भूल गया, क्या करूँ?"), []);
  assert.deepEqual(conversationItems({ ...plan, status: "draft" }, { topic: "medication" }), []);

  const importedPlan = { ...plan, items: plan.items.map(item => ({ ...item, schedule: undefined })) };
  assert.deepEqual(conversationItems(importedPlan, { question: "What medicine after food at night?" }).map(item => item.id), ["demo-amoxicillin"]);
});

test("warning detection respects English and Tamil negation while preserving positive reports", () => {
  const items = createDemoState().plan.items;
  for (const report of ["I am dizzy", "எனக்கு இப்போ ரொம்ப தலை சுத்துது", "எனக்கு காய்ச்சல்", "chest tightness", "No fever but I am dizzy"]) {
    assert.equal(findWarningSign(items, report)?.id, "demo-warning", report);
  }
  for (const report of ["not dizzy", "I am not feeling dizzy", "no fever", "I do not have any fever", "எனக்கு தலை சுத்தல, நல்லா இருக்கேன்", "தலை சுற்றவில்லை", "காய்ச்சல் இல்லை", "நெஞ்சு இறுக்கம் இல்லை"]) {
    assert.equal(findWarningSign(items, report), undefined, report);
  }
});

test("teach-back catches wrong dose and meal timing in Tamil and English", () => {
  const items = createDemoState().plan.items;
  const medicine = items.find(item => item.id === "demo-amoxicillin");
  assert.equal(assessResponse(medicine, "One Amoxicillin 500 mg tablet morning and night after food", "en").status, "understood");
  assert.equal(assessResponse(medicine, "One Amoxicillin 250 mg tablet morning and night after food", "en").status, "incorrect");
  assert.equal(assessResponse(medicine, "அமோக்சிசிலின் 500 மில்லிகிராம் ஒரு மாத்திரை காலை இரவு சாப்பிட்ட பிறகு", "ta").status, "understood");
  const wrong = assessResponse(medicine, "அமோக்சிசிலின் 500 மில்லிகிராம் ஒரு மாத்திரை காலை இரவு சாப்பிடுவதற்கு முன்", "ta");
  assert.equal(wrong.status, "incorrect");
  assert.ok(wrong.details.includes("timing"));
  const appointment = { ...items.find(item => item.kind === "appointment"), date: "2026-12-05", instruction: "Attend on 2026-12-05 at 10:00 AM." };
  assert.equal(assessResponse(appointment, "December 5 2026 at 10 AM", "en").status, "understood");
  assert.equal(assessResponse(appointment, "2026-12-05 காலை 10 மணி", "ta").status, "understood");
});

test("teach-back rejects contradictory answers and keeps incomplete and uncertain answers distinct", () => {
  const items = createDemoState().plan.items;
  const medicine = items.find(item => item.id === "demo-amoxicillin");
  const assess = (value, lang = "en") => assessResponse(medicine, value, lang).status;
  assert.equal(assess("I won't take one Amoxicillin 500 mg tablet in the morning and at night after food."), "incorrect");
  assert.equal(assess("Two Amoxicillin 500 mg tablets in the morning and at night after food."), "incorrect");
  assert.equal(assess("One Amoxicillin 500 mg tablet in the morning and at night after food for 7 days."), "incorrect");
  assert.equal(assess("One Amoxicillin 500 mg tablet in the morning and at night after food, every 6 hours."), "incorrect");
  assert.equal(assess("One Amoxicillin 500 mg tablet in the morning and at night after food, or Metformin."), "incorrect");
  assert.equal(assess("Amoxicillin 500 mg in the morning and at night, after food."), "incomplete");
  assert.equal(assess("சாப்பிட்ட பிறகு", "ta"), "incomplete");
  assert.equal(assess("I took a walk today."), "incomplete");
  assert.equal(assess("I'm not sure"), "uncertain");

  const appointment = { ...items.find(item => item.kind === "appointment"), date: "2026-12-05", instruction: "Attend on 2026-12-05 at 10:00 AM." };
  assert.equal(assessResponse(appointment, "I won't attend on December 5 at 10 AM.", "en").status, "incorrect");
});

test("publishing a changed schedule makes assessments stale and rejects old-version answers", () => {
  let state = createDemoState();
  const commit = update => { const next = update(state); if (next === state) return false; state = next; return true; };
  const clinician = createCareActions("clinician", commit);
  const patient = createCareActions("patient", commit);
  const answer = { participantId: "patient", itemId: "demo-amoxicillin", response: "confirmed", status: "understood", feedback: "confirmed" };
  assert.equal(patient.recordAssessment(answer, 1), true);
  clinician.openRevision();
  const medicine = state.draft.items[0];
  const changed = { ...medicine, schedule: { ...medicine.schedule, dayparts: ["morning"] } };
  assert.notEqual(careItemSignature(medicine), careItemSignature(changed));
  clinician.updateDraftItem(changed);
  assert.equal(clinician.publishDraft(), true);
  assert.equal(state.assessments[0].stale, true);
  assert.equal(patient.recordAssessment(answer, 1), false);
  assert.equal(patient.recordAssessment(answer, 2), true);
});

test("editing clinician wording clears old inferred schedule and translations", () => {
  let state = createDemoState();
  const clinician = createCareActions("clinician", update => { const next = update(state); if (next === state) return false; state = next; return true; });
  clinician.openRevision();
  const medicine = state.draft.items[0];
  clinician.updateDraftItem({ ...medicine, instruction: "Replacement fictional instruction", timing: "Evening" });
  assert.equal(state.draft.items[0].schedule, undefined);
  assert.equal(state.draft.items[0].translations, undefined);
});

test("browser recording reports actual start and ignores callbacks after cancellation", () => {
  let recognition;
  const previousWindow = globalThis.window;
  globalThis.window = { SpeechRecognition: class {
    constructor() { recognition = this; }
    start() { this.onstart?.(); }
    stop() { this.onend?.(); }
    abort() { this.onerror?.({ error: "aborted" }); }
  } };
  const events = [];
  const callbacks = { language: "ta", dictionary: [], onStarted: () => events.push("started"), onInterim: () => {}, onFocus: () => {}, onProcessing: () => events.push("processing"), onResult: result => events.push(result.transcript), onError: reason => events.push(reason) };
  try {
    const capture = voiceAdapters.browser.start(callbacks);
    assert.equal(recognition.lang, "ta-IN");
    assert.deepEqual(events, ["started"]);
    capture.cancel();
    recognition.onresult({ results: [{ isFinal: true, 0: { transcript: "late transcript", confidence: 1 } }] });
    recognition.onend();
    assert.deepEqual(events, ["started"]);
    const second = voiceAdapters.browser.start(callbacks);
    recognition.onresult({ results: [{ isFinal: true, 0: { transcript: "காலை", confidence: 0.9 } }] });
    second.stop();
    assert.equal(events.at(-1), "காலை");
    let firstCanceled = 0;
    const cancelFirst = () => { firstCanceled++; releaseMicrophone(cancelFirst); };
    const cancelSecond = () => releaseMicrophone(cancelSecond);
    claimMicrophone(cancelFirst);
    claimMicrophone(cancelSecond);
    assert.equal(firstCanceled, 1);
    releaseMicrophone(cancelSecond);
  } finally { globalThis.window = previousWindow; }
});
