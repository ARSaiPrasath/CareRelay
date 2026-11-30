import { normalizeCareText, type CareItem, type CarePlan } from "./domain";

export type ConversationTopic = "medication" | "appointment" | "precaution";

const topicPhrases: Record<ConversationTopic, RegExp> = {
  medication: /\b(?:medicine|medicines|medication|medications|dose|tablets?|pills?|davai|dawai|marunthu|mathirai)\b|மருந்து|மாத்திரை|दवा|गोली/u,
  appointment: /\b(?:appointment|appointments|follow[ -]?up|visit|checkup)\b|சந்திப்பு|மருத்துவரை\s+(?:பார்க்க|சந்திக்க)|அப்பாயிண்ட்மெண்ட்|அப்பாயின்ட்மென்ட்|अपॉइंटमेंट|मुलाकात/u,
  precaution: /\b(?:precaution|precautions|rest|recover|recovery|activity)\b|ஓய்வு|आराम|सावधानी/u,
};

function nextAppointment(items: CareItem[], now = new Date()) {
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
  return items.filter((item) => item.date && item.date >= today)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))[0];
}

export function conversationItems(plan: CarePlan | null, options: {
  topic?: ConversationTopic; itemId?: string; question?: string;
}): CareItem[] {
  if (!plan) return [];
  if (options.itemId) return plan.items.filter((item) => item.id === options.itemId);
  if (options.topic) {
    const matching = plan.items.filter((item) => item.kind === options.topic);
    if (options.topic !== "appointment") return matching;
    const appointment = nextAppointment(matching);
    return appointment ? [appointment] : [];
  }
  if (!options.question) return [];

  const question = normalizeCareText(options.question);
  if (/\b(?:missed|forgot|double|side effects?|overdose|allerg\w*|interact\w*|change my|instead of|what if|stop taking|increase|decrease)\b|மறந்த|மறந்துட்ட|பக்க\s*விளை|இரட்டிப்பு|அதிகமாக|பதிலாக|நிறுத்தலாமா|மாத்தலாமா|குறைக்கலாமா/u.test(question)) return [];
  const dayparts = ([
    ["morning", /\bmorning\b|\bkaalai\b|காலை/u],
    ["afternoon", /\bafternoon\b|மதியம்|பிற்பகல்/u],
    ["evening", /\bevening\b|மாலை/u],
    ["night", /\b(?:night|tonight|raathiri|rathiri)\b|ராத்திரி|இரவு/u],
  ] as const).filter(([, expression]) => expression.test(question)).map(([part]) => part);
  const meal = /\bafter (?:food|meals?|eating|breakfast|dinner)\b|சாப்பிட்ட\s*(?:பிறகு|அப்புறம்)|உணவு(?:க்குப்|க்கு)\s*பிறகு/u.test(question) ? "after-food"
    : /\bbefore (?:food|meals?|eating)\b|சாப்பிடு(?:வதற்கு|ம்)\s*முன்/u.test(question) ? "before-food" : undefined;
  const scheduleFilter = (item: CareItem) => (!dayparts.length || dayparts.every(part => item.schedule?.dayparts?.includes(part)))
    && (!meal || item.schedule?.meal === meal);
  const named = plan.items.filter((item) => {
    const name = normalizeCareText(item.title);
    if (!name || item.kind === "warning") return false;
    const word = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const tamilName = name === "amoxicillin" ? /அமோக்[ஸ்ச]ிசிலின்|அமோக்சிசிலின்/u : name === "metformin" ? /மெட்ஃ?பார்மின்|மெட்பார்மின்/u : undefined;
    return new RegExp(`(?<![\\p{L}\\p{M}])${word}(?![\\p{L}\\p{M}])`, "u").test(question) || Boolean(tamilName?.test(question));
  });
  if (named.length) return named.filter(scheduleFilter);
  if (dayparts.length || meal) return plan.items.filter(item => item.kind === "medication" && scheduleFilter(item));
  if (/\b(?:today|today's plan|daily plan)\b|இன்றைய|இன்று\s*என்ன|இன்னைக்கு/u.test(question)) {
    return plan.items.filter(item => item.kind === "medication" || item.kind === "precaution");
  }
  if (topicPhrases.appointment.test(question)) {
    const appointment = nextAppointment(plan.items.filter(item => item.kind === "appointment"));
    return appointment ? [appointment] : [];
  }
  return plan.items.filter((item) => {
    const topic = item.kind as ConversationTopic;
    return Object.hasOwn(topicPhrases, topic) && topicPhrases[topic].test(question);
  });
}
