"use client";

import { useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Plus, X } from "lucide-react";
import { activePlan, findWarningSign, type CareItem } from "@/lib/domain";
import { useCareRelay } from "@/lib/store";
import DictationField from "./DictationField";
import EmergencyAlert from "./EmergencyAlert";
import { Alert, AlertDescription } from "./ui/alert";
import { Button } from "./ui/button";

export default function CheckIn() {
  const { state, role, addCheckIn, pilot } = useCareRelay();
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const [urgent, setUrgent] = useState<CareItem>();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const language = state.participants.find((person) => person.id === role)?.language ?? "en";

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

  return <div className="check-in">
    <Button variant="outline" onClick={() => { setOpen(true); dialog.current?.showModal(); }}><Plus />New check-in</Button>
    {urgent && <EmergencyAlert warning={urgent} language={language} speed={state.settings.playbackSpeed} dismiss={() => setUrgent(undefined)} />}
    {saved && <Alert role="status" className="mt-3"><CheckCircle2 /><AlertDescription>Recovery check-in saved.</AlertDescription></Alert>}
    <dialog className="app-dialog" ref={dialog} onClose={() => { setOpen(false); setText(""); }} aria-labelledby="check-in-title">
      <form onSubmit={submit}>
        <div className="dialog-heading"><h2 id="check-in-title">New recovery check-in</h2><Button type="button" variant="ghost" size="icon" aria-label="Close recovery check-in" onClick={() => dialog.current?.close()}><X /></Button></div>
        <p className="muted">{activePlan(state) ? "We compare your check-in with warning signs in your verified plan." : "Warning-sign matching is available after a clinician approves the plan."}</p>
        <DictationField id="check-in" label={role === "patient" ? "How are you feeling?" : "How is the patient feeling?"} value={text} onChange={setText} enabled={open} />
        {pilot?.error && <p role="alert">{pilot.error}</p>}
        <div className="dialog-actions"><Button type="button" variant="outline" onClick={() => dialog.current?.close()}>Cancel</Button><Button type="submit" disabled={!text.trim() || pilot?.pending}>Save check-in</Button></div>
      </form>
    </dialog>
  </div>;
}
