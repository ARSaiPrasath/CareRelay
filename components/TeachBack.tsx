"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, RotateCcw, Volume2 } from "lucide-react";
import { activePlan, findWarningSign, latestAssessment, type CareItem } from "@/lib/domain";
import { useCareRelay } from "@/lib/store";
import { assessResponse, verbalConfirmation, type AssessmentResult } from "@/lib/assessment";
import { speakText, stopSpeech } from "@/lib/voice";
import { voiceCopy } from "@/lib/voice-copy";
import { patientCopy } from "@/lib/patient-copy";
import { transcriptLanguage } from "@/lib/speech-text";
import DictationField from "./DictationField";
import EmergencyAlert from "./EmergencyAlert";
import FlowConfirmation from "./FlowConfirmation";
import { PageHeading } from "./care-ui";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Textarea } from "./ui/textarea";

export default function TeachBack({ initialItemId, openCarePlan }: { initialItemId?: string; openCarePlan?: () => void } = {}) {
  const { state, role } = useCareRelay();
  const language = state.participants.find(person => person.id === role)?.language ?? "en";
  const copy = voiceCopy[language];
  const plan = activePlan(state);
  const focused = plan?.items.filter(item => item.kind === "medication" || item.kind === "appointment"
    || (item.id === initialItemId && item.kind !== "duty")) ?? [];
  const items = focused.length ? focused : plan?.items.filter(item => item.kind !== "duty") ?? [];
  if (!plan || !items.length || role === "clinician") return <section>
    <PageHeading title={copy.title} description={!plan ? copy.draft : copy.clinician} />
    {openCarePlan && <Button onClick={openCarePlan}>{patientCopy[language].viewPlan}</Button>}
  </section>;
  return <Exercise key={role + "/" + language + "/" + plan.version + "/" + (initialItemId ?? "")} items={items} initialItemId={initialItemId} />;
}

function Exercise({ items, initialItemId }: { items: CareItem[]; initialItemId?: string }) {
  const { state, role, recordAssessment, addEscalation, pilot } = useCareRelay();
  const language = state.participants.find(person => person.id === role)?.language ?? "en";
  const copy = voiceCopy[language];
  const text = patientCopy[language];
  const initial = items.find(item => item.id === initialItemId) ?? items.find(item => latestAssessment(state.assessments, role, item.id)?.stale) ?? items[0];
  const [itemId, setItemId] = useState(initial.id);
  const item = items.find(item => item.id === itemId) ?? initial;
  const [stage, setStage] = useState<"ready" | "confirm" | "result">("ready");
  const [response, setResponse] = useState("");
  const [reply, setReply] = useState("");
  const [confidence, setConfidence] = useState<number>();
  const [result, setResult] = useState<AssessmentResult>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [urgent, setUrgent] = useState<CareItem>();
  const [question, setQuestion] = useState("");
  const [askOpen, setAskOpen] = useState(false);
  const version = state.plan.version;
  const instruction = item.translations?.[language] ?? item.instruction;
  const instructionLanguage = item.translations?.[language] ? language : transcriptLanguage(item.instruction, "en");
  const usesFlow = state.settings.voiceProvider === "flow";
  useEffect(() => () => stopSpeech(), []);

  function say(value: string, spokenLanguage = language) {
    speakText(value, spokenLanguage, state.settings.playbackSpeed, () => setMessage(copy.ttsError));
  }
  function reset(next = item.id) {
    stopSpeech(); setItemId(next); setResponse(""); setReply(""); setResult(undefined);
    setConfidence(undefined); setMessage(""); setStage("ready");
  }
  function checkUrgent(value: string) {
    const warning = findWarningSign(state.plan.items, value);
    if (!warning || item.kind === "warning") return false;
    setUrgent(warning);
    void addEscalation({ participantId: role, question: value, context: warning.instruction, itemId: warning.id, urgent: true });
    return true;
  }
  function review(value: string) {
    if (!value.trim() || checkUrgent(value)) return;
    setResponse(value.trim()); setReply(""); setStage("confirm");
    say(copy.confirmedPrompt + " " + value + " " + copy.spokenConfirmationHint);
  }
  async function confirm() {
    if (!response.trim() || saving || checkUrgent(response)) return;
    stopSpeech(); setSaving(true); setMessage("");
    const score = assessResponse(item, response, language);
    const feedback = copy.status[score.status] + (score.details.length ? ". " + score.details.map(key => copy.details[key]).join(", ") : "");
    try {
      const saved = await recordAssessment({ participantId: role, itemId, response, status: score.status, feedback, transcriptionConfidence: confidence }, version);
      if (!saved) { setMessage(language === "ta" ? "திட்டம் மாறியுள்ளது. புதிய வழிமுறையைப் பார்த்து மீண்டும் முயலுங்கள்." : "The plan changed. Review it and try again."); return; }
      setResult(score); setStage("result");
      if (score.status === "understood") say(feedback);
      else say(`${feedback}. ${instruction}`);
    } finally { setSaving(false); }
  }
  function command(value: string) {
    const parsed = verbalConfirmation(value);
    setReply("");
    if (parsed.action === "confirm") { void confirm(); return true; }
    if (parsed.action === "retry") { reset(); return true; }
    return false;
  }
  const latest = latestAssessment(state.assessments, role, item.id);
  return <section className="care-check" lang={language === "hinglish" ? "hi-Latn" : language}>
    <PageHeading title={text.tileCheck} description={copy.subtitle} />
    {urgent ? <EmergencyAlert warning={urgent} language={language} speed={state.settings.playbackSpeed} dismiss={() => { setUrgent(undefined); reset(); }} /> : <>
      <div className="topic-choices" aria-label={copy.about}>{items.map(topic => <Button key={topic.id} variant={topic.id === itemId ? "default" : "outline"} disabled={saving} aria-pressed={topic.id === itemId} onClick={() => reset(topic.id)}>
        {topic.title}{latestAssessment(state.assessments, role, topic.id)?.status === "understood" && !latestAssessment(state.assessments, role, topic.id)?.stale && <Check aria-label={copy.status.understood} />}
      </Button>)}</div>
      <Card className="care-check-card">
        <p className="care-detail">{text.verified} · v{version}</p>
        {latest?.stale && <p className="banner">{language === "ta" ? "வழிமுறை மாறியுள்ளது. மீண்டும் சொல்லிப் பாருங்கள்." : "This instruction changed. Please check it again."}</p>}
        <h2>{copy.question[item.kind]}</h2>
        <Button variant="outline" onClick={() => say(copy.question[item.kind])}><Volume2 />{copy.repeat}</Button>
        {stage === "ready" && <form onSubmit={event => { event.preventDefault(); review(response); }}>
          <DictationField key={item.id} id="care-check-response" label={copy.typeHint} value={response} onChange={value => { setResponse(value); setConfidence(undefined); }} onTranscript={review} reviewLabel={copy.review} voiceFirst={{ textAction: text.useText, micOff: text.micOff }} />
          {!usesFlow && response.trim() && <Button type="submit">{copy.review}</Button>}
        </form>}
        {stage === "confirm" && <>
          <h3>{copy.confirmedPrompt}</h3>
          <Textarea aria-label={copy.typeHint} value={response} disabled={saving} maxLength={1800} onChange={event => { setResponse(event.target.value); setConfidence(undefined); }} />
          <div className="confirmation-actions">
            <Button className="confirm-yes" disabled={saving || !response.trim()} onClick={() => void confirm()}><Check aria-hidden="true" size={30} />{text.confirmYes}</Button>
            <Button className="confirm-retry" variant="outline" disabled={saving} onClick={() => reset()}><RotateCcw aria-hidden="true" size={30} />{text.confirmRetry}</Button>
            <Button variant="outline" onClick={() => say(copy.confirmedPrompt + " " + response)}><Volume2 />{text.listen}</Button>
          </div>
          {usesFlow ? !saving && <FlowConfirmation language={language} onCommand={command} /> :
            <DictationField id="care-check-confirm" label={copy.speakConfirmation} value={reply} onChange={setReply} onTranscript={value => {
              if (!command(value)) setMessage(copy.flowConfirmationRetry);
            }} enabled={!saving} />}
        </>}
        {stage === "result" && result && <>
          <div className="assessment-feedback" data-status={result.status}>
            {result.status === "understood" ? <Check size={32} /> : <AlertTriangle size={32} />}
            <h3>{copy.status[result.status]}</h3>
            {result.details.length > 0 && <p>{result.details.map(key => copy.details[key]).join(", ")}</p>}
          </div>
          <p lang={instructionLanguage}>{instruction}</p>
          <div className="care-actions">
            <Button variant="outline" onClick={() => say(instruction, instructionLanguage)}><Volume2 aria-hidden="true" />{text.listen}</Button>
            <Button onClick={() => reset()}><RotateCcw />{copy.recheck}</Button>
            {items.length > 1 && <Button variant="outline" onClick={() => reset(items[(items.indexOf(item) + 1) % items.length].id)}>{copy.next}</Button>}
          </div>
        </>}
        {stage !== "result" && <details className="approved-instruction"><summary>{copy.plan}</summary><p lang={instructionLanguage}>{instruction}</p><Button variant="outline" onClick={() => say(instruction, instructionLanguage)}><Volume2 />{text.listen}</Button></details>}
        {message && <p role="status" className="banner">{message}</p>}
        <Button variant="ghost" onClick={() => setAskOpen(!askOpen)}>{copy.questionButton}</Button>
        {askOpen && <form onSubmit={async event => {
          event.preventDefault();
          const warning = findWarningSign(state.plan.items, question);
          if (warning) setUrgent(warning);
          const sent = await addEscalation({ participantId: role, question, context: "Care check · plan v" + version, itemId: warning?.id ?? itemId, urgent: Boolean(warning) });
          if (sent !== false) { setQuestion(""); setAskOpen(false); setMessage(copy.sent); }
        }}>
          <DictationField id="care-check-question" label={copy.questionLabel} value={question} onChange={setQuestion} />
          <Button type="submit" disabled={!question.trim() || pilot?.pending}>{copy.send}</Button>
        </form>}
      </Card>
    </>}
  </section>;
}
