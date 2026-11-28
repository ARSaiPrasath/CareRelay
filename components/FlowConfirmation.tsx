"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Language } from "@/lib/domain";
import { voiceCopy } from "@/lib/voice-copy";
import { Textarea } from "./ui/textarea";

export default function FlowConfirmation({ language, onCommand }: {
  language: Language;
  onCommand: (value: string) => boolean;
}) {
  const copy = voiceCopy[language];
  const id = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState("");
  const [unrecognized, setUnrecognized] = useState(false);

  useEffect(() => { input.current?.focus(); }, []);

  function apply(command: string) {
    if (!command.trim()) return;
    const accepted = onCommand(command);
    setUnrecognized(!accepted);
    setValue("");
  }

  return <div className="field">
    <label htmlFor={id}>{copy.flowConfirmation}</label>
    <Textarea ref={input} id={id} aria-describedby={`${id}-hint`} rows={1} maxLength={140} autoComplete="off" value={value}
      onChange={(event) => { setValue(event.target.value); setUnrecognized(false); }}
      onPaste={(event) => {
        event.preventDefault();
        const command = event.clipboardData.getData("text/plain");
        if (command.length <= 140) apply(command);
        else setUnrecognized(true);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          apply(value);
        }
      }} />
    <small id={`${id}-hint`}>{copy.flowConfirmationHint}</small>
    {unrecognized && <p role="status">{copy.flowConfirmationRetry}</p>}
  </div>;
}
