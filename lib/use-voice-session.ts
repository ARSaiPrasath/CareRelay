"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { activePlan, type Language } from "./domain";
import { useCareRelay } from "./store";
import { planDictionary } from "./companion";
import { claimMicrophone, releaseMicrophone, speakText, stopSpeech, voiceAdapters, type VoiceProvider, type VoiceResult, type VoiceSession } from "./voice";
import { voiceCopy } from "./voice-copy";

type Phase = "idle" | "permission" | "listening" | "processing" | "confirm" | "error";
type ErrorReason = "empty" | "permission" | "unavailable" | "service";
type Capture = {
  onResult: (result: VoiceResult) => void;
  onFocus?: () => void;
  onInterim?: (text: string) => void;
  onProcessing?: () => void;
  onError?: (reason: ErrorReason) => void;
};

function cue(stop = false) {
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = stop ? 440 : 660;
    gain.gain.value = 0.06;
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.1);
    oscillator.onended = () => { void context.close(); };
  } catch { /* Visual state remains available if audio is blocked. */ }
}

export function useVoiceSession(language: Language) {
  const { state, role, setSetting } = useCareRelay();
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("");
  const [needsConsent, setNeedsConsent] = useState(false);
  const [failures, setFailures] = useState(0);
  const session = useRef<VoiceSession>(undefined);
  const generation = useRef(0);
  const pending = useRef<{ capture: Capture; provider: VoiceProvider }>(undefined);
  const consent = useRef(state.settings.recordingConsent);
  consent.current = state.settings.recordingConsent;
  const copy = voiceCopy[language];

  const cancel = useCallback(() => {
    generation.current++;
    session.current?.cancel();
    session.current = undefined;
    setPhase("idle");
    releaseMicrophone(cancel);
  }, []);

  const reset = useCallback(() => {
    cancel();
    setMessage("");
    setNeedsConsent(false);
    pending.current = undefined;
  }, [cancel]);

  useEffect(() => {
    setPhase("idle");
    setMessage("");
    setNeedsConsent(false);
    pending.current = undefined;
    return cancel;
  }, [cancel, language, role, state.settings.voiceProvider]);

  useEffect(() => {
    if (!state.settings.recordingConsent) { cancel(); setPhase("idle"); }
  }, [cancel, state.settings.recordingConsent]);

  function start(capture: Capture, provider = state.settings.voiceProvider, allowed = consent.current) {
    cancel();
    stopSpeech();
    setMessage("");
    if (provider === "flow") {
      setPhase("idle");
      setMessage(copy.flowHint);
      capture.onFocus?.();
      return;
    }
    if (!allowed) {
      pending.current = { capture, provider };
      setNeedsConsent(true);
      setPhase("idle");
      setMessage(copy.listenPrivacy);
      speakText(copy.listenPrivacy, language, state.settings.playbackSpeed, () => undefined);
      return;
    }
    setNeedsConsent(false);
    const token = generation.current;
    claimMicrophone(cancel);
    setPhase("permission");
    const dictionary = state.settings.contextAwareness ? planDictionary(activePlan(state), state.participants.map(person => person.name)) : null;
    const active = () => token === generation.current;
    const fail = (reason: ErrorReason) => {
      if (!active()) return;
      cancel();
      setPhase("error");
      setFailures(count => count + 1);
      const text = ({ empty: copy.silence, permission: copy.micDenied, unavailable: copy.unavailable, service: provider === "wispr-api" ? copy.wisprService : copy.service })[reason];
      setMessage(text);
      speakText(text, language, state.settings.playbackSpeed, () => undefined);
      capture.onError?.(reason);
    };
    const created = voiceAdapters[provider].start({
      language, dictionary: dictionary?.entries.map(entry => entry.name) ?? [],
      onStarted() { if (active()) { setPhase("listening"); cue(); } },
      onFocus: () => capture.onFocus?.(),
      onInterim: text => { if (active()) capture.onInterim?.(text); },
      onProcessing() { if (active()) { setPhase("processing"); cue(true); capture.onProcessing?.(); } },
      onError: fail,
      onResult(result) {
        if (!active()) return;
        if (!result.transcript?.trim()) { fail("empty"); return; }
        cancel();
        setPhase("confirm");
        setFailures(0);
        capture.onResult(result);
      },
    });
    if (active()) session.current = created;
    else created?.cancel();
  }

  return {
    phase, message, needsConsent, failures,
    busy: phase === "permission" || phase === "listening" || phase === "processing",
    start,
    stop() { session.current?.stop(); },
    cancel,
    reset,
    acceptConsent() {
      consent.current = true;
      setSetting("recordingConsent", true);
      const next = pending.current;
      pending.current = undefined;
      if (next) start(next.capture, next.provider, true);
    },
  };
}
