"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import { useVoiceSession } from "@/lib/use-voice-session";
import { useCareRelay } from "@/lib/store";
import type { Language } from "@/lib/domain";
import { voiceCopy } from "@/lib/voice-copy";
import { patientCopy } from "@/lib/patient-copy";
import { VoiceOrb } from "./care-ui";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";

interface Props {
  id: string; label: string; value: string; onChange: (value: string) => void;
  placeholder?: string; enabled?: boolean; dictationLanguage?: Language;
  voiceFirst?: { textAction: string; micOff: string; startRequested?: boolean };
  onTranscript?: (value: string) => void;
  reviewLabel?: string;
}

export default function DictationField({ id, label, value, onChange, placeholder, enabled = true, dictationLanguage, voiceFirst, onTranscript, reviewLabel }: Props) {
  const { state, role, setSetting } = useCareRelay();
  const provider = state.settings.voiceProvider;
  const language = dictationLanguage ?? state.participants.find(person => person.id === role)?.language ?? "en";
  const copy = voiceCopy[language];
  const text = patientCopy[language];
  const input = useRef<HTMLTextAreaElement>(null);
  const [textRequested, setTextRequested] = useState(false);
  const showText = !voiceFirst || provider === "flow" || textRequested;
  const [apiReady, setApiReady] = useState(false);
  const voice = useVoiceSession(language);
  const { reset } = voice;
  const startRequested = voiceFirst?.startRequested;
  const startLatest = useRef<() => void>(() => undefined);

  useEffect(() => { if (!enabled) reset(); }, [enabled, reset]);
  useEffect(() => {
    const request = new AbortController();
    fetch("/api/voice", { signal: request.signal }).then(response => response.json()).then(data => setApiReady(data.available === true)).catch(() => undefined);
    return () => request.abort();
  }, []);
  useEffect(() => {
    if (enabled && provider === "flow") input.current?.focus();
  }, [enabled, provider]);
  useEffect(() => {
    if (enabled && startRequested) startLatest.current();
  }, [enabled, startRequested]);

  function dictate() {
    if (!enabled) return;
    if (voice.phase === "listening") { voice.stop(); return; }
    voice.start({
      onFocus() { input.current?.focus(); },
      onResult({ transcript }) {
        onChange(transcript);
        onTranscript?.(transcript);
        if (!onTranscript) setTextRequested(true);
      },
      onError() { setTextRequested(true); },
    });
  }
  startLatest.current = dictate;
  const micLabel = voice.phase === "listening" ? copy.stop : voice.phase === "processing" ? copy.phase[2]
    : voice.phase === "permission" ? copy.openingMicrophone
    : provider === "flow" ? "Dictate with Flow" : text.tapToSpeak;

  return <div className="dictation-field">
    {voiceFirst ? <VoiceOrb label={micLabel} listening={voice.phase === "listening"} disabled={!enabled || voice.phase === "permission" || voice.phase === "processing"} onClick={dictate} />
      : <Button type="button" variant="outline" disabled={!enabled || voice.phase === "permission" || voice.phase === "processing"} onClick={dictate}>{voice.phase === "listening" ? <Square /> : <Mic />}{micLabel}</Button>}
    <span className="sr-only" role="status">{voice.phase === "listening" ? copy.phase[1] : voice.busy ? micLabel : voiceFirst?.micOff}</span>
    {enabled && voice.needsConsent && <div className="voice-consent">
      <p>{copy.listenPrivacy}</p>
      <Button type="button" onClick={voice.acceptConsent}><Mic />{copy.allowAndSpeak}</Button>
    </div>}
    {(voice.message || provider === "flow") && <p className="dictation-message" role="status">{voice.message || copy.flowHint}</p>}
    {voice.phase === "error" && <div className="care-actions">
      <Button type="button" variant="outline" onClick={dictate}>{text.confirmRetry}</Button>
      <Button type="button" variant="outline" onClick={() => { reset(); setSetting("voiceProvider", "flow"); }}>{language === "ta" ? "குடும்ப உதவி / Wispr Flow" : "Caregiver help / Wispr Flow"}</Button>
    </div>}
    {showText && <label className="field" htmlFor={id}><span>{label}</span>
      <Textarea ref={input} id={id} value={value} disabled={!enabled} placeholder={placeholder} rows={3} maxLength={3000}
        onChange={event => onChange(event.target.value)} onPaste={event => {
          if (provider !== "flow" || !onTranscript || value.trim()) return;
          const inserted = event.clipboardData.getData("text/plain").trim();
          if (!inserted || inserted.length > 3000) return;
          event.preventDefault(); onChange(inserted); onTranscript(inserted);
        }} />
    </label>}
    {!showText && <Button type="button" variant="ghost" disabled={!enabled} onClick={() => { reset(); setTextRequested(true); }}>{voiceFirst?.textAction ?? text.useText}</Button>}
    {provider === "flow" && value.trim() && onTranscript && <Button type="button" disabled={!enabled} onClick={() => onTranscript(value)}>{reviewLabel ?? text.reviewQuestion}</Button>}
    <details className="voice-options">
      <summary>{language === "ta" ? "குடும்ப உதவி / குரல் அமைப்பு" : "Caregiver help / voice setup"}</summary>
      <label className="field"><span>{language === "ta" ? "குரல் உள்ளீடு" : "Voice input"}</span>
        <select value={provider} onChange={event => { reset(); setSetting("voiceProvider", event.target.value as typeof provider); }}>
          <option value="browser">{language === "ta" ? "உலாவி ஒலிவாங்கி" : "Browser microphone"}</option>
          <option value="flow">Wispr Flow · {language === "ta" ? "நிறுவிய செயலி" : "installed app"}</option>
          {(apiReady || provider === "wispr-api") && <option value="wispr-api" disabled={!apiReady}>Wispr API · optional</option>}
        </select>
      </label>
      {provider === "flow" && <p>{copy.flowHint}</p>}
      {state.settings.recordingConsent && <Button type="button" variant="ghost" onClick={() => { voice.reset(); setSetting("recordingConsent", false); }}>{language === "ta" ? "ஒலிவாங்கி அனுமதியை நீக்கு" : "Revoke microphone consent"}</Button>}
    </details>
  </div>;
}
