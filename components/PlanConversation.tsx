"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, Check, Mic, Pill, RotateCcw, Volume2 } from "lucide-react";
import { activePlan, findWarningSign, formatCareDate, type CareItem, type Language } from "@/lib/domain";
import { verbalConfirmation } from "@/lib/assessment";
import { conversationItems, type ConversationTopic } from "@/lib/plan-conversation";
import { patientCopy } from "@/lib/patient-copy";
import { useCareRelay } from "@/lib/store";
import { transcriptLanguage } from "@/lib/speech-text";
import { speakText, stopSpeech } from "@/lib/voice";
import { voiceCopy } from "@/lib/voice-copy";
import DictationField from "./DictationField";
import EmergencyAlert from "./EmergencyAlert";
import FlowConfirmation from "./FlowConfirmation";
import { ScheduleCues } from "./PatientHome";
import { PageHeading } from "./care-ui";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { NativeSelect } from "./ui/native-select";
import { Progress } from "./ui/progress";
import { Textarea } from "./ui/textarea";

type Stage = "ask" | "confirm" | "answer";

function instructionLanguage(item: CareItem, language: Language) {
  return item.translations?.[language] ? language : transcriptLanguage(item.instruction, "en");
}

function wording(item: CareItem, language: Language) {
  return item.translations?.[language] ?? item.instruction;
}

function simpleCues(item: CareItem, language: Language) {
  const text = patientCopy[language];
  if (item.kind === "medication" && item.schedule) {
    const { dayparts, meal, pillCount } = item.schedule;
    const mealCue = meal === "after-food" ? text.afterFood : meal === "before-food" ? text.beforeFood : meal === "with-food" ? text.withFood : undefined;
    const amount = pillCount === 1 ? text.tabletSingular : pillCount ? `${pillCount} ${text.tabletPlural}` : undefined;
    return [item.title, item.dosage, amount, ...(dayparts ?? []).map(part => text[part]), mealCue].filter(Boolean).join(". ");
  }
  if (item.kind === "medication" && language === "en") return [item.title, item.dosage, item.timing].filter(Boolean).join(". ");
  if (item.kind === "appointment" && item.date && language === "en") return [formatCareDate(item.date), item.timing].filter(Boolean).join(". ");
  return "";
}

export default function PlanConversation({ topic, itemId, voiceIntent, openPlan, openCheck }: {
  topic?: ConversationTopic; itemId?: string; voiceIntent?: boolean; openPlan: () => void; openCheck: () => void;
}) {
  const { state, role, setSetting, addEscalation, pilot } = useCareRelay();
  const plan = activePlan(state);
  const preferredLanguage = state.participants.find((person) => person.id === role)?.language ?? "en";
  const [stage, setStage] = useState<Stage>(topic || itemId ? "answer" : "ask");
  const [selected, setSelected] = useState({ topic, itemId });
  const [question, setQuestion] = useState("");
  const [confirmedQuestion, setConfirmedQuestion] = useState("");
  const [simple, setSimple] = useState(false);
  const [sent, setSent] = useState(false);
  const [playbackError, setPlaybackError] = useState<string>();
  const [voiceReply, setVoiceReply] = useState("");
  const [replyError, setReplyError] = useState(false);
  const [urgent, setUrgent] = useState<CareItem>();
  const language = transcriptLanguage(stage === "answer" ? confirmedQuestion : question, preferredLanguage);
  const text = patientCopy[language];
  const copy = voiceCopy[language];
  const confirmation = useRef<HTMLTextAreaElement>(null);
  const answerRegion = useRef<HTMLDivElement>(null);
  const rate = state.settings.playbackSpeed;
  const usesFlow = state.settings.voiceProvider === "flow";
  const matched = conversationItems(plan, { ...selected, question: confirmedQuestion });
  const needsTranslation = language !== "en" && matched.some((item) => instructionLanguage(item, language) !== language);
  const title = selected.topic === "medication" ? text.medicines : selected.topic === "appointment" ? text.appointment : matched[0]?.title;
  const answer = !plan ? text.waiting : confirmedQuestion ? text.noAnswer : text.noTopic;

  useEffect(() => () => stopSpeech(), []);
  useEffect(() => { if (stage === "confirm" && !usesFlow) confirmation.current?.focus(); }, [stage, usesFlow]);
  useEffect(() => { if (stage === "answer") answerRegion.current?.focus(); }, [stage]);

  function play(value: string, spokenLanguage = language) {
    setPlaybackError(undefined);
    const copy = voiceCopy[spokenLanguage];
    speakText(value, spokenLanguage, rate, () => setPlaybackError(copy.ttsError));
  }

  function playItems(items: CareItem[], simplified: boolean) {
    if (!items.length) play(answer);
    else {
      const needsTranslation = language !== "en" && items.some((item) => instructionLanguage(item, language) !== language);
      const instructions = items.map((item) => {
        const cues = simplified ? simpleCues(item, language) : "";
        return cues ? `${cues}. ${wording(item, language)}` : wording(item, language);
      }).join(" ");
      play(needsTranslation ? `${text.originalWording} ${instructions}` : instructions);
    }
  }

  function checkUrgent(value: string) {
    const warning = plan && findWarningSign(plan.items, value);
    if (!warning) return false;
    setUrgent(warning);
    addEscalation({ participantId: role, question: value, context: warning.instruction, itemId: warning.id, urgent: true });
    return true;
  }

  function review(value: string) {
    if (!value.trim() || checkUrgent(value)) return;
    setQuestion(value);
    setVoiceReply("");
    setReplyError(false);
    setStage("confirm");
    readQuestion(value);
  }

  function readQuestion(value: string) {
    const spokenLanguage = transcriptLanguage(value, preferredLanguage);
    const prompt = ` ${voiceCopy[spokenLanguage].spokenConfirmationHint}`;
    play(`${patientCopy[spokenLanguage].confirmQuestion} ${value}${prompt}`, spokenLanguage);
  }

  function confirm() {
    const value = question.trim();
    if (!value || checkUrgent(value)) return;
    setConfirmedQuestion(value);
    setSelected({ topic: undefined, itemId: undefined });
    setStage("answer");
    const items = conversationItems(plan, { question: value });
    if (items.length) playItems(items, false);
    else play(plan ? text.noAnswer : text.waiting);
  }

  function handleVoiceReply(value: string) {
    const { action } = verbalConfirmation(value);
    if (action === "confirm" && question.trim()) { confirm(); return true; }
    if (action === "retry") { reset(); return true; }
    return false;
  }

  function reset() {
    stopSpeech();
    setSelected({ topic: undefined, itemId: undefined });
    setQuestion("");
    setConfirmedQuestion("");
    setSimple(false);
    setSent(false);
    setPlaybackError(undefined);
    setStage("ask");
  }

  function chooseTopic(next: ConversationTopic) {
    stopSpeech();
    setSelected({ topic: next, itemId: undefined });
    setSimple(false);
    setStage("answer");
  }

  return <section className="conversation" lang={language === "hinglish" ? "hi-Latn" : language}>
    <PageHeading title={text.talk} description={text.talkHint} />
    {urgent ? <EmergencyAlert warning={urgent} language={language} speed={rate} dismiss={() => { setUrgent(undefined); reset(); }} /> :
      <Card className="conversation-card gap-0">
        <div className="care-card-heading"><span className="care-detail">{text.talk}</span>
          <NativeSelect aria-label="Playback speed" value={rate} onChange={(event) => setSetting("playbackSpeed", event.target.value === "0.8" ? 0.8 : 1)}>
            <option value={1}>1.0×</option><option value={0.8}>0.8×</option>
          </NativeSelect>
        </div>
        <Progress aria-label="Conversation progress" value={stage === "ask" ? 15 : stage === "confirm" ? 50 : 100} className="my-4" />
        {stage === "ask" && <div className="conversation-center">
          <h2>{text.ask}</h2>
          <form onSubmit={(event) => { event.preventDefault(); review(question); }}>
            <DictationField id="patient-question" label={text.typeQuestion} value={question} onChange={setQuestion}
              onTranscript={review} voiceFirst={{ textAction: text.useText, micOff: text.micOff, startRequested: voiceIntent }} />
            {!usesFlow && question.trim() && <Button type="submit" className="mt-3">{text.reviewQuestion}</Button>}
          </form>
          <div className="care-actions justify-center">
            <Button variant="outline" onClick={() => chooseTopic("medication")}><Pill aria-hidden="true" />{text.medicines}</Button>
            <Button variant="outline" onClick={() => chooseTopic("appointment")}><CalendarDays aria-hidden="true" />{text.appointment}</Button>
          </div>
        </div>}
        {stage === "confirm" && <form className="conversation-center" onSubmit={(event) => { event.preventDefault(); confirm(); }}>
          <h2>{text.confirmQuestion}</h2>
          <Textarea aria-label={text.typeQuestion} ref={confirmation} value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={3000} />
          {usesFlow && <FlowConfirmation language={language} onCommand={handleVoiceReply} />}
          {!usesFlow && <>
            <DictationField id="patient-voice-reply" label={copy.speakConfirmation} dictationLanguage={language} value={voiceReply} onChange={setVoiceReply} onTranscript={(reply) => {
              setReplyError(!handleVoiceReply(reply));
              setVoiceReply("");
            }} />
            {replyError && <p role="status">{copy.flowConfirmationRetry}</p>}
          </>}
          <div className="confirmation-actions">
            <Button className="confirm-yes" disabled={!question.trim()} type="submit"><Check aria-hidden="true" size={26} />{text.confirmYes}</Button>
            <Button className="confirm-retry" type="button" variant="outline" onClick={reset}><RotateCcw aria-hidden="true" size={24} />{text.confirmRetry}</Button>
            <Button disabled={!question.trim()} type="button" variant="outline" onClick={() => readQuestion(question)}><Volume2 aria-hidden="true" />{text.listen}</Button>
          </div>
        </form>}
        {stage === "answer" && <div className="conversation-center" ref={answerRegion} tabIndex={-1} aria-label={title ?? text.talk}>
          {title && <h2>{title}</h2>}
          {matched.length > 0
            ? <>
              {needsTranslation && <p className="care-detail">{text.originalWording}</p>}
              <ul className="conversation-instructions">{matched.map((item) => <li key={item.id} lang={instructionLanguage(item, language) === "hinglish" ? "hi-Latn" : instructionLanguage(item, language)}>
                {simple && simpleCues(item, language) && <p className="font-semibold" lang={language === "hinglish" ? "hi-Latn" : language}>{simpleCues(item, language)}</p>}
                <div>{wording(item, language)}</div>
                {!simple && <ScheduleCues item={item} language={language} />}
              </li>)}</ul>
            </>
            : <p className="conversation-answer">{answer}</p>}
          {plan && matched.length > 0 && <p className="care-detail">{text.verified} · v{plan.version}</p>}
          <div className="care-actions justify-center">
            <Button variant="outline" onClick={() => playItems(matched, simple)}><Volume2 aria-hidden="true" />{copy.repeat}</Button>
            {!simple && matched.some(item => simpleCues(item, language)) && <Button variant="outline" onClick={() => { setSimple(true); playItems(matched, true); }}>{text.simpler}</Button>}
            {!plan && <Button variant="ghost" onClick={openPlan}>{text.viewPlan}</Button>}
            {confirmedQuestion && !matched.length && !sent && <Button variant="outline" disabled={pilot?.pending} onClick={async () => {
              const sent = await addEscalation({ participantId: role, question: confirmedQuestion, context: plan ? `Care conversation · verified v${plan.version}` : "Care conversation · awaiting verified plan" });
              if (sent !== false) setSent(true);
            }}>{text.clarify}</Button>}
          </div>
          {sent && <p className="care-detail" role="status">{copy.sent}</p>}
          <Button className="mt-4" onClick={reset}><Mic aria-hidden="true" />{text.another}</Button>
        </div>}
        {playbackError && <p className="care-detail mt-3" role="status">{playbackError}</p>}
        <div className="conversation-footer"><Button variant="ghost" onClick={openCheck}>{text.start}</Button></div>
      </Card>}
  </section>;
}
