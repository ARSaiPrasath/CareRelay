import type { CareItem, Language } from "./domain";

export type Comprehension = "understood" | "incorrect" | "incomplete" | "uncertain";
export type MissingDetail = "medicine" | "dose" | "timing" | "date" | "time" | "instruction";

export interface AssessmentResult {
  status: Comprehension;
  details: MissingDetail[];
}

const digitSets = ["०१२३४५६७८९", "௦௧௨௩௪௫௬௭௮௯", "٠١٢٣٤٥٦٧٨٩"];
const numberWords: Array<[RegExp, string]> = [
  [/ஐநூறு|ஐந்நூறு|ஐந்து\s*நூறு/giu, "500"],
  [/\bfive hundred\b|\bpaanch sau\b|\bpanch sau\b|पाँच सौ|पांच सौ|ஐந்நூறு|ஐநூறு|ஐந்து நூறு/giu, "500"],
  [/\btwo hundred(?: and)? fifty\b|\bdhai sau\b|ढाई सौ|இருநூற்று ஐம்பது/giu, "250"],
  [/\bone thousand\b|\bek hazaar\b|एक हज़ार|ஒரு ஆயிரம்/giu, "1000"],
  [/\btwo times\b|\bdo baar\b|दो बार|இரண்டு முறை/giu, "twice"],
  [/\bone time\b|\bek baar\b|एक बार|ஒரு முறை/giu, "once"],
];

function normalize(text: string) {
  let result = text.normalize("NFKC").toLowerCase();
  for (const digits of digitSets) {
    for (const [index, digit] of [...digits].entries()) result = result.replaceAll(digit, String(index));
  }
  for (const [pattern, value] of numberWords) result = result.replace(pattern, value);
  return result.replace(/[–—]/gu, "-").trim();
}

const timeAliases = {
  morning: /\bmorning\b|\bkaalai\b|\bkalai\b|\bsubah\b|\bsavera\b|सुबह|सवेरे|காலை/iu,
  afternoon: /\bafternoon\b|\bdopehar\b|\bdopahar\b|दोपहर|மதியம்|பிற்பகல்/iu,
  evening: /\bevening\b|\bshaam\b|\bsham\b|शाम|संध्या|மாலை/iu,
  night: /\bnight\b|\braat\b|\braath?iri\b|रात|இரவு|ராத்திரி/iu,
  breakfast: /\bbreakfast\b|\bnashta\b|नाश्त|காலை உணவ/iu,
  dinner: /\bdinner\b|\brat ka khana\b|\braat ka khaana\b|रात का खाना|இரவு உணவ/iu,
  before: /\bbefore\b|\bmun(?:naadi)?\b|\bpehle\b|पहले|முன்/iu,
  after: /\bafter\b|\b(?:apparam|appuram|piragu)\b|\bbaad\b|बाद|பின்|பிறகு|கழித்து|அப்புறம்/iu,
  withFood: /\bwith (?:food|meals?|breakfast|dinner)\b|खाने के साथ|உணவுடன்/iu,
  once: /\bonce\b/iu,
  twice: /\btwice\b/iu,
};

const months = [
  "jan(?:uary)?|जनवरी|janvari|ஜனவரி",
  "feb(?:ruary)?|फ़रवरी|फरवरी|farvari|பிப்ரவரி",
  "mar(?:ch)?|मार्च|மார்ச்",
  "apr(?:il)?|अप्रैल|ஏப்ரல்",
  "may|मई|மே",
  "jun(?:e)?|जून|ஜூன்",
  "jul(?:y)?|जुलाई|ஜூலை",
  "aug(?:ust)?|अगस्त|ஆகஸ்ட்",
  "sep(?:tember|t)?|सितंबर|सितम्बर|செப்டம்பர்",
  "oct(?:ober)?|अक्टूबर|அக்டோபர்",
  "nov(?:ember)?|नवंबर|नवम्बर|நவம்பர்",
  "dec(?:ember)?|दिसंबर|दिसम्बर|disambar|decembar|டிசம்பர்",
];

interface RecalledDate { month: number; day: number; year?: number }

function dates(text: string): RecalledDate[] {
  const matches: RecalledDate[] = [];
  const readable = text.replace(/\b(first|second|third|fourth|fifth)\b|तीन|மூன்றாம்|மூணு/giu,
    (word) => String(({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5 } as Record<string, number>)[word] ?? 3));
  for (const match of readable.matchAll(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g)) {
    matches.push({ year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) });
  }
  for (const match of readable.matchAll(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?(?=\D|$)/g)) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = match[3] ? Number(match[3]) + (match[3].length === 2 ? 2000 : 0) : undefined;
    if (day <= 31 && month <= 12) matches.push({ day, month, year });
  }
  months.forEach((month, index) => {
    const name = "(?<![\\p{L}\\p{M}])(?:" + month + ")(?![\\p{L}\\p{M}])";
    const day = "(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)";
    const separator = "[\\s,-]*(?:(?:of|को|की|ஆம்)\\s*)?";
    const year = "(?:[\\s,-]+(20\\d{2}))?";
    for (const pattern of [name + separator + day + year, day + separator + name + year]) {
      for (const match of readable.matchAll(new RegExp(pattern, "giu"))) {
        matches.push({ day: Number(match[1]), month: index + 1, year: match[2] ? Number(match[2]) : undefined });
      }
    }
  });
  return matches.filter((match) => match.day > 0 && match.day <= 31 && match.month > 0 && match.month <= 12);
}

function clockTimes(text: string) {
  const readable = text.replace(/(காலை|மாலை|இரவு|மதியம்)\s*(\d{1,2})\s*மணி/gu, (_, part, hour) => `${hour} ${part === "காலை" ? "am" : "pm"}`);
  return Array.from(readable.matchAll(/\b(\d{1,2}):(\d{2})(?:\s*(am|pm|a\.m\.|p\.m\.))?(?!\d)|\b(\d{1,2})\s*(am|pm|a\.m\.|p\.m\.)(?![\p{L}\p{M}])/giu), (match) => {
    const hours = Number(match[1] ?? match[4]);
    const minutes = Number(match[2] ?? "00");
    const suffix = (match[3] ?? match[5] ?? "").replaceAll(".", "");
    return {
      hours: suffix ? hours % 12 + (suffix === "pm" ? 12 : 0) : hours,
      minutes,
      ambiguous: !suffix && hours > 0 && hours < 12,
      valid: !suffix || (hours > 0 && hours <= 12),
    };
  }).filter((time) => time.valid && time.hours < 24 && time.minutes < 60);
}

function doses(text: string) {
  return Array.from(text.matchAll(/(?<!\d)(\d+(?:\.\d+)?)\s*(?:-?\s*)?(milligrams?|micrograms?|grams?|millilit(?:er|re)s?|mcg|µg|μg|mg|ml|g|मिलीग्राम|मिग्रा|एमजी|मि\.?\s?ग्रा|மில்லிகிராம்|மிகி|மி\.?\s?கி)(?![\p{L}\p{M}])/giu), (match) => {
    const amount = Number(match[1]);
    const unit = match[2];
    if (/^(?:g|grams?)$/i.test(unit)) return "mg:" + amount * 1000;
    if (/^(?:mcg|µg|μg|micrograms?)$/i.test(unit)) return "mg:" + amount / 1000;
    if (/^(?:ml|millilit)/i.test(unit)) return "ml:" + amount;
    return "mg:" + amount;
  });
}

const countWords: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, ek: 1, do: 2, teen: 3, char: 4,
  एक: 1, दो: 2, तीन: 3, ஒரு: 1, ஒன்று: 1, இரண்டு: 2, மூன்று: 3,
};

function pillCounts(text: string) {
  return Array.from(text.matchAll(/(?<![\p{L}\p{M}\p{N}])(\d+|one|two|three|four|five|ek|do|teen|char|एक|दो|तीन|ஒரு|ஒன்று|இரண்டு|மூன்று)\s+(?:(?:\d+(?:\.\d+)?)\s*(?:mg|mcg|g)\s+)?(?:tablets?|capsules?|pills?|goli|गोली|गोलियाँ|மாத்திரை|மாத்திரைகள்)(?![\p{L}\p{M}])/giu),
    (match) => countWords[match[1]] ?? Number(match[1]));
}

const medicineAliases: Record<string, RegExp> = {
  amoxicillin: /\bamox(?:i|y)?cill?in\b|अमॉक्सिसिलिन|अमोक्सिसिलिन|அமோக்சிசிலின்|அமோக்ஸிசிலின்/iu,
  metformin: /\bmetformin\b|मेटफॉर्मिन|மெட்ஃ?பார்மின்|மெட்பார்மின்/iu,
};

const negatedAction = /\b(?:won['’]?t|do(?:es)?n['’]?t|will not|do not|never|skip(?:ping)?)\s+(?:(?:take|have|use|go|attend|visit)\b|(?:the|my)\b)|\b(?:nahin|nahi)\s+(?:loonga|lunga|loongi|jaunga|jaungi)\b|नहीं\s+(?:लूँगा|लूंगा|लूँगी|जाऊँगा|जाऊंगा|जाऊँगी)|எடுக்க\s*(?:மாட்டேன்|வேண்டாம்|கூடாது)|எடுத்துக்கொள்ள\s*(?:மாட்டேன்|வேண்டாம்|கூடாது)|போக\s*மாட்டேன்|வர\s*மாட்டேன்/iu;

function medicationDurations(text: string) {
  return Array.from(text.matchAll(/\b(\d+)\s*(?:[- ]\s*)?(days?|weeks?)\b|(\d+)\s*(?:நாள்|நாட்கள்|நாட்களுக்கு|दिन)|\b(one|two|three|four|five)\s+(days?|weeks?)\b/giu), (match) => {
    const amount = match[4] ? countWords[match[4]] : Number(match[1] ?? match[3]);
    return amount * ((match[2] ?? match[5])?.startsWith("week") ? 7 : 1);
  });
}

function dosingIntervals(text: string) {
  return Array.from(text.matchAll(/\b(?:every\s+(\d+)\s*hours?|q(\d+)h)\b/gu), match => Number(match[1] ?? match[2]));
}

function phrasePattern(phrase: string) {
  const expression = phrase.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return new RegExp("(?<![\\p{L}\\p{M}\\p{N}])" + expression + "(?![\\p{L}\\p{M}\\p{N}])", "iu");
}

export function assessResponse(item: CareItem, confirmedResponse: string, language: Language): AssessmentResult {
  const recall = normalize(confirmedResponse);
  if (!recall || /\b(?:not sure|don['’]?t know|can['’]?t remember|maybe|i guess|i think|pata nahi|shayad|yaad nahi)\b|शायद|पता नहीं|याद नहीं|தெரியவில்லை|தெரியல|ஞாபகம் இல்லை|நினைவில்லை/iu.test(recall)) {
    return { status: "uncertain", details: [] };
  }
  const approved = normalize(item.instruction);
  const translated = item.translations?.[language];
  if (recall.replace(/[.!?।]+$/u, "") === approved.replace(/[.!?।]+$/u, "")
    || (translated && recall.replace(/[.!?।]+$/u, "") === normalize(translated).replace(/[.!?।]+$/u, ""))) {
    return { status: "understood", details: [] };
  }

  const missing: MissingDetail[] = [];
  const wrong: MissingDetail[] = [];
  function check(key: MissingDetail, mentioned: boolean, matches: boolean) {
    if (!mentioned) missing.push(key);
    else if (!matches) wrong.push(key);
  }

  if (item.kind === "medication") {
    const title = normalize(item.title);
    const medicineName = medicineAliases[title] ?? phrasePattern(title);
    if (!medicineName.test(recall)) missing.push("medicine");
    if (Object.entries(medicineAliases).some(([name, alias]) => name !== title && alias.test(recall) && !alias.test(approved))) wrong.push("medicine");
    const expected = doses(normalize(item.dosage ?? item.instruction));
    const given = doses(recall);
    const approvedCounts = item.schedule?.pillCount ? [item.schedule.pillCount] : pillCounts(approved.replace(medicineName, ""));
    const recalledCounts = pillCounts(recall.replace(medicineName, ""));
    if (recalledCounts.some((count) => approvedCounts.length ? !approvedCounts.includes(count) : count !== 1)) wrong.push("dose");
    else if (approvedCounts.length && !approvedCounts.every((count) => recalledCounts.includes(count))) missing.push("dose");
    if (expected.length) check("dose", given.length > 0, expected.every((dose) => given.includes(dose)) && given.every((dose) => expected.includes(dose)));
    else if (!approvedCounts.length) missing.push("dose");

    // Imported plans may only have the first timing phrase in their summary field.
    const expectedTiming = normalize(`${item.timing ?? ""} ${item.instruction}`);
    const expectedIntervals = dosingIntervals(expectedTiming);
    const expectedParts = Object.entries(timeAliases).filter(([, alias]) => alias.test(expectedTiming)).map(([part]) => part);
    const givenParts = Object.entries(timeAliases).filter(([, alias]) => alias.test(recall)).map(([part]) => part);
    if (expectedParts.length) {
      const dayParts = ["morning", "afternoon", "evening", "night", "breakfast", "dinner"];
      const conflicts = givenParts.some((part) => !expectedParts.includes(part) && dayParts.includes(part)
        && !((part === "morning" && expectedParts.includes("breakfast")) || (part === "evening" && expectedParts.includes("dinner"))));
      const contradictoryFrequency = (givenParts.includes("once") && (expectedParts.includes("twice") || (item.schedule?.dayparts?.length ?? 0) > 1))
        || (givenParts.includes("twice") && !expectedParts.includes("twice"))
        || (/\b(?:every other|alternate days?|once a week|only when|as needed)\b/iu.test(recall)
          && !/\b(?:every other|alternate days?|once a week|only when|as needed)\b/iu.test(approved));
      const relations = ["before", "after", "withFood"];
      const reversed = relations.some((part) => expectedParts.includes(part))
        && relations.some((part) => givenParts.includes(part) && !expectedParts.includes(part));
      const takesExpected = expectedParts.every((part) => givenParts.includes(part));
      if (conflicts || reversed || contradictoryFrequency || (takesExpected && /\b(?:not|never|nahi)\b|नहीं|இல்லை|கூடாது/u.test(recall))) wrong.push("timing");
      else if (!takesExpected) missing.push("timing");
    } else {
      const expectedTimes = clockTimes(expectedTiming);
      const givenTimes = clockTimes(recall);
      if (expectedTimes.length) {
        const sameTime = (left: ReturnType<typeof clockTimes>[number], right: ReturnType<typeof clockTimes>[number]) =>
          left.hours === right.hours && left.minutes === right.minutes;
        if (givenTimes.some((time) => !expectedTimes.some((expected) => sameTime(time, expected)))) wrong.push("timing");
        else if (!expectedTimes.every((time) => givenTimes.some((given) => sameTime(time, given)))) missing.push("timing");
      }
      else if (!expectedIntervals.length) missing.push("timing");
    }
    const givenIntervals = dosingIntervals(recall);
    if (givenIntervals.some(interval => !expectedIntervals.includes(interval))) wrong.push("timing");
    else if (!expectedIntervals.every(interval => givenIntervals.includes(interval))) missing.push("timing");
    const expectedDuration = medicationDurations(approved);
    const givenDuration = medicationDurations(recall);
    if ((negatedAction.test(recall) && !negatedAction.test(approved))
      || givenDuration.some((duration) => !expectedDuration.includes(duration))) wrong.push("timing");
  }

  if (item.kind === "appointment") {
    if (negatedAction.test(recall) && !negatedAction.test(approved)) wrong.push("instruction");
    const expected = dates(normalize(item.date ?? item.instruction))[0];
    const given = dates(recall);
    if (expected) check("date", given.length > 0, given.every((date) => date.day === expected.day
      && date.month === expected.month && (!date.year || !expected.year || date.year === expected.year)));
    else missing.push("date");
    const expectedTime = clockTimes(approved)[0] ?? clockTimes(normalize(item.timing ?? ""))[0];
    const givenTimes = clockTimes(recall);
    if (expectedTime) {
      const evening = timeAliases.evening.test(recall) || timeAliases.night.test(recall) || timeAliases.afternoon.test(recall);
      const morning = timeAliases.morning.test(recall);
      if (givenTimes.every((time) => time.ambiguous) && givenTimes.length && !morning && !evening) missing.push("time");
      else check("time", givenTimes.length > 0, givenTimes.every((time) =>
        time.minutes === expectedTime.minutes && time.hours + (time.ambiguous && evening ? 12 : 0) === expectedTime.hours));
    }
  }

  if (item.kind === "precaution" && item.id === "rest" && /\bavoid strenuous activity\b/u.test(approved)) {
    const rest = /\brest\b|\baaram\b|आराम|ஓய்வு/iu.test(recall);
    const avoid = /\b(?:avoid|no|skip|stop|don['’]?t)\b|मत|न करें|வேண்டாம்|கூடாது/iu.test(recall);
    const exertion = /\b(?:strenuous|heavy|hard|exercise|workout)\b|भारी|कठिन|கடின|கனமான/iu.test(recall);
    const duration = /(?:\buntil\b|\btill\b|तक|வரை)/iu.test(recall)
      && /\bfollow[\s-]?up\b|\bappointment\b|\bvisit\b|मुलाक़?ात|சந்திப்பு/iu.test(recall);
    if (!rest || !avoid || !exertion || !duration) missing.push("instruction");
  } else if (item.kind === "warning") {
    const symptom = [item.title, ...(item.keywords ?? [])].some((phrase) => phrasePattern(normalize(phrase)).test(recall));
    const action = /\b(?:emergency|ambulance)\b|आपातकाल|अस्पताल|அவசர|ஆம்புலன்ஸ்/iu.test(recall);
    const urgency = /\b(?:right away|immediately|right now|urgent|turant|abhi)\b|तुरंत|तत्काल|உடனே|உடனடியாக/iu.test(recall);
    if (!symptom || !action || !urgency) missing.push("instruction");
  } else if (item.kind !== "medication" && item.kind !== "appointment") {
    missing.push("instruction");
  }

  if (wrong.length) return { status: "incorrect", details: [...new Set(wrong)] };
  if (missing.length) return { status: "incomplete", details: [...new Set(missing)] };
  return { status: "understood", details: [] };
}

export function hasLanguageMismatch(text: string, selected: Language, detected?: string) {
  const language = detected?.toLowerCase().split("-")[0];
  const tamil = (text.match(/[\u0B80-\u0BFF]/gu) ?? []).length;
  const devanagari = (text.match(/[\u0900-\u097F]/gu) ?? []).length;
  if (language && ["hi", "ta", "en"].includes(language)) {
    if (selected === "hinglish") return language === "ta";
    if (language === "en" && selected !== "en") {
      return selected === "ta" ? tamil === 0 : devanagari === 0;
    }
    return language !== selected;
  }
  if (tamil > 4 && tamil > devanagari) return selected !== "ta";
  if (devanagari > 4 && devanagari > tamil) return selected !== "hi" && selected !== "hinglish";
  return false;
}

export function verbalConfirmation(text: string) {
  const reply = normalize(text).replace(/[,.;!?।]+/gu, " ").replace(/\s+/gu, " ").trim();
  if (/^(?:yes(?: that(?: is|'s) right| right| correct)?|right|correct|haan(?: sahi hai)?|ha(?: sahi hai)?|हाँ(?: सही है)?|सही है|ஆம்(?: சரி)?|சரி)$/iu.test(reply)) return { action: "confirm" as const };
  if (/^(?:no|try again|nahin|phir se|नहीं|फिर से|இல்லை|மீண்டும்)$/iu.test(reply)) return { action: "retry" as const };
  const english = /^(?:no\s+)?(?:change|replace)\s+(.+?)\s+(?:to|with)\s+(.+)$/iu.exec(reply);
  if (english) return { action: "replace" as const, from: english[1], to: english[2] };
  const hindi = /^(?:नहीं\s+)?(.+?)\s+की जगह\s+(.+?)(?:\s+लिखें|\s+करें)?$/iu.exec(reply);
  if (hindi) return { action: "replace" as const, from: hindi[1], to: hindi[2] };
  const tamil = /^(?:இல்லை\s+)?(.+?)\s+என்பதற்கு பதில்\s+(.+?)(?:\s+என்று மாற்று)?$/iu.exec(reply);
  if (tamil) return { action: "replace" as const, from: tamil[1], to: tamil[2] };
  return { action: "edit" as const };
}
