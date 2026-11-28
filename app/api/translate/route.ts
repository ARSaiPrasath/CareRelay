import { z } from "zod";
import { googleCloudConfigured, googleCloudHeaders } from "@/lib/google-cloud";
import { pilotEnabled } from "@/lib/pilot-mode";
import { authorizeProviderCall, pilotResponse, sameOrigin } from "@/lib/pilot-server";

const translateUrl = "https://translation.googleapis.com/language/translate/v2";
const requestBody = z.object({ text: z.string().trim().min(1).max(2500) });
const translationResponse = z.object({
  data: z.object({ translations: z.tuple([z.object({ translatedText: z.string().trim().min(1).max(2500) })]) }),
});

export async function POST(request: Request) {
  if (!pilotEnabled || !googleCloudConfigured()) return pilotResponse({ error: "Google translation is unavailable." }, 503);
  if (!sameOrigin(request)) return pilotResponse({ error: "Cross-origin requests are unavailable." }, 403);
  if (Number(request.headers.get("content-length")) > 16000) return pilotResponse({ error: "The instruction is too long." }, 413);
  const parsed = requestBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return pilotResponse({ error: "A care instruction is required." }, 400);

  const rejected = await authorizeProviderCall(request, "extract");
  if (rejected) return rejected;

  try {
    const result = await fetch(translateUrl, {
      method: "POST",
      headers: await googleCloudHeaders(translateUrl),
      body: JSON.stringify({ q: parsed.data.text, target: "ta", format: "text" }),
      cache: "no-store",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
    });
    if (result.ok) {
      const translation = translationResponse.parse(await result.json()).data.translations[0].translatedText;
      return pilotResponse({ translation });
    }
  } catch {
    // The clinician can still enter the translation by hand.
  }
  return pilotResponse({ error: "Google Translate could not draft Tamil wording." }, 502);
}
