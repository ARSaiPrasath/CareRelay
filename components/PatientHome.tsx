"use client";

import { CalendarDays, Check, ClipboardCheck, ListChecks, Moon, Pill, ShieldCheck, Sun, Utensils, Volume2 } from "lucide-react";
import { activePlan, formatCareDate, latestAssessment, type CareItem, type Language } from "@/lib/domain";
import { patientCopy } from "@/lib/patient-copy";
import { useCareRelay } from "@/lib/store";
import { voiceCopy } from "@/lib/voice-copy";
import { useState } from "react";
import { speakText } from "@/lib/voice";
import { CareRow, CareSection, PageHeading, PlanStatus, VoiceOrb } from "./care-ui";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import CheckIn from "./CheckIn";
import type { Navigate } from "./Workspace";

export function ScheduleCues({ item, language }: { item: CareItem; language: Language }) {
  const schedule = item.schedule;
  if (!schedule) return null;
  const text = patientCopy[language];
  const dayparts = schedule.dayparts ?? [];
  const mealLabel = schedule.meal === "after-food" ? text.afterFood : schedule.meal === "before-food" ? text.beforeFood : schedule.meal === "with-food" ? text.withFood : undefined;
  return <div className="schedule-pills" aria-label={item.timing ?? item.title}>
    {dayparts.includes("morning") && <span className="schedule-pill"><Sun size={15} aria-hidden="true" />{text.morning}</span>}
    {dayparts.includes("afternoon") && <span className="schedule-pill"><Sun size={15} aria-hidden="true" />{text.afternoon}</span>}
    {dayparts.includes("evening") && <span className="schedule-pill"><Moon size={15} aria-hidden="true" />{text.evening}</span>}
    {dayparts.includes("night") && <span className="schedule-pill"><Moon size={15} aria-hidden="true" />{text.night}</span>}
    {mealLabel && <span className="schedule-pill"><Utensils size={14} aria-hidden="true" />{mealLabel}</span>}
    {schedule.pillCount && schedule.pillCount > 0 && <span className="schedule-pill">
      <span className="pill-dots" aria-hidden="true">{Array.from({ length: Math.min(schedule.pillCount, 4) }).map((_, i) => <span className="pill-dot" key={i} />)}</span>
      {schedule.pillCount === 1 ? text.tabletSingular : `${schedule.pillCount} ${text.tabletPlural}`}
    </span>}
  </div>;
}

export default function PatientHome({ navigate }: { navigate: Navigate }) {
  const { state, pilot } = useCareRelay();
  const [audioError, setAudioError] = useState(false);
  const language = state.participants.find((person) => person.id === "patient")?.language ?? "en";
  const text = patientCopy[language];
  const plan = activePlan(state);
  const careCheck = plan?.items.map((item) => latestAssessment(state.assessments, "patient", item.id)) ?? [];
  const needsCheck = careCheck.some((assessment) => assessment?.stale || (assessment && assessment.status !== "understood"))
    || state.reminders.some((reminder) => reminder.participantId === "patient" && reminder.requiresReassessment
      && plan?.items.some((item) => item.id === reminder.itemId
        && latestAssessment(state.assessments, "patient", item.id)?.status !== "understood"));
  const understood = !needsCheck && careCheck.some((assessment) => assessment?.status === "understood");
  const schedule = plan?.items.filter((item) => item.kind === "medication" || item.kind === "appointment" || item.kind === "duty") ?? [];

  function playItem(item: CareItem) {
    const approved = item.translations?.[language] ?? item.instruction;
    const spokenLang: Language = item.translations?.[language] ? language : "en";
    setAudioError(false);
    speakText(approved, spokenLang, state.settings.playbackSpeed, () => setAudioError(true));
  }

  return <div className="patient-home" lang={language === "hinglish" ? "hi-Latn" : language}>
    <PageHeading title={text.greeting} description={text.intro} />
    {!pilot && <p className="demo-disclosure">{language === "ta" ? "கற்பனை நபர் மற்றும் வழிமுறைகள் · விளக்கத்திற்கான டெமோ" : "Fictional people and instructions · demonstration only"}</p>}
    <PlanStatus plan={plan} emptyLabel={text.waiting} verifiedLabel={text.verified} />
    <Card className="voice-hero gap-0">
      <h2>{text.ask}</h2>
      <p>{text.askHint}</p>
      <VoiceOrb label={state.settings.voiceProvider === "flow" ? "Dictate with Flow" : text.tapToSpeak} onClick={() => navigate("talk", { voiceIntent: true })} />
    </Card>
    <div className="patient-tiles" aria-label={text.today}>
      <button type="button" className="patient-tile" onClick={() => navigate("talk", { topic: "medication" })}>
        <span className="patient-tile-icon"><Pill size={24} aria-hidden="true" /></span>
        <span>{text.tileMedicines}</span>
      </button>
      <button type="button" className="patient-tile" onClick={() => navigate("teach-back")}>
        <span className="patient-tile-icon">{understood ? <Check size={24} aria-hidden="true" /> : <ShieldCheck size={24} aria-hidden="true" />}</span>
        <span>{text.tileCheck}</span>
      </button>
      <CheckIn tile />
    </div>
    <CareSection title={text.today} action={<Button variant="ghost" onClick={() => navigate("care-plan")}>{text.viewPlan}</Button>}>
      {!schedule.length && <p className="care-detail mt-3">{plan ? text.noSchedule : text.empty}</p>}
      {schedule.map((item) => {
        const icon = item.kind === "medication" ? Pill : item.kind === "appointment" ? CalendarDays : ListChecks;
        const approved = item.translations?.[language] ?? item.instruction;
        const assignment = item.kind === "duty" ? state.handovers.filter((entry) => entry.itemId === item.id) : [];
        const owners = assignment.map((entry) => state.participants.find((person) => person.id === entry.assigneeId)?.name);
        const localization = item.kind === "appointment" ? [formatCareDate(item.date), item.timing].filter(Boolean).join(" · ") : "";
        return <CareRow key={item.id} icon={icon} title={item.title}
          detail={<>
            <span>{localization || approved}</span>
            <ScheduleCues item={item} language={language} />
            {owners.length > 0 && <span className="block mt-1">{owners.join(", ")}</span>}
          </>}
          action={<Button variant="outline" onClick={() => playItem(item)} aria-label={`${text.listen}: ${item.title}`}>
            <Volume2 size={18} aria-hidden="true" />{text.listen}
          </Button>} />;
      })}
    </CareSection>
    {audioError && <p role="status" className="banner">{voiceCopy[language].ttsError}</p>}
    {state.checkIns.length > 0 && <CareSection title={text.recentCheckIns}>
      {state.checkIns.slice(0, 4).map((entry) => <CareRow key={entry.id} icon={ClipboardCheck} title={entry.text} detail={formatCareDate(entry.createdAt)} />)}
    </CareSection>}
  </div>;
}
