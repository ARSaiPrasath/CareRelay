import { NextResponse } from "next/server";
import { z } from "zod";
import { googleCloudConfigured, googleCloudHeaders } from "@/lib/google-cloud";
import { pilotEnabled } from "@/lib/pilot-mode";
import { authorizeProviderCall, sameOrigin, pilotIdentity, pilotDatabase, getMembership } from "@/lib/pilot-server";
import { speechLocales, speechSegments } from "@/lib/speech-text";

const playback = z.object({
  text: z.string().trim().min(1).max(6000),
  language: z.enum(Object.keys(speechLocales) as [keyof typeof speechLocales, ...(keyof typeof speechLocales)[]]),
  rate: z.union([z.literal(0.8), z.literal(1)]),
});

const synthesizeUrl = "https://texttospeech.googleapis.com/v1/text:synthesize";

export async function GET() {
  let available = false;
  if (pilotEnabled && googleCloudConfigured()) {
    try {
      const user = await pilotIdentity();
      available = Boolean(user && await getMembership(pilotDatabase(), user.id));
    } catch { /* Unconfigured or signed-out sessions use local playback. */ }
  }
  return NextResponse.json({ available }, { headers: { "Cache-Control": "private, no-store" } });
}

function escapeXml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export async function POST(request: Request) {
  if (!pilotEnabled) return NextResponse.json({ error: "Neural voice is unavailable." }, { status: 503 });
  if (!sameOrigin(request)) return NextResponse.json({ error: "Cross-origin requests are unavailable." }, { status: 403 });

  if (!googleCloudConfigured()) {
    return NextResponse.json({ error: "Neural voice is unavailable." }, { status: 503 });
  }

  if (Number(request.headers.get("content-length")) > 25000) {
    return NextResponse.json({ error: "The speech request is too large." }, { status: 413 });
  }
  const parsed = playback.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Speech playback needs valid text, language, and speed." }, { status: 400 });
  }

  const { text, language, rate } = parsed.data;
  const parts = speechSegments(text, language).map((segment) =>
    `<voice name="${speechLocales[segment.language]}-Wavenet-A">${escapeXml(segment.text)}</voice>`,
  );
  const ssml = `<speak>${parts.join("")}</speak>`;
  if (Buffer.byteLength(ssml) > 5000) {
    return NextResponse.json({ error: "This passage is too long to play at once." }, { status: 413 });
  }
  const rejected = await authorizeProviderCall(request, "voice");
  if (rejected) return rejected;
  try {
    const speech = await fetch(synthesizeUrl, {
      method: "POST",
      headers: await googleCloudHeaders(synthesizeUrl),
      body: JSON.stringify({
        input: { ssml },
        voice: { languageCode: speechLocales[language], name: `${speechLocales[language]}-Wavenet-A` },
        audioConfig: { audioEncoding: "MP3", speakingRate: rate },
      }),
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
    });
    if (speech.ok) {
      const result: { audioContent?: unknown } = await speech.json();
      if (typeof result.audioContent === "string" && result.audioContent) {
        return new Response(Buffer.from(result.audioContent, "base64"), {
          headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
        });
      }
    }
  } catch {
    // The client can try a matching browser voice if the provider is unavailable.
  }
  return NextResponse.json({ error: "Neural voice could not generate audio." }, { status: 502 });
}
