import type { CarePlan } from "@/lib/domain";

const clinicalTerms: Record<string, string> = {
  amoxicillin: "uh-mok-sih-sil-in",
  medication: "med-ih-kay-shun",
  appointment: "uh-point-ment",
  "follow-up": "fol-oh up",
  "shortness of breath": "short-ness of breth",
  bleeding: "bleed-ing",
  dizziness: "diz-ee-ness",
  nausea: "naw-zee-uh",
  incision: "in-sih-zhun",
  "wound care": "woond kair",
};

function pronunciationFor(name: string) {
  return Object.hasOwn(clinicalTerms, name) ? clinicalTerms[name] : "";
}

export function medicalTerms(plan: CarePlan | null | undefined) {
  if (!plan) return [];
  const terms = new Set<string>();
  for (const item of plan.items) {
    const title = item.title.trim();
    if (item.kind === "medication") {
      const name = title.split(/\s+\d|\s*[[(,;:]/, 1)[0].trim();
      if (/^[\p{L}][\p{L}-]{1,34}$/u.test(name)) terms.add(name.toLowerCase());
    }
    if (item.kind === "appointment") terms.add("follow-up");
    for (const term of Object.keys(clinicalTerms)) {
      if (`${title} ${item.instruction}`.toLowerCase().includes(term)) terms.add(term);
    }
  }
  return [...terms].sort().map((name) => ({ name, pronunciation: pronunciationFor(name) }));
}

type MedicalTerm = ReturnType<typeof medicalTerms>[number];

export interface DictionarySnapshot {
  version: number;
  entries: MedicalTerm[];
}

export function planDictionary(plan: CarePlan | null | undefined, participantNames: string[]): DictionarySnapshot | null {
  if (!plan) return null;
  const nameWords = new Set(participantNames.flatMap((name) => name.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? []));
  const entries = medicalTerms(plan).filter(({ name }) => {
    const words = name.match(/[\p{L}\p{M}]+/gu) ?? [];
    return !words.some((word) => nameWords.has(word) || ["mg", "ml", "mcg", "tablet", "capsule"].includes(word));
  }).slice(0, 40);
  return { version: plan.version, entries };
}

export function parseDictionary(raw: string | null): DictionarySnapshot | null {
  if (!raw || raw.length > 2800) return null;
  try {
    const value = JSON.parse(raw) as { version?: number; entries?: unknown[] };
    if (typeof value.version !== "number" || !Number.isSafeInteger(value.version) || value.version < 1
      || !Array.isArray(value.entries) || value.entries.length > 40) return null;
    const entries = value.entries.flatMap((entry) => {
      if (typeof entry !== "string" || !/^[\p{L}][\p{L}\p{M} -]{1,44}$/u.test(entry)
        || /\b(?:mg|ml|mcg|tablet|capsule)\b/i.test(entry)) return [];
      return [{ name: entry, pronunciation: pronunciationFor(entry) }];
    });
    return { version: value.version, entries };
  } catch {
    return null;
  }
}

export function dictionaryPayload(dictionary: DictionarySnapshot) {
  return JSON.stringify({ version: dictionary.version, entries: dictionary.entries.map((entry) => entry.name) });
}

export function downloadDictionary(dictionary: DictionarySnapshot | null) {
  if (!dictionary?.entries.length) return false;
  // Flow imports one vocabulary word or a pronunciation-to-word correction per row.
  const csv = dictionary.entries.flatMap(({ name, pronunciation }) =>
    pronunciation ? [name, `${pronunciation},${name}`] : [name]).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `carerelay-medical-dictionary-v${dictionary.version}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
