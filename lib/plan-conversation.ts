import { normalizeCareText, type CareItem, type CarePlan } from "./domain";

export type ConversationTopic = "medication" | "appointment" | "precaution";

const topicPhrases: Record<ConversationTopic, RegExp> = {
  medication: /\b(?:medicine|medicines|medication|medications|dose|tablets?|pills?|dava|dawa|davai|dawai|marunthu|mathirai)\b|மருந்து|மாத்திரை|दवा|गोली/u,
  appointment: /\b(?:appointment|appointments|follow[ -]?up|visit|checkup)\b|சந்திப்பு|மறுபரிசோதனை|மருத்துவரை\s+(?:பார்க்க|சந்திக்க)|அப்பாயிண்ட்மெண்ட்|அப்பாயின்ட்மென்ட்|अपॉइंटमेंट|मुलाक[़]?ात/u,
  precaution: /\b(?:precaution|precautions|rest|recover|recovery|activity)\b|ஓய்வு|आराम|सावधानी/u,
};

const scheduleDayparts = [
  ["morning", /\b(?:morning|kaalai|subah|breakfast)\b|காலை|सुबह|नाश्त/u],
  ["afternoon", /\b(?:afternoon|dopehar)\b|மதியம்|பிற்பகல்|दोपहर/u],
  ["evening", /\b(?:evening|shaam)\b|மாலை|शाम/u],
  ["night", /\b(?:night|tonight|bedtime|raat|raathiri|rathiri)\b|ராத்திரி|இரவு|रात/u],
] as const;

function mealTiming(value: string) {
  if (/\bafter (?:food|meals?|eating|breakfast|lunch|dinner)\b|சாப்பிட்ட\s*(?:பிறகு|அப்புறம்)|உணவு(?:க்குப்|க்கு)\s*பிறகு|खाने के बाद|\bkhane ke baad\b/u.test(value)) return "after-food";
  if (/\bbefore (?:food|meals?|eating|breakfast|lunch|dinner)\b|சாப்பிடு(?:வதற்கு|ம்)\s*முன்|खाने से पहले|\bkhane se pehle\b/u.test(value)) return "before-food";
  if (/\bwith (?:food|meals?|breakfast|lunch|dinner)\b|உணவுடன்|खाने के साथ|\bkhane ke saath\b/u.test(value)) return "with-food";
}

function nextAppointment(items: CareItem[], now = new Date()) {
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
  return items.filter((item) => item.date && item.date >= today)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))[0];
}

export function conversationItems(plan: CarePlan | null, options: {
  topic?: ConversationTopic; itemId?: string; question?: string;
}): CareItem[] {
  if (!plan || plan.status === "draft") return [];
  if (options.itemId) return plan.items.filter((item) => item.id === options.itemId);
  if (options.topic) {
    const matching = plan.items.filter((item) => item.kind === options.topic);
    if (options.topic !== "appointment") return matching;
    const appointment = nextAppointment(matching);
    return appointment ? [appointment] : [];
  }
  if (!options.question) return [];

  const question = normalizeCareText(options.question);
  if (/\b(?:missed|forgot|double|side effects?|overdose|allerg\w*|interact\w*|change my|instead of|what if|stop taking|increase|decrease|bhool)\b|மறந்த|பக்க\s*விளை|இரட்டிப்பு|அதிகமாக|பதிலாக|நிறுத்தலாமா|மாத்தலாமா|குறைக்கலாமா|भूल|छूट|दोगुन|बंद कर|दुष्प्रभाव/u.test(question)) return [];
  const dayparts = scheduleDayparts.filter(([, expression]) => expression.test(question));
  const meal = mealTiming(question);
  const scheduleFilter = (item: CareItem) => {
    const documented = normalizeCareText(`${item.timing ?? ""} ${item.instruction}`);
    return dayparts.every(([part, expression]) => item.schedule?.dayparts?.includes(part) ?? expression.test(documented))
      && (!meal || (item.schedule?.meal ?? mealTiming(documented)) === meal);
  };
  const named = plan.items.filter((item) => {
    const name = normalizeCareText(item.title);
    if (!name || item.kind === "warning" || item.kind === "duty") return false;
    const word = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const nativeName = name === "amoxicillin" ? /அமோக்[ஸ்ச]ிசிலின்|அமோக்சிசிலின்|अमॉक्सिसिलिन|अमोक्सिसिलिन/u
      : name === "metformin" ? /மெட்ஃ?பார்மின்|மெட்பார்மின்|मेटफॉर्मिन/u : undefined;
    return new RegExp(`(?<![\\p{L}\\p{M}])${word}(?![\\p{L}\\p{M}])`, "u").test(question) || Boolean(nativeName?.test(question));
  });
  if (named.length) return named.filter(item => item.kind !== "medication" || scheduleFilter(item));
  if (topicPhrases.appointment.test(question) && !topicPhrases.medication.test(question)) {
    return conversationItems(plan, { topic: "appointment" });
  }
  if (topicPhrases.precaution.test(question) && !topicPhrases.medication.test(question)) {
    return conversationItems(plan, { topic: "precaution" });
  }
  if ((dayparts.length || meal) && topicPhrases.medication.test(question)) {
    return plan.items.filter(item => item.kind === "medication" && scheduleFilter(item));
  }
  if (/\b(?:today|today's plan|daily plan)\b|இன்றைய|இன்று\s*என்ன|இன்னைக்கு/u.test(question)) {
    return plan.items.filter(item => item.kind === "medication" || item.kind === "precaution");
  }
  if (topicPhrases.appointment.test(question)) {
    return conversationItems(plan, { topic: "appointment" });
  }
  return plan.items.filter((item) => {
    const topic = item.kind as ConversationTopic;
    return Object.hasOwn(topicPhrases, topic) && topicPhrases[topic].test(question);
  });
}
