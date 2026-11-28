import type { Language } from "./domain";

export const speechLocales = {
  en: "en-IN", ta: "ta-IN", hi: "hi-IN", hinglish: "hi-IN",
} satisfies Record<Language, string>;

function scriptLanguage(text: string): "ta" | "hi" | undefined {
  if (/\p{Script=Tamil}/u.test(text)) return "ta";
  if (/\p{Script=Devanagari}/u.test(text)) return "hi";
}

export function transcriptLanguage(text: string, preferred: Language): Language {
  return scriptLanguage(text) ?? preferred;
}

export function speechSegments(text: string, language: Language) {
  const segments: { text: string; language: Language }[] = [];
  for (const word of text.match(/\S+\s*|\s+/g) ?? []) {
    const previous = segments.at(-1);
    const spoken = scriptLanguage(word) ?? (/\p{Script=Latin}/u.test(word)
      ? language === "hinglish" ? "hinglish" : "en"
      : previous?.language ?? language);
    if (previous?.language === spoken) previous.text += word;
    else segments.push({ text: word, language: spoken });
  }
  return segments;
}
