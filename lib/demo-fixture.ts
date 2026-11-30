import { createEmptyState, type CareItem, type CareState, type SourceRef } from "./domain";

/** Fictional hackathon scenario, not a prescription or a clinically validated regimen. */
export function createDemoState(now = new Date()): CareState {
  const state = createEmptyState();
  const followUp = new Date(now);
  followUp.setUTCDate(followUp.getUTCDate() + 5);
  const date = followUp.toISOString().slice(0, 10);
  const tamilDate = new Intl.DateTimeFormat("ta-IN", { dateStyle: "long", timeZone: "UTC" }).format(followUp);
  const source: SourceRef = {
    id: "demo-discharge", label: "Fictional discharge scenario — simulated clinician approval",
    kind: "discharge", quote: "Synthetic hackathon care plan for Lakshmi Amma. All people and instructions are fictional. Not for use as medical advice.",
  };
  const item = (value: Omit<CareItem, "sourceRefs">): CareItem => ({ ...value, sourceRefs: [{ ...source, quote: value.instruction }] });
  state.plan = {
    version: 1, status: "verified", approvedBy: "clinician", approvedAt: now.toISOString(), sourceRefs: [source],
    items: [
      item({ id: "demo-amoxicillin", kind: "medication", title: "Amoxicillin", dosage: "500 mg", timing: "Morning and night, after food",
        instruction: "Take one Amoxicillin 500 mg tablet in the morning and at night, after food, for 5 days.",
        translations: { en: "Take one Amoxicillin 500 mg tablet in the morning and at night, after food, for 5 days.", ta: "அமோக்சிசிலின் 500 மில்லிகிராம், ஒரு மாத்திரை காலை மற்றும் இரவு சாப்பிட்ட பிறகு, 5 நாட்களுக்கு எடுத்துக்கொள்ளவும்." },
        schedule: { dayparts: ["morning", "night"], meal: "after-food", pillCount: 1 } }),
      item({ id: "demo-metformin", kind: "medication", title: "Metformin", dosage: "500 mg", timing: "Morning, after breakfast",
        instruction: "Take one Metformin 500 mg tablet in the morning after breakfast.",
        translations: { en: "Take one Metformin 500 mg tablet in the morning after breakfast.", ta: "மெட்ஃபார்மின் 500 மில்லிகிராம், ஒரு மாத்திரை காலை உணவுக்குப் பிறகு எடுத்துக்கொள்ளவும்." },
        schedule: { dayparts: ["morning"], meal: "after-food", pillCount: 1 } }),
      item({ id: "demo-appointment", kind: "appointment", title: "Follow-up appointment", date, timing: "10:00 AM",
        instruction: `Attend the follow-up clinic on ${date} at 10:00 AM. Bring the discharge instructions.`,
        translations: { en: `Attend the follow-up clinic on ${date} at 10:00 AM. Bring the discharge instructions.`, ta: `${tamilDate} அன்று காலை 10 மணிக்கு மறுபரிசோதனைக்கு வரவும். மருத்துவமனை வழிமுறைகளைக் கொண்டு வரவும்.` } }),
      item({ id: "demo-rest", kind: "precaution", title: "Recovery at home",
        instruction: "In this fictional plan, avoid heavy lifting and drink plenty of water until follow-up.",
        translations: { en: "In this fictional plan, avoid heavy lifting and drink plenty of water until follow-up.", ta: "இந்தக் கற்பனைத் திட்டத்தில், மறுபரிசோதனை வரை கனமான பொருட்களைத் தூக்க வேண்டாம். போதுமான தண்ணீர் குடிக்கவும்." } }),
      item({ id: "demo-warning", kind: "warning", title: "Severe dizziness, high fever or chest tightness",
        instruction: "If you have severe dizziness, high fever or chest tightness, seek urgent medical help immediately. Do not wait for an app reply.",
        keywords: ["dizzy", "dizziness", "high fever", "fever", "chest tightness", "தலை சுத்துது", "தலை சுற்றுகிறது", "தலைசுற்றல்", "அதிக காய்ச்சல்", "காய்ச்சல்", "நெஞ்சு இறுக்கம்"],
        translations: { en: "If you have severe dizziness, high fever or chest tightness, seek urgent medical help immediately. Do not wait for an app reply.", ta: "கடுமையான தலைசுற்றல், அதிக காய்ச்சல் அல்லது நெஞ்சு இறுக்கம் இருந்தால் உடனே அவசர மருத்துவ உதவி பெறவும். செயலியின் பதிலுக்காகக் காத்திருக்க வேண்டாம்." } }),
      item({ id: "demo-duty", kind: "duty", title: "Accompany to follow-up",
        instruction: "Agree who will accompany Lakshmi Amma to the follow-up appointment and collect the listed refill.",
        translations: { en: "Agree who will accompany Lakshmi Amma to the follow-up appointment and collect the listed refill.", ta: "லட்சுமி அம்மாவை மறுபரிசோதனைக்கு அழைத்துச் செல்வது, பட்டியலில் உள்ள மருந்துகளை வாங்குவது யார் என்று உறுதிப்படுத்தவும்." } }),
    ],
  };
  state.draft = null;
  state.versions = [state.plan];
  state.participants = state.participants.map(person => ({ ...person,
    name: ({ clinician: "Demo clinician", patient: "Lakshmi Amma", caregiver1: "Karthik", caregiver2: "Meena" })[person.role],
    language: person.role === "patient" || person.role === "caregiver2" ? "ta" : "en",
  }));
  state.handovers = [{ id: "demo-handover", itemId: "demo-duty", assigneeId: "caregiver1", authorId: "clinician", status: "pending", text: "Please accompany Amma to follow-up and collect the listed refill.", createdAt: now.toISOString() }];
  state.settings.voiceProvider = "browser";
  return state;
}
