"use client";

import { useEffect, useRef } from "react";
import { TriangleAlert, Volume2, X } from "lucide-react";
import type { CareItem, Language } from "@/lib/domain";
import { speakText } from "@/lib/voice";
import { voiceCopy } from "@/lib/voice-copy";

export default function EmergencyAlert({ warning, language, speed, dismiss }: {
  warning: CareItem; language: Language; speed: number; dismiss: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const copy = voiceCopy[language];
  useEffect(() => {
    heading.current?.focus();
    speakText(copy.urgentText, language, speed, () => undefined);
  }, [copy.urgentText, warning, language, speed]);

  return <div className="emergency-alert" role="alert">
    <TriangleAlert size={26} /><div>
      <h2 tabIndex={-1} ref={heading}>{copy.urgent}</h2>
      <p>{copy.urgentText}</p><p>{warning.translations?.[language] ?? warning.instruction}</p>
      <button type="button" className="emergency-repeat" onClick={() => speakText(copy.urgentText, language, speed, () => undefined)}><Volume2 size={18} /> {copy.repeat}</button>
    </div>
    <button type="button" className="icon-button" aria-label="Dismiss emergency alert" onClick={dismiss}><X size={21} /></button>
  </div>;
}
