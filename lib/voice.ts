import type { Language } from "./domain";
import { speechLocales, speechSegments } from "./speech-text";

export interface VoiceResult {
  transcript: string;
  confidence?: number;
  detectedLanguage?: string;
}

interface VoiceCallbacks {
  onStarted?: () => void;
  language: Language;
  dictionary: string[];
  onInterim: (text: string) => void;
  onProcessing: () => void;
  onResult: (result: VoiceResult) => void;
  onError: (reason: "permission" | "empty" | "unavailable" | "service") => void;
  onFocus: () => void;
}

export interface VoiceSession {
  stop: () => void;
  cancel: () => void;
}

let microphoneOwner: (() => void) | undefined;
export function claimMicrophone(cancel: () => void) {
  microphoneOwner?.();
  microphoneOwner = cancel;
}
export function releaseMicrophone(cancel: () => void) {
  if (microphoneOwner === cancel) microphoneOwner = undefined;
}

export type VoiceProvider = "browser" | "flow" | "wispr-api";

export interface VoiceInputAdapter {
  id: VoiceProvider;
  available: () => boolean;
  start: (callbacks: VoiceCallbacks) => VoiceSession | undefined;
}

interface RecognitionAlternative { transcript: string; confidence: number }
interface RecognitionResult { isFinal: boolean; 0: RecognitionAlternative }
interface Recognition {
  onstart: (() => void) | null;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onend: (() => void) | null;
}

function recognitionConstructor() {
  if (typeof window === "undefined") return undefined;
  const speechWindow = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
}

const browserVoice: VoiceInputAdapter = {
  id: "browser",
  available: () => Boolean(recognitionConstructor()),
  start(callbacks) {
    const Speech = recognitionConstructor();
    if (!Speech) {
      callbacks.onError("unavailable");
      return;
    }

    const recognition = new Speech();
    let completed = false;
    let submission: VoiceResult | undefined;
    let interimText = "";
    let limit: ReturnType<typeof setTimeout>;
    let processingLimit: ReturnType<typeof setTimeout>;
    let processing = false;
    const reportProcessing = () => { if (!processing) { processing = true; callbacks.onProcessing(); } };
    recognition.lang = speechLocales[callbacks.language];
    recognition.onstart = () => { if (!completed) callbacks.onStarted?.(); };
    recognition.continuous = false;
    recognition.interimResults = true;
    const finish = () => {
      completed = true;
      clearTimeout(limit);
      clearTimeout(processingLimit);
    };
    const session: VoiceSession = {
      stop() {
        if (completed) return;
        reportProcessing();
        processingLimit = setTimeout(() => {
          if (completed) return;
          finish();
          recognition.abort();
          callbacks.onError("service");
        }, 8000);
        try {
          recognition.stop();
        } catch {
          finish();
          callbacks.onError("service");
        }
      },
      cancel() {
        if (completed) return;
        finish();
        recognition.abort();
      },
    };
    recognition.onresult = (event) => {
      if (completed) return;
      const results = Array.from(event.results);
      const final = results.filter((result) => result.isFinal);
      interimText = results.map((result) => result[0].transcript).join(" ").trim();
      callbacks.onInterim(interimText);
      if (final.length) {
        submission = {
          transcript: final.map((result) => result[0].transcript).join(" ").trim(),
          confidence: final.every((result) => Number.isFinite(result[0].confidence))
            ? Math.min(...final.map((result) => result[0].confidence))
            : undefined,
        };
      }
    };
    recognition.onerror = (event) => {
      if (completed) return;
      finish();
      if (event.error === "not-allowed" || event.error === "service-not-allowed") callbacks.onError("permission");
      else if (event.error === "no-speech") callbacks.onError("empty");
      else if (event.error === "audio-capture") callbacks.onError("unavailable");
      else callbacks.onError("service");
    };
    recognition.onend = () => {
      if (completed) return;
      finish();
      reportProcessing();
      if (submission?.transcript) callbacks.onResult(submission);
      else if (interimText) callbacks.onResult({ transcript: interimText, confidence: 0 });
      else callbacks.onError("empty");
    };

    try {
      recognition.start();
      limit = setTimeout(session.stop, 25000);
      return session;
    } catch {
      finish();
      callbacks.onError("unavailable");
    }
  },
};

const flowVoice: VoiceInputAdapter = {
  id: "flow",
  available: () => true,
  start: ({ onFocus }) => {
    onFocus();
    return undefined;
  },
};

async function wavAudio(chunks: Blob[], type: string) {
  const audio = new AudioContext();
  try {
    const input = await audio.decodeAudioData(await new Blob(chunks, { type }).arrayBuffer());
    const rate = 16000;
    const offline = new OfflineAudioContext(1, Math.max(1, Math.floor(input.duration * rate)), rate);
    const source = offline.createBufferSource();
    source.buffer = input;
    source.connect(offline.destination);
    source.start();
    const samples = (await offline.startRendering()).getChannelData(0);
    const wave = new ArrayBuffer(44 + samples.length * 2);
    const data = new DataView(wave);
    data.setUint32(0, 0x52494646);
    data.setUint32(4, wave.byteLength - 8, true);
    data.setUint32(8, 0x57415645);
    data.setUint32(12, 0x666d7420);
    data.setUint32(16, 16, true);
    data.setUint16(20, 1, true);
    data.setUint16(22, 1, true);
    data.setUint32(24, rate, true);
    data.setUint32(28, rate * 2, true);
    data.setUint16(32, 2, true);
    data.setUint16(34, 16, true);
    data.setUint32(36, 0x64617461);
    data.setUint32(40, samples.length * 2, true);
    samples.forEach((sample, index) => {
      const clipped = Math.max(-1, Math.min(1, sample));
      data.setInt16(44 + index * 2, clipped * (clipped < 0 ? 32768 : 32767), true);
    });
    return new Blob([wave], { type: "audio/wav" });
  } finally {
    await audio.close();
  }
}

const wisprVoice: VoiceInputAdapter = {
  id: "wispr-api",
  available: () => typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== "undefined",
  start(callbacks) {
    if (!wisprVoice.available()) {
      callbacks.onError("unavailable");
      return;
    }
    const controller = new AbortController();
    const chunks: Blob[] = [];
    let recorder: MediaRecorder | undefined;
    let stream: MediaStream | undefined;
    let limit: ReturnType<typeof setTimeout>;
    let processingLimit: ReturnType<typeof setTimeout>;
    const release = () => {
      clearTimeout(limit);
      stream?.getTracks().forEach((track) => track.stop());
    };
    const session: VoiceSession = {
      stop() {
        if (controller.signal.aborted) return;
        if (recorder?.state === "recording") {
          callbacks.onProcessing();
          recorder.stop();
          release();
        } else if (!recorder) {
          session.cancel();
          callbacks.onError("empty");
        }
      },
      cancel() {
        controller.abort();
        clearTimeout(processingLimit);
        if (recorder?.state === "recording") recorder.stop();
        release();
      },
    };

    async function capture() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (controller.signal.aborted) {
          release();
          return;
        }
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = () => {
          session.cancel();
          callbacks.onError("service");
        };
        recorder.onstop = async () => {
          const type = recorder?.mimeType ?? "";
          release();
          if (controller.signal.aborted) return;
          if (!chunks.length) {
            callbacks.onError("empty");
            return;
          }
          try {
            processingLimit = setTimeout(() => {
              if (!controller.signal.aborted) {
                session.cancel();
                callbacks.onError("service");
              }
            }, 20000);
            const body = new FormData();
            body.set("audio", await wavAudio(chunks, type), "synthetic-voice.wav");
            body.set("language", callbacks.language);
            body.set("dictionary", JSON.stringify(callbacks.dictionary));
            body.set("consent", "synthetic-demo");
            const response = await fetch("/api/voice", { method: "POST", body, signal: controller.signal });
            if (!response.ok) throw new Error("Voice service unavailable");
            const data: VoiceResult = await response.json();
            if (typeof data?.transcript !== "string") throw new Error("Invalid transcript");
            if (!controller.signal.aborted) {
              if (data.transcript.trim()) callbacks.onResult(data);
              else callbacks.onError("empty");
            }
          } catch {
            if (!controller.signal.aborted) callbacks.onError("service");
          } finally {
            clearTimeout(processingLimit);
          }
        };
        recorder.start();
        callbacks.onStarted?.();
        limit = setTimeout(session.stop, 25000);
      } catch (error) {
        release();
        if (!controller.signal.aborted) {
          callbacks.onError(error instanceof DOMException && error.name === "NotAllowedError" ? "permission" : "unavailable");
        }
      }
    }

    void capture();
    return session;
  },
};

export const voiceAdapters: Record<VoiceProvider, VoiceInputAdapter> = {
  browser: browserVoice, flow: flowVoice, "wispr-api": wisprVoice,
};

let playbackRequest: AbortController | undefined;
let audioManifest: Promise<Record<string, Record<string, string>>> | undefined;
let cloudPlayback: Promise<boolean> | undefined;

async function playStaticVoice(text: string, language: Language, rate: number, signal: AbortSignal) {
  audioManifest ??= fetch("/audio/manifest.json").then(response => response.ok ? response.json() : {}).catch(() => ({}));
  const manifest = await audioManifest;
  signal.throwIfAborted();
  const path = manifest?.[language]?.[text.trim()];
  if (typeof path !== "string" || !/^\/audio\/[\w/.-]+\.(?:mp3|wav|ogg)$/.test(path) || path.includes("..")) return false;
  const audio = new Audio(path);
  audio.playbackRate = rate;
  const stop = () => { audio.pause(); audio.removeAttribute("src"); };
  const release = () => signal.removeEventListener("abort", stop);
  signal.addEventListener("abort", stop, { once: true });
  audio.addEventListener("ended", release, { once: true });
  audio.addEventListener("error", release, { once: true });
  try { await audio.play(); return true; }
  catch { stop(); release(); return false; }
}

async function playNeuralVoice(text: string, language: Language, rate: number, signal: AbortSignal) {
  const response = await fetch("/api/voice/playback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, language, rate }),
    signal,
  });
  if (!response.ok) throw new Error("Neural voice unavailable");
  const blob = await response.blob();
  signal.throwIfAborted();
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  function release() {
    signal.removeEventListener("abort", stop);
    URL.revokeObjectURL(url);
  }
  function stop() {
    audio.pause();
    audio.removeAttribute("src");
    release();
  }
  signal.addEventListener("abort", stop, { once: true });
  audio.addEventListener("ended", release, { once: true });
  audio.addEventListener("error", release, { once: true });
  try {
    await audio.play();
  } catch (error) {
    stop();
    throw error;
  }
}

function speakWithBrowser(segments: ReturnType<typeof speechSegments>, rate: number, onError: () => void, localOnly = true) {
  const engine = window.speechSynthesis;
  if (!engine) return false;
  const voices = engine.getVoices().filter((voice) => !localOnly || voice.localService);
  const utterances: SpeechSynthesisUtterance[] = [];
  for (const segment of segments) {
    const locale = speechLocales[segment.language];
    const base = locale.split("-")[0];
    const matching = voices.filter((voice) => voice.lang.toLowerCase().split("-")[0] === base);
    const preferred = matching.filter((voice) => /\b(?:natural|neural|premium|enhanced)\b/i.test(voice.name));
    const voice = preferred.find((entry) => entry.lang.toLowerCase() === locale.toLowerCase())
      ?? matching.find((entry) => entry.lang.toLowerCase() === locale.toLowerCase())
      ?? preferred[0] ?? matching[0];
    if (!voice) return false;
    const utterance = new SpeechSynthesisUtterance(segment.text.trim());
    utterance.lang = voice.lang;
    utterance.rate = rate;
    utterance.voice = voice;
    utterance.onerror = (event) => {
      if (event.error !== "interrupted" && event.error !== "canceled") onError();
    };
    utterances.push(utterance);
  }
  utterances.forEach((utterance) => engine.speak(utterance));
  return true;
}

export function speakText(text: string, language: Language, rate: number, onError: () => void) {
  microphoneOwner?.();
  stopSpeech();
  if (typeof window === "undefined") {
    onError();
    return;
  }
  const segments = speechSegments(text.trim(), language);
  if (!segments.length) return;
  const request = new AbortController();
  playbackRequest = request;
  void (async () => {
    if (await playStaticVoice(text, language, rate, request.signal) || request.signal.aborted) return;
    if (speakWithBrowser(segments, rate, onError)) return;
    cloudPlayback ??= fetch("/api/voice/playback").then(response => response.ok ? response.json() as Promise<{ available?: boolean }> : { available: false }).then(data => data.available === true).catch(() => false);
    if (await cloudPlayback && !request.signal.aborted) {
      try { await playNeuralVoice(text, language, rate, request.signal); return; } catch { /* device fallback below */ }
    }
    if (!request.signal.aborted && !speakWithBrowser(segments, rate, onError, false)) onError();
  })().catch(() => { if (!request.signal.aborted) onError(); });
}

export function stopSpeech() {
  playbackRequest?.abort();
  playbackRequest = undefined;
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}
