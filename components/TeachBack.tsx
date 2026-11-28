"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle, AudioLines, Check, ChevronDown, CircleHelp, Globe2, Keyboard,
  Mic, Pill, CalendarDays, Play, RotateCcw, ShieldCheck, Square, Volume2,
} from "lucide-react";
import type { CareItem, Language } from "../lib/domain";
import { findWarningSign, latestAssessment } from "../lib/domain";
import { useCareRelay } from "../lib/store";
import { assessResponse, hasLanguageMismatch, verbalConfirmation } from "../lib/assessment";
import type { AssessmentResult } from "../lib/assessment";
import { transcriptLanguage } from "../lib/speech-text";
import { speakText, stopSpeech, voiceAdapters } from "../lib/voice";
import type { VoiceProvider, VoiceResult } from "../lib/voice";
import { voiceCopy } from "../lib/voice-copy";
import { planDictionary } from "../lib/companion";
import FlowConfirmation from "./FlowConfirmation";
import { VoiceOrb } from "./care-ui";
import { Button } from "./ui/button";
import { Progress } from "./ui/progress";
import { Textarea } from "./ui/textarea";
import styles from "./TeachBack.module.css";

const languages: { id: Language; label: string }[] = [
  { id: "en", label: "English" },
  { id: "ta", label: "தமிழ்" },
  { id: "hi", label: "हिन्दी" },
  { id: "hinglish", label: "Hinglish" },
];

const itemIcons = { medication: Pill, appointment: CalendarDays, precaution: ShieldCheck, warning: AlertTriangle, duty: Check };

function approvedText(item: CareItem, language: Language) {
  return item.translations?.[language] || item.instruction;
}

export default function TeachBack({ initialItemId, openCarePlan }: { initialItemId?: string; openCarePlan?: () => void } = {}) {
  const { state, role, setRole, pilot } = useCareRelay();
  const participant = state.participants.find((person) => person.id === role);
  const language = participant?.language ?? "en";
  const copy = voiceCopy[language];
  const items = state.plan.items.filter((item) => item.instruction.trim());

  if (state.plan.status === "draft" || !items.length || role === "clinician") {
    const message = state.plan.status === "draft" ? copy.draft
      : !items.length ? "The verified plan has no teach-back topics." : copy.clinician;
    return (
      <section className={styles.page} aria-labelledby="teach-title">
        <header className={styles.heading}>
          <div>
            <p className="eyebrow">Patient Voice</p>
            <h1 id="teach-title">{copy.title}</h1>
            <p>{copy.subtitle}</p>
          </div>
        </header>
        <div className={styles.empty}>
          <span className={styles.workIcon}><AudioLines size={24} /></span>
          <h2>{message}</h2>
          {state.plan.status === "draft" && role === "clinician" && openCarePlan &&
            <button className="button primary" onClick={openCarePlan}>Review care plan</button>}
          {!pilot && role === "clinician" && state.plan.status !== "draft" && items.length > 0 &&
            <button className="button primary" onClick={() => setRole("patient")}>{copy.switchRole}</button>}
        </div>
      </section>
    );
  }
  return <Exercise key={role + "-" + state.plan.version + "-" + (initialItemId ?? "")} items={items} initialItemId={initialItemId} />;
}

type Stage = "ready" | "listening" | "transcribing" | "confirm" | "assess" | "clarify" | "reassess" | "complete";
type CaptureTarget = "response" | "confirmation" | "question";
const phases: Stage[] = ["ready", "listening", "transcribing", "confirm", "assess", "clarify", "reassess", "complete"];

function Exercise({ items, initialItemId }: { items: CareItem[]; initialItemId?: string }) {
  const { state, role, setLanguage, setSetting, recordAssessment, addEscalation } = useCareRelay();
  const participant = state.participants.find((person) => person.id === role);
  const preferredLanguage = participant?.language ?? "en";
  function pendingReminder(candidateId?: string) {
    return state.reminders.find((entry) => {
      if (entry.participantId !== role || !entry.requiresReassessment || !items.some((item) => item.id === entry.itemId)
        || (candidateId && entry.itemId !== candidateId)) return false;
      const previous = latestAssessment(state.assessments, role, entry.itemId);
      return !(previous?.status === "understood" && !previous.stale && previous.version >= entry.version);
    });
  }
  const requestedItem = items.find((entry) => entry.id === initialItemId);
  const reminder = pendingReminder(requestedItem?.id);
  const roleDefault = role === "caregiver1" ? items.find((item) => item.kind === "appointment") ?? items[0] : items[0];
  const defaultItem = requestedItem ?? items.find((entry) => entry.id === reminder?.itemId) ?? roleDefault;
  const [itemId, setItemId] = useState(defaultItem.id);
  const item = items.find((entry) => entry.id === itemId) ?? defaultItem;
  const [stage, setStage] = useState<Stage>(reminder ? "reassess" : "ready");
  const [transcript, setTranscript] = useState("");
  const [detectedLanguage, setDetectedLanguage] = useState<Language>();
  const language = detectedLanguage ?? preferredLanguage;
  const copy = voiceCopy[language];
  const [confidence, setConfidence] = useState<number>();
  const [assessment, setAssessment] = useState<AssessmentResult>();
  const [banner, setBanner] = useState("");
  const [typed, setTyped] = useState(false);
  const [editing, setEditing] = useState(false);
  const [simplified, setSimplified] = useState(false);
  const [reassessing, setReassessing] = useState(Boolean(reminder));
  const [askOpen, setAskOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [sent, setSent] = useState(false);
  const [urgent, setUrgent] = useState<CareItem>();
  const [wisprAvailable, setWisprAvailable] = useState(false);
  const [browserAvailable, setBrowserAvailable] = useState(true);
  const [micConsentOpen, setMicConsentOpen] = useState(false);
  const [listeningFor, setListeningFor] = useState<CaptureTarget>("response");
  const [resumeStage, setResumeStage] = useState<Stage>("ready");
  const session = useRef<ReturnType<(typeof voiceAdapters)["browser"]["start"]>>(undefined);
  const responseInput = useRef<HTMLTextAreaElement>(null);
  const flowReview = useRef(false);
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const assessmentTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const urgentHeading = useRef<HTMLHeadingElement>(null);
  const provider = state.settings.voiceProvider;
  const rate = state.settings.playbackSpeed;
  const instruction = approvedText(item, language);
  const instructionLanguage = item.translations?.[language] ? language : "en";
  const latest = latestAssessment(state.assessments, role, item.id);
  const Icon = itemIcons[item.kind];
  const busy = stage === "listening" || stage === "transcribing" || stage === "assess";

  useEffect(() => {
    setBrowserAvailable(voiceAdapters.browser.available());
    const request = new AbortController();
    fetch("/api/voice", { signal: request.signal }).then((response) => response.ok ? response.json() : null)
      .then((result) => { if (result?.available === true) setWisprAvailable(true); }).catch(() => {});
    return () => {
      request.abort();
      session.current?.cancel();
      clearTimeout(assessmentTimer.current);
      assessmentTimer.current = undefined;
      stopSpeech();
    };
  }, []);

  useEffect(() => { if (urgent) urgentHeading.current?.focus(); }, [urgent]);
  useEffect(() => { if (typed || editing) responseInput.current?.focus(); }, [typed, editing]);

  function say(text: string, spokenLanguage = language) {
    const playbackCopy = voiceCopy[spokenLanguage];
    speakText(text, spokenLanguage, rate, () => setBanner((current) => current || playbackCopy.ttsError));
  }

  function reset(next: Stage = "ready") {
    session.current?.cancel();
    session.current = undefined;
    clearTimeout(assessmentTimer.current);
    assessmentTimer.current = undefined;
    stopSpeech();
    flowReview.current = false;
    setStage(next);
    setTranscript("");
    setDetectedLanguage(undefined);
    setConfidence(undefined);
    setAssessment(undefined);
    setBanner("");
    setEditing(false);
    setTyped(false);
    setSimplified(false);
    setReassessing(next === "reassess");
    setAskOpen(false);
    setQuestion("");
    setSent(false);
    setUrgent(undefined);
    setMicConsentOpen(false);
  }

  function handleUrgent(text: string, exerciseResponse = false) {
    const sign = findWarningSign(state.plan.items, text);
    if (!sign) return false;
    if (exerciseResponse && item.kind === "warning") {
      const condition = /\b(?:if|when|agar|jab)\b|अगर|यदि|जब|என்றால்|இருந்தால்|போது/iu;
      const activeSymptoms = /\b(?:right now|just now)\b|अभी हो रहा|இப்போது இருக்க/iu;
      const actualReport = text.split(/[.!?;।]+/u).some((sentence) =>
        findWarningSign([sign], sentence) && (!condition.test(sentence) || activeSymptoms.test(sentence)));
      if (!actualReport) return false;
    }
    session.current?.cancel();
    session.current = undefined;
    clearTimeout(assessmentTimer.current);
    assessmentTimer.current = undefined;
    setUrgent(sign);
    addEscalation({ participantId: role, question: text, context: "Teach-back, verified plan v" + state.plan.version + ". " + sign.instruction, itemId: sign.id, urgent: true });
    say(copy.urgentText);
    return true;
  }

  function review(value: string, heardConfidence?: number, detected?: string) {
    flowReview.current = false;
    const response = value.trim();
    if (!response || handleUrgent(response, true)) return;
    const responseLanguage = transcriptLanguage(response, preferredLanguage);
    const responseCopy = voiceCopy[responseLanguage];
    setTranscript(response);
    setDetectedLanguage(responseLanguage === preferredLanguage ? undefined : responseLanguage);
    setConfidence(heardConfidence);
    setStage("confirm");
    setEditing(false);
    setTyped(false);
    setBanner(hasLanguageMismatch(response, responseLanguage, detected) ? responseCopy.wrongLanguage
      : heardConfidence !== undefined && heardConfidence < 0.55 ? responseCopy.lowConfidence : "");
    say(`${responseCopy.confirmedPrompt} ${response} ${responseCopy.spokenConfirmationHint}`, responseLanguage);
  }

  function confirm() {
    if (urgent || !transcript.trim()) return;
    stopSpeech();
    setBanner("");
    setStage("assess");
    const score = assessResponse(item, transcript, language);
    const feedback = copy.status[score.status] + (score.details.length ? " " + score.details.map((key) => copy.details[key]).join(", ") + "." : "");
    const timer = setTimeout(async () => {
      const saved = await recordAssessment({
        participantId: role, itemId: item.id, response: transcript, status: score.status,
        feedback,
        transcriptionConfidence: confidence,
      }, state.plan.version);
      if (assessmentTimer.current !== timer) return;
      assessmentTimer.current = undefined;
      if (!saved) {
        setStage("reassess");
        setReassessing(true);
        setBanner("The plan changed. Review the latest approved instruction and try again.");
        return;
      }
      setAssessment(score);
      setStage(score.status === "understood" ? "complete" : "clarify");
      say(feedback);
    }, 250);
    assessmentTimer.current = timer;
  }

  function applyConfirmation(value: string) {
    const command = verbalConfirmation(value);
    if (command.action === "confirm") confirm();
    else if (command.action === "retry") reset(reassessing ? "reassess" : "ready");
    else if (command.action === "replace") {
      const offset = transcript.toLowerCase().indexOf(command.from.toLowerCase());
      if (offset < 0) return false;
      review(transcript.slice(0, offset) + command.to + transcript.slice(offset + command.from.length));
    } else return false;
    return true;
  }

  function start(mode: CaptureTarget, forcedProvider?: VoiceProvider) {
    const selected = forcedProvider ?? provider;
    const resume = mode === "confirmation" ? "confirm" : mode === "question" ? stage : reassessing ? "reassess" : "ready";
    if (selected === "flow") {
      stopSpeech();
      if (mode === "question") questionInput.current?.focus();
      else {
        flowReview.current = true;
        setTyped(true);
        responseInput.current?.focus();
      }
      setBanner(copy.flowHint);
      return;
    }
    if (!state.settings.recordingConsent) {
      setMicConsentOpen(true);
      setBanner(copy.consentNeeded);
      return;
    }
    if (selected === "wispr-api" && !wisprAvailable) {
      setTyped(mode === "response");
      setBanner("Wispr API is unconfigured. Choose Wispr Flow under Voice input to keep using dictation.");
      return;
    }
    setBanner("");
    setListeningFor(mode);
    setResumeStage(resume);
    stopSpeech();
    setStage("listening");
    const dictionary = state.settings.contextAwareness ? planDictionary(state.plan, state.participants.map((person) => person.name)) : null;
    session.current = voiceAdapters[selected].start({
      language,
      dictionary: dictionary?.entries.map((entry) => entry.name) ?? [],
      onFocus: () => {
        if (mode === "question") questionInput.current?.focus();
        else setTyped(true);
        setBanner(copy.flowHint);
      },
      onInterim: (text) => { if (mode === "response") setTranscript(text); },
      onProcessing: () => setStage("transcribing"),
      onError: (reason) => {
        session.current = undefined;
        setStage(resume);
        setTyped(mode === "response");
        setBanner(({ empty: copy.silence, unavailable: copy.unavailable, permission: copy.micDenied,
          service: selected === "wispr-api" ? copy.wisprService : copy.service })[reason]);
      },
      onResult: (result: VoiceResult) => {
        session.current = undefined;
        if (mode === "question") {
          if (handleUrgent(result.transcript)) return;
          setQuestion((current) => (current.trim() ? current.trim() + " " : "") + result.transcript);
          setStage(resume);
          setBanner(hasLanguageMismatch(result.transcript, language, result.detectedLanguage) ? copy.wrongLanguage
            : result.confidence !== undefined && result.confidence < 0.55 ? copy.lowConfidence : "");
          questionInput.current?.focus();
          return;
        }
        if (mode === "response") {
          review(result.transcript, result.confidence, result.detectedLanguage);
          return;
        }
        setStage("confirm");
        if (handleUrgent(result.transcript)) return;
        if (result.confidence !== undefined && result.confidence < 0.55) {
          setBanner(copy.lowConfidence);
          return;
        }
        if (hasLanguageMismatch(result.transcript, language, result.detectedLanguage)) {
          setBanner(copy.wrongLanguage);
          return;
        }
        if (!applyConfirmation(result.transcript)) setEditing(true);
      },
    });
  }

  function changeProvider(value: VoiceProvider) {
    session.current?.cancel();
    session.current = undefined;
    if (stage === "listening" || stage === "transcribing") setStage(resumeStage);
    setSetting("voiceProvider", value);
    setMicConsentOpen(!state.settings.recordingConsent);
  }

  function changeLanguage(value: Language) {
    session.current?.cancel();
    session.current = undefined;
    stopSpeech();
    if (stage === "listening" || stage === "transcribing") setStage(resumeStage);
    setLanguage(role, value);
    setDetectedLanguage(undefined);
    setBanner("");
  }

  function chooseTopic(id: string) {
    if (item.id === id) return;
    reset(pendingReminder(id) ? "reassess" : "ready");
    setItemId(id);
  }

  async function askClinician() {
    const value = question.trim();
    if (!value || handleUrgent(value)) return;
    if (await addEscalation({
      participantId: role, question: value, itemId: item.id,
      context: "Teach-back, verified plan v" + state.plan.version + ". " + item.instruction
        + (assessment && transcript ? " Confirmed response: " + transcript : ""),
    }) === false) return;
    setQuestion("");
    setSent(true);
    setAskOpen(false);
  }

  const capturing = stage === "listening" || stage === "transcribing";
  const showingResponse = stage === "confirm" || (capturing && listeningFor === "confirmation");
  const starting = stage === "ready" || stage === "reassess" || (capturing && listeningFor === "response");
  const exerciseNumber = items.findIndex((entry) => entry.id === item.id) + 1;
  const usedFallbackLanguage = language !== instructionLanguage;

  return (
    <section className={styles.page} aria-labelledby="teach-title" lang={language === "hinglish" ? "hi-Latn" : language}>
      <header className={styles.heading}>
        <div>
          <p className="eyebrow">Patient Voice</p>
          <h1 id="teach-title">{copy.title}</h1>
          <p>{copy.subtitle}</p>
        </div>
        <div className={styles.settings}>
          <label className={styles.select}><Globe2 size={17} /><select aria-label="Teach-back language" value={language} disabled={stage === "assess"}
            onChange={(event) => changeLanguage(event.target.value as Language)}>
            {languages.map((entry) => <option key={entry.id} value={entry.id} lang={entry.id === "hinglish" ? "hi-Latn" : entry.id}>{entry.label}</option>)}
          </select><ChevronDown size={14} /></label>
          <label className={styles.select}><Play size={15} /><select aria-label="Playback speed" value={rate}
            onChange={(event) => setSetting("playbackSpeed", event.target.value === "0.8" ? 0.8 : 1)}>
            <option value={1}>1.0×</option><option value={0.8}>0.8×</option>
          </select><ChevronDown size={14} /></label>
        </div>
      </header>

      {urgent ? (
        <article className={styles.urgent} role="alert">
          <AlertTriangle size={32} />
          <h2 ref={urgentHeading} tabIndex={-1}>{copy.urgent}</h2>
          <p>{copy.urgentText}</p><p>{approvedText(urgent, language)}</p>
          <button className="button secondary" onClick={() => say(copy.urgentText)}><Volume2 size={18} />{copy.repeat}</button>
        </article>
      ) : (
        <div className={styles.grid}>
          <div className={styles.exercise}>
            <div className={styles.exerciseHead}>
              <span className={styles.step}>{copy.current} · {exerciseNumber}/{items.length}</span>
              <span className={styles.version}><ShieldCheck size={15} /> Verified v{state.plan.version}</span>
            </div>
            <div className={styles.exerciseBody}>
              <Progress aria-label="Care check progress" value={Math.round((phases.indexOf(stage) + 1) / phases.length * 100)} className="mb-5" />
              <span className={styles.workIcon}><Icon size={24} /></span>
              <p className={styles.itemTitle}>{item.title}</p>
              <h2>{copy.question[item.kind]}</h2>
              <div className={styles.actions}>
                <button className="button secondary" disabled={busy} onClick={() => say(copy.question[item.kind])}><Volume2 size={17} />{copy.repeat}</button>
                <button className="button secondary" disabled={busy} aria-expanded={simplified} onClick={() => {
                  setSimplified(!simplified);
                  if (!simplified) say(instruction, instructionLanguage);
                }}><CircleHelp size={17} />{copy.simpler}</button>
              </div>
              {(simplified || assessment) && (
                <div className={styles.approved}><strong>{copy.plan}{usedFallbackLanguage ? " · English" : ""}</strong>
                  <p lang={instructionLanguage === "hinglish" ? "hi-Latn" : instructionLanguage}>{instruction}</p></div>
              )}
              <div className={styles.phase} role="status"><span />{copy.phase[phases.indexOf(stage)]}</div>

              {starting && (
                <div className={styles.speechArea}>
                  {stage === "transcribing" ? <div className={styles.processing}><AudioLines size={24} />{copy.phase[2]}</div> : (
                    <VoiceOrb label={stage === "listening" ? copy.stop : provider === "flow" ? "Dictate with Flow" : copy.speak} listening={stage === "listening"}
                      onClick={() => stage === "listening" ? session.current?.stop() : start("response")} />
                  )}
                  {stage === "listening" && transcript && <p className={styles.interim}>{transcript}</p>}
                  {!busy && <div className={styles.actions}>
                    <Button variant="ghost" onClick={() => {
                      flowReview.current = false;
                      setTyped(true);
                    }}><Keyboard size={17} />{copy.typing}</Button>
                  </div>}
                </div>
              )}

              {showingResponse && !editing && (
                <div className={styles.response}>
                  <strong>{copy.confirmedPrompt}</strong>
                  <p>{transcript}</p>
                  {confidence !== undefined && <small>Transcription confidence · {Math.round(confidence * 100)}%</small>}
                  <div className={styles.actions}>
                    <button className="button primary" disabled={busy} onClick={confirm}><Check size={17} />{copy.confirm}</button>
                    <button className="button secondary" disabled={busy} onClick={() => setEditing(true)}><Keyboard size={17} />{copy.edit}</button>
                    <button className="button secondary" disabled={busy} onClick={() => say(copy.confirmedPrompt + " " + transcript)}><Volume2 size={17} />{copy.read}</button>
                  </div>
                  {provider === "flow" ? <FlowConfirmation language={language} onCommand={applyConfirmation} /> : <button className="button secondary" disabled={stage === "transcribing"} onClick={() => stage === "listening" ? session.current?.stop() : start("confirmation")}>
                    {stage === "listening" ? <Square size={17} /> : <Mic size={17} />}
                    {stage === "listening" ? copy.stop : copy.speakConfirmation}
                  </button>}
                  <small>{copy.editHint}</small>
                </div>
              )}

              {(editing || (typed && starting && !busy)) && (
                <form className={styles.textEntry} onSubmit={(event) => {
                  event.preventDefault();
                  review(transcript);
                }}>
                  <label htmlFor="teach-response">{copy.typeHint}</label>
                  <Textarea id="teach-response" ref={responseInput} value={transcript} autoComplete="off" rows={3} maxLength={1800} onPaste={(event) => {
                    if (provider !== "flow" || !flowReview.current || transcript.trim()) return;
                    const response = event.clipboardData.getData("text/plain").trim();
                    if (!response || response.length > 1800) return;
                    event.preventDefault();
                    review(response);
                  }} onChange={(event) => {
                    setTranscript(event.target.value);
                    setConfidence(undefined);
                  }} />
                  <button type="submit" className="button primary" disabled={!transcript.trim()}><Check size={17} />{editing ? copy.apply : copy.review}</button>
                </form>
              )}

              {stage === "assess" && <div className={styles.processing}><AudioLines size={24} />{copy.phase[4]}</div>}
              {assessment && (
                <div className={styles.result} data-status={assessment.status}>
                  {assessment.status === "understood" ? <Check size={21} /> : <AlertTriangle size={21} />}
                  <div><strong>{copy.status[assessment.status]}</strong>
                    {assessment.details.length > 0 && <p>{assessment.details.map((key) => copy.details[key]).join(", ")}</p>}
                  </div>
                </div>
              )}
              {assessment && <div className={styles.actions}>
                <button className="button primary" onClick={() => {
                  reset("reassess");
                }}><RotateCcw size={17} />{copy.recheck}</button>
                {items.length > 1 && <button className="button secondary" onClick={() => chooseTopic(items[exerciseNumber % items.length].id)}>{copy.next}</button>}
              </div>}

              {banner && <p className={styles.banner} role="status">{banner}</p>}
              {micConsentOpen && (
                <label className={styles.consent}>
                  <input type="checkbox" checked={state.settings.recordingConsent} onChange={(event) => {
                    setSetting("recordingConsent", event.target.checked);
                    if (event.target.checked) setBanner("");
                  }} />
                  {copy.listenPrivacy}
                </label>
              )}
            </div>
          </div>

          <aside className={styles.side}>
            <div className={styles.topicCard}>
              <h2>{copy.about}</h2>
              <ul>
                {items.map((topic) => {
                  const TopicIcon = itemIcons[topic.kind];
                  const progress = latestAssessment(state.assessments, role, topic.id);
                  const done = progress?.status === "understood" && !progress.stale;
                  return (
                    <li key={topic.id}>
                      <button type="button" className={styles.topic} aria-pressed={topic.id === item.id} disabled={stage === "assess" && topic.id !== item.id}
                        onClick={() => chooseTopic(topic.id)}>
                        <span className={styles.topicIcon}><TopicIcon size={16} /></span><span>{topic.title}</span>
                        {done && <Check aria-label="Understood" size={16} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {(latest?.stale || pendingReminder(item.id)) && <p className={styles.notice}>Plan updated. This topic needs reassessment.</p>}
            </div>
            <div className={styles.providerCard}>
              <label className={styles.providerLabel} htmlFor="voice-provider">Voice input</label>
              <label className={styles.select}><Mic size={16} /><select id="voice-provider" value={provider} onChange={(event) => changeProvider(event.target.value as VoiceProvider)}>
                <option value="flow">Wispr Flow · system dictation</option>
                <option value="wispr-api" disabled={!wisprAvailable}>Wispr Voice API{wisprAvailable ? " · configured" : " · unconfigured"}</option>
                <option value="browser">Browser microphone{browserAvailable ? "" : " · unavailable"}</option>
              </select><ChevronDown size={14} /></label>
              <details className={styles.details}><summary>Microphone and privacy</summary>
                <label className={styles.consent}><input type="checkbox" checked={state.settings.recordingConsent} onChange={(event) => {
                  const allowed = event.target.checked;
                  setSetting("recordingConsent", allowed);
                  if (!allowed) {
                    session.current?.cancel();
                    session.current = undefined;
                    if (stage === "listening" || stage === "transcribing") setStage(resumeStage);
                  }
                }} />{copy.listenPrivacy}</label>
                <small>{copy.flowHint}</small>
              </details>
            </div>
            <div className={styles.providerCard}>
              <button className="button secondary" aria-expanded={askOpen} disabled={busy} onClick={() => { setAskOpen(!askOpen); setSent(false); }}><CircleHelp size={17} />{copy.questionButton}</button>
              {askOpen && (
                <form className={styles.textEntry} onSubmit={(event) => { event.preventDefault(); askClinician(); }}>
                  <label htmlFor="teach-question">{copy.questionLabel}</label>
                  <textarea id="teach-question" ref={questionInput} rows={3} value={question} maxLength={1200} onChange={(event) => setQuestion(event.target.value)} />
                  <div className={styles.actions}>
                    <button type="button" className="button secondary" disabled={busy && (stage !== "listening" || listeningFor !== "question")}
                      onClick={() => stage === "listening" ? session.current?.stop() : start("question")}>
                      {stage === "listening" && listeningFor === "question" ? <Square size={16} /> : <Mic size={16} />}
                      {stage === "listening" && listeningFor === "question" ? copy.stop : provider === "flow" ? "Dictate with Flow" : copy.speak}
                    </button>
                    <button type="submit" className="button primary" disabled={!question.trim() || busy}>{copy.send}</button>
                  </div>
                </form>
              )}
              {sent && <p role="status" className={styles.notice}>{copy.sent}</p>}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
