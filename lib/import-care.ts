import type { CareItem, SourceRef } from './domain';

export const CARE_KINDS: ReadonlyArray<{ value: CareItem['kind']; label: string }> = [
  { value: 'medication', label: 'Medication' },
  { value: 'appointment', label: 'Appointment' },
  { value: 'precaution', label: 'Precaution' },
  { value: 'warning', label: 'Warning sign' },
  { value: 'duty', label: 'Caregiver duty' },
];

export const SOURCE_TEXT_LIMIT = 32_000;

const headingKinds: Record<string, CareItem['kind']> = {
  medication: 'medication', medications: 'medication', medicine: 'medication', medicines: 'medication',
  appointment: 'appointment', appointments: 'appointment', 'follow-up': 'appointment', 'follow up': 'appointment',
  precaution: 'precaution', precautions: 'precaution', activity: 'precaution',
  'warning sign': 'warning', 'warning signs': 'warning', warning: 'warning',
  duty: 'duty', duties: 'duty', responsibility: 'duty', responsibilities: 'duty', 'caregiver duty': 'duty',
};

const dosePattern = /\b\d+(?:\.\d+)?\s*(?:mg|mcg|g|mL|tablets?|capsules?|puffs?|drops?|units?)\b/i;
const timingPattern = /\b(?:(?:once|twice|three times) (?:a day|daily)|every (?:\d+ )?(?:hours?|days?|mornings?|evenings?)|(?:in the |each |every |this )?(?:morning|afternoon|evening)(?: and (?:in the |at )?(?:morning|afternoon|evening|night))?|(?:at )?(?:bedtime|night)|(?:before|with|after) (?:breakfast|lunch|dinner|food|meals)|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|\d{1,2}:\d{2})\b/gi;
const medicationPattern = /^(?:please\s+)?(?:take|give|continue|start|resume)\s+(?:the\s+)?(.+?)\s+(?=\d+(?:\.\d+)?\s*(?:mg|mcg|g|mL|tablets?|capsules?|puffs?|drops?|units?)\b)/i;
const medicationLabelPattern = /^(.+?)(?=\s+\d+(?:\.\d+)?\s*(?:mg|mcg|g|mL|tablets?|capsules?|puffs?|drops?|units?)\b|\s*[,;|]|\s*\s[-–—]\s|$)/i;
const medicationCountPrefix = /^(?:(?:\d+(?:[./]\d+)?|one|two|three|four|half(?: an?)?|an?)\s+(?:tablets?|capsules?|puffs?|drops?|units?)\s+(?:of\s+)?|(?:one|two|three|four|half(?: an?)?)(?:\s+|$))/i;
const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const transcriptPrefix = /^(?:(\d{1,2}:\d{2}(?::\d{2})?)\s+)?(?:(clinician|doctor|provider|nurse|patient|caregiver)\s*:\s*)?/i;
const isFamilyStatement = (prefix: RegExpMatchArray | null) => ['patient', 'caregiver'].includes(prefix?.[2]?.toLowerCase() ?? '');
const titleCaseFirst = (value: string) => value.replace(/^([a-z])/, character => character.toUpperCase());

export function explicitDate(text: string): string | undefined {
  const numeric = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (numeric) return isoDate(+numeric[1], +numeric[2], +numeric[3]);

  const monthPattern = monthNames.map(month => `${month.slice(0, 3)}(?:${month.slice(3)})?`).join('|');
  const byMonth = text.match(new RegExp(`\\b(${monthPattern})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i'));
  if (byMonth) return isoDate(+byMonth[3], monthNumber(byMonth[1]), +byMonth[2]);

  const byDay = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthPattern})\\.?,?\\s+(\\d{4})\\b`, 'i'));
  if (byDay) return isoDate(+byDay[3], monthNumber(byDay[2]), +byDay[1]);
}

function monthNumber(name: string) {
  return monthNames.findIndex(month => month.toLowerCase().startsWith(name.toLowerCase())) + 1;
}

function isoDate(year: number, month: number, day: number) {
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === iso) return iso;
}

function conventionalKind(instruction: string): CareItem['kind'] | undefined {
  if (medicationPattern.test(instruction)) return 'medication';
  if (/^(?:seek|call|get) (?:emergency|urgent|immediate)(?: medical)? (?:help|care|services)\b/i.test(instruction)) return 'warning';
  if (/^(?:rest|avoid|keep|limit|do not bend|do not lift)\b/i.test(instruction)) return 'precaution';
  if (/^(?:caregiver|family)\b.*\b(?:will|should|must)\b/i.test(instruction)) return 'duty';
  if (/\b(?:follow[- ]?up|appointment)\b/i.test(instruction)) return 'appointment';
}

function titleFrom(kind: CareItem['kind'], instruction: string) {
  if (kind === 'medication') {
    const title = instruction.match(medicationPattern)?.[1] ?? instruction.match(medicationLabelPattern)?.[1] ?? '';
    return title.replace(medicationCountPrefix, '').replace(/^(?:an?|the)\s+/i, '').trim();
  }
  if (kind === 'appointment') {
    if (/\bfollow[- ]?up\b/i.test(instruction)) return 'Follow-up appointment';
    const clinic = instruction.match(/^(.+?)\s+(?:on\s+\d|on\s+[A-Z][a-z]{2,8}\s+\d|on\s+[A-Z][a-z]{2,8},|\d{4}-\d{2}-\d{2})/i)?.[1];
    if (clinic && clinic.length < 50 && !/^on\b/i.test(clinic)) return clinic.trim();
    return 'Follow-up appointment';
  }
  return instruction.split(/\s[-–—]\s|:/, 1)[0].replace(/[.!?]+$/, '').slice(0, 90).trim();
}

export function missingFields(item: CareItem): string[] {
  const missing: string[] = [];
  if (!item.title.trim()) missing.push('title');
  if (!item.instruction.trim()) missing.push('instruction');
  if (item.kind === 'medication') {
    if (!item.dosage?.trim()) missing.push('dosage');
    if (!item.timing?.trim()) missing.push('timing');
  }
  if (item.kind === 'appointment' && !item.date) missing.push('appointment date');
  if (item.kind === 'warning' && !item.keywords?.some(value => value.trim())) missing.push('warning phrase');
  return missing;
}

function makeCandidate(kind: CareItem['kind'], instruction: string, source: SourceRef, quote: string, line: number, locator = `Line ${line}`): CareItem {
  const candidate: CareItem = {
    id: `${source.id}-line-${line}`,
    kind,
    title: titleFrom(kind, instruction),
    instruction,
    sourceRefs: [{ ...source, quote, locator }],
  };
  if (kind === 'medication') candidate.dosage = instruction.match(dosePattern)?.[0];
  if (kind === 'medication' || kind === 'appointment') {
    const timings = instruction.match(timingPattern) ?? [];
    const timing = kind === 'medication' ? timings.join(', ') : timings[0];
    candidate.timing = timing ? titleCaseFirst(timing.replace(/^in the /i, '').replace(/ and (?:in the |at )/gi, ' and ')) : undefined;
  }
  if (kind === 'appointment') candidate.date = explicitDate(instruction);
  if (kind === 'warning') {
    const clause = instruction.match(/\bif (?:you (?:have|notice|experience|develop)|there is)\s+([^.!?]+)/i)?.[1];
    if (clause) {
      candidate.keywords = clause.split(/\s+or\s+/i).map(phrase => phrase.trim()).filter(Boolean);
      candidate.title = titleCaseFirst(clause.trim()).slice(0, 90);
    }
  }
  candidate.review = missingFields(candidate).length ? 'missing' : 'uncertain';
  return candidate;
}

export function parseSource(source: SourceRef): CareItem[] {
  const items: CareItem[] = [];
  let section: CareItem['kind'] | undefined;
  for (const [index, rawLine] of source.quote.split(/\r?\n/).entries()) {
    const quote = rawLine.trim();
    const prefix = source.kind === 'transcript' ? quote.match(transcriptPrefix) : null;
    if (isFamilyStatement(prefix)) continue;
    const line = quote.slice(prefix?.[0]?.length ?? 0).replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim();
    if (!line) continue;

    const header = line.match(/^([^:]{1,40}):\s*(.*)$/);
    const heading = header?.[1].toLowerCase().trim() ?? '';
    const explicitKind = Object.hasOwn(headingKinds, heading) ? headingKinds[heading] : undefined;
    if (explicitKind && header && !header[2].trim()) {
      section = explicitKind;
      continue;
    }

    const kind = explicitKind || conventionalKind(line) || section;
    if (kind) items.push(makeCandidate(kind, explicitKind && header ? header[2].trim() : line, source, quote, index + 1, prefix?.[1]));
    if (items.length === 100) break;
  }
  return items;
}

export function groundedCandidates(source: SourceRef, modelItems: unknown): CareItem[] {
  if (!Array.isArray(modelItems)) return [];

  const seenLines = new Set<number>();
  const lines = source.quote.split(/\r?\n/);
  const candidates: CareItem[] = [];
  for (const entry of modelItems.slice(0, 100)) {
    if (!entry || typeof entry !== 'object' || typeof entry.quote !== 'string' || typeof entry.kind !== 'string') continue;
    const kind = CARE_KINDS.find(option => option.value === entry.kind)?.value;
    const quote = entry.quote.trim();
    if (!kind || !quote) continue;

    // Require exact matches to source lines and derive critical fields locally.
    const line = lines.findIndex(text => text.trim() === quote);
    if (line < 0 || seenLines.has(line)) continue;
    const prefix = source.kind === 'transcript' ? quote.match(transcriptPrefix) : null;
    if (isFamilyStatement(prefix)) continue;
    seenLines.add(line);
    candidates.push(makeCandidate(kind, quote.slice(prefix?.[0]?.length ?? 0), source, quote, line + 1, prefix?.[1]));
  }
  return candidates;
}
