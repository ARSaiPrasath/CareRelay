import { normalizeCareText, type CareItem, type CarePlan } from "./domain";

export type ConversationTopic = "medication" | "appointment" | "precaution";

const topicPhrases: Record<ConversationTopic, RegExp> = {
  medication: /\b(?:medicine|medicines|medication|medications|dose|tablet|pill|davai|dawai)\b|மருந்து|மாத்திரை|दवा|गोली/u,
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
  if (/\b(?:missed|forgot|double|side effects?|overdose|allerg\w*|interact\w*|change my|instead of|what if)\b/u.test(question)) return [];
  const named = plan.items.filter((item) => {
    const name = normalizeCareText(item.title);
    if (!name || item.kind === "warning") return false;
    const word = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{M}])${word}(?![\\p{L}\\p{M}])`, "u").test(question);
  });
  if (named.length) return named;
  return plan.items.filter((item) => {
    const topic = item.kind as ConversationTopic;
    return Object.hasOwn(topicPhrases, topic) && topicPhrases[topic].test(question);
  });
}
