import { NextResponse } from "next/server";
import { pilotEnabled } from "@/lib/pilot-mode";
import { authorizeProviderCall, sameOrigin } from "@/lib/pilot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maximumRequestBytes = 2 * 1024 * 1024;
const providerUrl = "https://platform-api.wisprflow.ai/api/v1/dash/api";
const languages: Record<string, string[]> = {
  en: ["en"], ta: ["ta", "en"], hi: ["hi", "en"], hinglish: ["hi", "en"],
};

export function GET() {
  return NextResponse.json({ available: Boolean(process.env.WISPR_API_KEY?.trim()) });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && !sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-origin requests are unavailable." }, { status: 403 });
  }
  const key = process.env.WISPR_API_KEY?.trim();
  if (!key) return NextResponse.json({ error: "Wispr API is disabled." }, { status: 503 });
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "Recordings must come from CareRelay." }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (!contentLength || contentLength > maximumRequestBytes) {
    return NextResponse.json({ error: "The recording is missing or too large." }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "The recording could not be read." }, { status: 400 });
  }

  const audio = form.get("audio");
  const language = form.get("language");
  const consent = form.get("consent");
  if (!(audio instanceof Blob) || audio.type !== "audio/wav" || audio.size < 46
    || audio.size > maximumRequestBytes || typeof language !== "string"
    || !Object.hasOwn(languages, language) || consent !== "synthetic-demo") {
    return NextResponse.json({ error: "A synthetic WAV recording, consent, and supported language are required." }, { status: 400 });
  }

  let dictionary: string[] = [];
  try {
    const terms: unknown = JSON.parse(String(form.get("dictionary") ?? "[]"));
    if (Array.isArray(terms)) {
      dictionary = terms.filter((term): term is string =>
        typeof term === "string" && /^[\p{L}\p{M} '-]{2,45}$/u.test(term) && !/\b(mg|mcg|ml)\b/i.test(term)).slice(0, 20);
    }
  } catch {
    return NextResponse.json({ error: "The dictionary could not be read." }, { status: 400 });
  }

  try {
    const bytes = Buffer.from(await audio.arrayBuffer());
    if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE"
      || bytes.readUInt32LE(24) !== 16000) {
      return NextResponse.json({ error: "The recording must be a 16 kHz WAV file." }, { status: 400 });
    }
    if (pilotEnabled) {
      const rejected = await authorizeProviderCall(request, "voice");
      if (rejected) return rejected;
    }
    const response = await fetch(providerUrl, {
      method: "POST",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        audio: bytes.toString("base64"),
        language: languages[language],
        context: {
          app: { name: "CareRelay", type: "other" },
          dictionary_context: dictionary,
        },
      }),
    });
    if (!response.ok) return NextResponse.json({ error: "Wispr transcription is temporarily unavailable." }, { status: 502 });
    const result: { text?: unknown; detected_language?: unknown } = await response.json();
    if (typeof result.text !== "string") throw new Error("Unexpected transcription response");
    return NextResponse.json({
      transcript: result.text.trim(),
      detectedLanguage: typeof result.detected_language === "string" ? result.detected_language : undefined,
    });
  } catch {
    return NextResponse.json({ error: "Wispr transcription is temporarily unavailable." }, { status: 502 });
  }
}
