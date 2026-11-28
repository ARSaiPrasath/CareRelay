"use client";

import { useEffect, useState, type RefObject } from "react";
import { AudioLines, BookOpen, Check, Copy, Download, Mic, Settings2, ShieldCheck, X } from "lucide-react";
import { activePlan, type Language } from "@/lib/domain";
import { useCareRelay } from "@/lib/store";
import { copyText, downloadDictionary, planDictionary, type DictionarySnapshot } from "@/lib/companion";
import type { VoiceProvider } from "@/lib/voice";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./ui/sheet";
import { Button } from "./ui/button";

const templates: { language: Language; label: string; text: string }[] = [
  { language: "en", label: "English", text: "Rewrite the clinician-approved text in short, plain English sentences for a patient. Preserve medication names, exact doses, timings, dates, duties, and warning signs. Mark absent information for clinician review. Return a draft for clinician approval." },
  { language: "ta", label: "தமிழ் · Tamil", text: "மருத்துவர் உறுதிப்படுத்திய குறிப்பை எளிய தமிழில், சிறு வாக்கியங்களில் எழுதவும். மருந்துப் பெயர்கள், அளவு, நேரம், தேதி, பொறுப்புகள், எச்சரிக்கை அறிகுறிகளை மாற்ற வேண்டாம். புரியாத இடங்களை மருத்துவர் மதிப்பாய்வுக்குக் குறிக்கவும். மருத்துவர் ஒப்புதலுக்கான வரைவை மட்டும் வழங்கவும்." },
  { language: "hi", label: "हिन्दी · Hindi", text: "चिकित्सक द्वारा अनुमोदित निर्देशों को छोटे, सरल हिन्दी वाक्यों में लिखें। दवाओं के नाम, खुराक, समय, तारीख, ज़िम्मेदारियाँ और चेतावनी संकेत ज्यों के त्यों रखें। जो जानकारी उपलब्ध नहीं है उसे समीक्षा के लिए चिह्नित करें। चिकित्सक की समीक्षा के लिए मसौदा दें।" },
];

export default function Companion({ open, close, invitedDictionary, trigger }: {
  open: boolean; close: () => void; invitedDictionary: DictionarySnapshot | null; trigger: RefObject<HTMLButtonElement | null>;
}) {
  const { state, role, setSetting } = useCareRelay();
  const [tab, setTab] = useState<"Kit" | "Setup">("Kit");
  const [notice, setNotice] = useState("");
  const [apiReady, setApiReady] = useState<boolean | null>(null);
  const [snippetApproval, setSnippetApproval] = useState("");
  const plan = activePlan(state);
  const dictionary = planDictionary(plan, state.participants.map((person) => person.name)) ?? invitedDictionary;
  const terms = dictionary?.entries ?? [];
  const fingerprint = plan ? JSON.stringify([plan.version, plan.items.map(({ id, instruction }) => [id, instruction])]) : "";
  const snippetsApproved = Boolean(fingerprint && fingerprint === snippetApproval);

  useEffect(() => {
    try { setSnippetApproval(localStorage.getItem("care-relay/v2/snippets") ?? ""); } catch { /* optional storage */ }
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch("/api/voice", { signal: controller.signal })
      .then((response) => response.json())
      .then((data: { enabled?: boolean; available?: boolean; configured?: boolean }) => setApiReady(Boolean(data.enabled ?? data.available ?? data.configured)))
      .catch(() => { if (!controller.signal.aborted) setApiReady(false); });
    return () => controller.abort();
  }, [open]);

  async function copy(label: string, value: string) {
    setNotice(await copyText(value) ? `${label} copied.` : "Clipboard unavailable. Select the text and copy it manually.");
  }

  function approveSnippets() {
    setSnippetApproval(fingerprint);
    try { localStorage.setItem("care-relay/v2/snippets", fingerprint); } catch { /* optional storage */ }
    setNotice("Voice snippets approved for the current plan.");
  }

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) close(); }}>
    <SheetContent className="companion-drawer" showCloseButton={false} onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus(); }}>
      <div className="companion-content">
        <header className="dialog-heading">
          <div><SheetTitle className="flex items-center gap-2 text-xl"><AudioLines aria-hidden="true" size={23} /> Wispr Companion</SheetTitle><SheetDescription>Dictionary, voice shortcuts, and dictation settings.</SheetDescription></div>
          <SheetClose asChild><Button variant="ghost" size="icon" aria-label="Close Wispr Companion"><X size={22} /></Button></SheetClose>
        </header>
        <div className="view-tabs companion-tabs" aria-label="Wispr companion sections">
          <button aria-pressed={tab === "Kit"} onClick={() => { setTab("Kit"); setNotice(""); }}><BookOpen size={17} /> Voice kit</button>
          <button aria-pressed={tab === "Setup"} onClick={() => { setTab("Setup"); setNotice(""); }}><Settings2 size={17} /> Setup & privacy</button>
        </div>
        {notice && <div className="banner success-banner" role="status"><Check size={18} /> {notice}</div>}
        {tab === "Kit" ? (
          <div className="companion-sections">
            <section className="companion-section">
              <div className="companion-section-heading"><div><h3>Medical Dictionary</h3><p>Care-plan vocabulary for dictation. Includes clinical terms and known pronunciation variants.</p></div><span className="badge neutral">{dictionary ? `Plan v${dictionary.version}` : "Awaiting verification"}</span></div>
              {terms.length > 0 && <div className="term-list">{terms.map((term) => <span className="badge neutral" key={term.name}>{term.name}</span>)}</div>}
              <button className="button secondary" disabled={!terms.length} onClick={() => { if (downloadDictionary(dictionary)) setNotice("Medical Dictionary downloaded."); }}><Download size={18} /> Download dictionary CSV</button>
              <details className="assessment-details"><summary>Import into Wispr Flow</summary><ol><li>Download the CSV.</li><li>In Flow on Mac or Windows, open Dictionary and choose Import.</li><li>Select the CSV, review the vocabulary and correction pairs in the preview, and confirm the import.</li></ol><a className="text-button" href="https://docs.wisprflow.ai/articles/8955301725-how-do-i-bulk-import-for-dictionary-and-snippets" target="_blank" rel="noreferrer">Wispr’s import guide</a></details>
            </section>
            <section className="companion-section">
              <h3>Custom Transform templates</h3><p>Copy a language template into Flow and review the generated draft before publishing it.</p>
              {templates.map((template) => <details className="tool-template" key={template.language}><summary>{template.label}</summary><p>{template.text}</p><button className="text-button" onClick={() => void copy(`${template.label} template`, template.text)}><Copy size={16} /> Copy template</button></details>)}
            </section>
            <section className="companion-section">
              <h3>Clinical Voice Snippets</h3><p>Use clinician-approved instructions as reusable snippets for the current version of the plan.</p>
              {!plan && <p className="banner">Verify the care plan to prepare snippets.</p>}
              {plan && !snippetsApproved && (role === "clinician" ? <button className="button secondary" onClick={approveSnippets}><ShieldCheck size={18} /> Approve v{plan.version} snippets</button> : <p className="banner">Waiting for the clinician to approve v{plan.version} snippets.</p>)}
              {plan && snippetsApproved && plan.items.map((item) => <details className="tool-template" key={item.id}><summary>{item.title}</summary><p>{item.instruction}</p><button className="text-button" onClick={() => void copy(item.title, item.instruction)}><Copy size={16} /> Copy snippet</button></details>)}
            </section>
          </div>
        ) : (
          <div className="companion-sections">
            <section className="companion-section">
              <h3>Voice input</h3><p>Choose where CareRelay gets your dictation. Typing is available in every mode.</p>
              <label className="field"><span>Voice provider</span><select value={state.settings.voiceProvider} onChange={(event) => setSetting("voiceProvider", event.target.value as VoiceProvider)}><option value="browser">Browser speech recognition</option><option value="flow">Wispr Flow system dictation</option><option value="wispr-api" disabled={!apiReady}>Wispr Voice Interface API</option></select></label>
              <p className="companion-caption"><Mic size={16} /> The installed Wispr Flow app works with your Flow shortcut, keyboard, or bubble. CareRelay uses the text it inserts.</p>
              {apiReady && <p className="companion-caption">The optional Wispr Voice Interface API is configured on this server.</p>}
              <label className="field"><span>Playback speed</span><select value={state.settings.playbackSpeed} onChange={(event) => setSetting("playbackSpeed", event.target.value === "0.8" ? 0.8 : 1)}><option value="0.8">0.8× slow</option><option value="1">1.0× normal</option></select></label>
            </section>
            <section className="companion-section">
              <h3>Using Wispr Flow</h3>
              <ul className="setup-list"><li><strong>Desktop:</strong> Focus a CareRelay text field and start your Flow shortcut.</li><li><strong>Android:</strong> Open the Flow Bubble while a CareRelay field is focused.</li><li><strong>iOS:</strong> Switch to the Flow keyboard in a CareRelay text field.</li><li><strong>Whisper Mode:</strong> Use Flow’s quiet-dictation option where available.</li><li><strong>Teach-back:</strong> Choose Auto Cleanup “None” where available to preserve hesitations before confirming the transcript.</li></ul>
            </section>
            <section className="companion-section">
              <h3>Privacy</h3>
              <label className="setting-row"><span><strong>Share care-plan vocabulary with dictation</strong><small>Context Awareness is opt-in. This sends Medical Dictionary terms to configured voice providers when supported.</small></span><input type="checkbox" className="switch-input" checked={state.settings.contextAwareness} onChange={(event) => setSetting("contextAwareness", event.target.checked)} /></label>
            </section>
          </div>
        )}
      </div>
    </SheetContent>
    </Sheet>
  );
}
