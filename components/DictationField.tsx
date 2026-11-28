"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { stopSpeech, voiceAdapters, type VoiceInputAdapter } from "@/lib/voice";
import { useCareRelay } from "@/lib/store";
import { planDictionary } from "@/lib/companion";
import { activePlan, type Language } from "@/lib/domain";
import { voiceCopy } from "@/lib/voice-copy";
import { VoiceOrb } from "./care-ui";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  enabled?: boolean;
  dictationLanguage?: Language;
  voiceFirst?: { textAction: string; micOff: string; startRequested?: boolean };
  onTranscript?: (value: string) => void;
}

export default function DictationField({ id, label, value, onChange, placeholder, enabled = true, dictationLanguage, voiceFirst, onTranscript }: Props) {
  const { state, role, setSetting } = useCareRelay();
  const provider = state.settings.voiceProvider;
  const input = useRef<HTMLTextAreaElement>(null);
  const flowReview = useRef(Boolean(voiceFirst?.startRequested && provider === "flow"));
  const session = useRef<ReturnType<VoiceInputAdapter["start"]>>(undefined);
  const [consent, setConsent] = useState(false);
  const [phase, setPhase] = useState<"ready" | "listening" | "processing">("ready");
  const [message, setMessage] = useState("");
  const [showText, setShowText] = useState(Boolean(voiceFirst?.startRequested && provider === "flow"));
  const [showConsent, setShowConsent] = useState(Boolean(voiceFirst?.startRequested));
  const language = dictationLanguage ?? state.participants.find((participant) => participant.id === role)?.language ?? "en";
  const copy = voiceCopy[language];
  const focusVoiceText = showText && Boolean(voiceFirst);

  useEffect(() => {
    setPhase("ready");
    setConsent(false);
    setMessage("");
    if (!enabled) {
      session.current?.cancel();
      setShowText(false);
    }
    return () => session.current?.cancel();
  }, [enabled, role, provider, language]);

  useEffect(() => {
    if (focusVoiceText) input.current?.focus();
  }, [focusVoiceText]);

  function dictate() {
    if (phase === "listening") {
      session.current?.stop();
      return;
    }
    if (provider === "flow") {
      stopSpeech();
      flowReview.current = true;
      setShowText(true);
      input.current?.focus();
      if (!voiceFirst) setMessage(copy.flowHint);
      return;
    }
    if (!consent) {
      setShowConsent(true);
      if (!voiceFirst) setMessage(copy.consentNeeded);
      return;
    }
    const dictionary = state.settings.contextAwareness ? planDictionary(activePlan(state), state.participants.map((person) => person.name)) : null;
    const terms = dictionary?.entries.map((term) => term.name) ?? [];
    stopSpeech();
    setMessage("");
    setPhase("listening");
    session.current = voiceAdapters[provider].start({
      language,
      dictionary: terms,
      onInterim: () => undefined,
      onProcessing: () => setPhase("processing"),
      onFocus: () => input.current?.focus(),
      onResult: ({ transcript, confidence }) => {
        setPhase("ready");
        onChange(transcript);
        setShowText(true);
        setMessage(confidence !== undefined && confidence < 0.65 ? copy.lowConfidence : "");
        onTranscript?.(transcript);
        input.current?.focus();
      },
      onError: (reason) => {
        setPhase("ready");
        setShowText(true);
        setMessage({ empty: copy.silence, permission: copy.micDenied, unavailable: copy.unavailable,
          service: provider === "wispr-api" ? copy.wisprService : copy.service }[reason]);
        input.current?.focus();
      },
    });
  }

  const micLabel = phase === "listening" ? copy.stop : phase === "processing" ? copy.phase[2] : provider === "flow" ? "Dictate with Flow" : copy.speak;
  const consentControl = provider !== "flow" && <label className="checkbox-label">
    <input type="checkbox" checked={consent} disabled={phase !== "ready"} onChange={(event) => setConsent(event.target.checked)} />{copy.listenPrivacy}
  </label>;
  const entry = <label className="field" htmlFor={id}><span>{label}</span>
    <Textarea ref={input} id={id} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} rows={3} maxLength={3000}
      onPaste={(event) => {
        if (provider !== "flow" || !flowReview.current || !onTranscript || value.trim()) return;
        const text = event.clipboardData.getData("text/plain").trim();
        if (!text || text.length > 3000) return;
        event.preventDefault();
        flowReview.current = false;
        onTranscript(text);
      }} />
  </label>;

  return <div className="dictation-field">
    {voiceFirst ? <>
      <VoiceOrb label={micLabel} listening={phase === "listening"} disabled={phase === "processing"} onClick={dictate} />
      {provider !== "flow" && <p className="mic-status" role="status">{phase === "ready" ? voiceFirst.micOff : copy.phase[phase === "listening" ? 1 : 2]}</p>}
      {showConsent && consentControl && <div className="voice-consent">{consentControl}</div>}
      {!showText && <Button type="button" variant="ghost" onClick={() => setShowText(true)}>{voiceFirst.textAction}</Button>}
      {provider !== "flow" && phase === "ready" && <Button type="button" variant="ghost" onClick={() => {
        setSetting("voiceProvider", "flow");
        flowReview.current = true;
        setShowText(true);
        input.current?.focus();
      }}>Use Wispr Flow instead</Button>}
      {showText && <div className="text-left">{entry}</div>}
      {showText && provider === "flow" && <>
        <p className="dictation-message" role="status">{copy.flowHint}</p>
        <details className="assessment-details text-left">
          <summary>Find your Flow shortcut</summary>
          <p>On Windows, the default push-to-talk shortcut is <kbd>Ctrl</kbd> + <kbd>Windows</kbd>. Hold your configured shortcut while speaking, then release to insert your words.</p>
          <a className="text-button" href="https://docs.wisprflow.ai/articles/3152211871-setup-guide" target="_blank" rel="noreferrer">Wispr setup for desktop and mobile</a>
        </details>
      </>}
    </> : <>
      {entry}
      <div className="dictation-controls">
        <Button type="button" variant="outline" onClick={dictate} disabled={phase === "processing"}>{phase === "listening" ? <Square /> : <Mic />}{micLabel}</Button>
        {consentControl}
      </div>
    </>}
    {message && <p className="dictation-message" role="status">{message}</p>}
  </div>;
}
