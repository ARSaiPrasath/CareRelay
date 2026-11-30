"use client";

import { useRef, useState, type FormEvent } from "react";
import { Check, CheckCircle2, Plus, RotateCcw, TriangleAlert, X } from "lucide-react";
import { activePlan, findWarningSign, type CareItem } from "@/lib/domain";
import { patientCopy } from "@/lib/patient-copy";
import { useCareRelay } from "@/lib/store";
import { speakText, stopSpeech } from "@/lib/voice";
import DictationField from "./DictationField";
import EmergencyAlert from "./EmergencyAlert";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";

export default function CheckIn({ tile = false }: { tile?: boolean }) {
  const { state, role, addCheckIn, pilot } = useCareRelay();
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const [urgent, setUrgent] = useState<CareItem>();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const language = state.participants.find((person) => person.id === role)?.language ?? "en";
  const copy = patientCopy[language];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    const immediate = findWarningSign(activePlan(state)?.items ?? [], text);
    if (immediate) {
      setUrgent(immediate);
      setSaved(false);
      dialog.current?.close();
    }
    const warning = await addCheckIn({ text, participantId: role === "clinician" ? "patient" : role });
    if (immediate) return;
    if (warning === null) return;
    setUrgent(warning);
    setSaved(!warning);
    dialog.current?.close();
  }

  const openModal = () => {
    setOpen(true);
    dialog.current?.showModal();
  };

  return <div className={tile ? "contents" : "check-in"}>
    {tile ? <button type="button" className="patient-tile tile-unwell" onClick={openModal}>
      <span className="patient-tile-icon"><TriangleAlert size={24} aria-hidden="true" /></span>
      <span>{copy.tileUnwell}</span>
    </button> : <Button variant="outline" onClick={openModal}><Plus />{copy.checkInTitle}</Button>}
    {urgent && <div className={tile ? "col-span-full" : ""}><EmergencyAlert warning={urgent} language={language} speed={state.settings.playbackSpeed} dismiss={() => setUrgent(undefined)} /></div>}
    {saved && <Alert role="status" className={tile ? "col-span-full mt-2" : "mt-3"}><CheckCircle2 /><AlertDescription>{copy.checkInSaved}</AlertDescription></Alert>}
    <dialog className="app-dialog" ref={dialog} onClose={() => { setOpen(false); setText(""); }} aria-labelledby="check-in-title" lang={language === "hinglish" ? "hi-Latn" : language}>
      <form onSubmit={submit}>
        <div className="dialog-heading"><h2 id="check-in-title">{copy.checkInTitle}</h2><Button type="button" variant="ghost" size="icon" aria-label={copy.checkInCancel} onClick={() => dialog.current?.close()}><X /></Button></div>
        <p className="muted">{activePlan(state) ? copy.checkInHint : copy.waiting}</p>
        <DictationField id="check-in" label={role === "patient" ? copy.checkInPrompt : "How is the patient feeling?"} value={text} onChange={setText} enabled={open}
          voiceFirst={role === "patient" ? { textAction: copy.useText, micOff: copy.micOff } : undefined}
          onTranscript={value => {
            setText(value);
            speakText(copy.confirmQuestion + " " + value, language, state.settings.playbackSpeed, () => undefined);
          }} />
        {text.trim() && <p className="check-in-readback">{text}</p>}
        {pilot?.error && <p role="alert">{pilot.error}</p>}
        <div className="dialog-actions confirmation-actions"><Button type="button" variant="outline" onClick={() => dialog.current?.close()}>{copy.checkInCancel}</Button>
          {text.trim() && <Button type="button" className="confirm-retry" variant="outline" onClick={() => { stopSpeech(); setText(""); }}><RotateCcw />{copy.confirmRetry}</Button>}
          <Button type="submit" className="confirm-yes" disabled={!text.trim() || pilot?.pending}><Check />{copy.checkInSave}</Button></div>
      </form>
    </dialog>
  </div>;
}
