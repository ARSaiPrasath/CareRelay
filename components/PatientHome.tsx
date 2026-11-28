"use client";

import { CalendarDays, ClipboardCheck, ListChecks, Pill, ShieldCheck } from "lucide-react";
import { activePlan, formatCareDate, latestAssessment } from "@/lib/domain";
import { patientCopy } from "@/lib/patient-copy";
import { useCareRelay } from "@/lib/store";
import { voiceCopy } from "@/lib/voice-copy";
import { CareRow, CareSection, PageHeading, PlanStatus, VoiceOrb } from "./care-ui";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import CheckIn from "./CheckIn";
import type { Navigate } from "./Workspace";

export default function PatientHome({ navigate }: { navigate: Navigate }) {
  const { state } = useCareRelay();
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

  return <div className="patient-home" lang={language === "hinglish" ? "hi-Latn" : language}>
    <PageHeading title={text.greeting} description={text.intro} />
    <PlanStatus plan={plan} emptyLabel={text.waiting} verifiedLabel={text.verified} />
    <Card className="voice-hero gap-0">
      <h2>{text.ask}</h2>
      <p>{text.askHint}</p>
      <VoiceOrb label={state.settings.voiceProvider === "flow" ? "Dictate with Flow" : voiceCopy[language].speak} onClick={() => navigate("talk", { voiceIntent: true })} />
      <span className="mic-status">{state.settings.voiceProvider === "flow" ? "Use the installed Wispr Flow app" : text.micOff}</span>
      <div className="care-actions justify-center">
        <Button variant="outline" onClick={() => navigate("talk", { topic: "medication" })}><Pill aria-hidden="true" />{text.medicines}</Button>
        <Button variant="outline" onClick={() => navigate("talk", { topic: "appointment" })}><CalendarDays aria-hidden="true" />{text.appointment}</Button>
      </div>
    </Card>
    <Card className="care-section gap-0 py-0">
      <CareRow icon={ShieldCheck} title={understood ? text.checked : text.quickCheck} detail={understood ? text.checkedHint : text.checkHint}
        action={<Button variant="outline" onClick={() => navigate("teach-back")}>{understood ? text.review : text.start}</Button>} />
    </Card>
    <CareSection title={text.today} action={<Button variant="ghost" onClick={() => navigate("care-plan")}>{text.viewPlan}</Button>}>
      {!schedule.length && <p className="care-detail mt-3">{plan ? text.noSchedule : text.empty}</p>}
      {schedule.map((item) => {
        const icon = item.kind === "medication" ? Pill : item.kind === "appointment" ? CalendarDays : ListChecks;
        const approved = item.translations?.[language] ?? item.instruction;
        const assignment = item.kind === "duty" ? state.handovers.filter((entry) => entry.itemId === item.id) : [];
        const owners = assignment.map((entry) => state.participants.find((person) => person.id === entry.assigneeId)?.name);
        const localization = item.kind === "appointment" ? [formatCareDate(item.date), item.timing].filter(Boolean).join(" · ") : "";
        return <CareRow key={item.id} icon={icon} title={item.title}
          detail={<>{localization || approved}{owners.length > 0 && <span className="block">{owners.join(", ")}</span>}</>}
          action={item.kind === "duty" ? undefined : <Button variant="ghost" onClick={() => navigate("talk", { itemId: item.id })}>{text.viewPlan}</Button>} />;
      })}
    </CareSection>
    <div className="flex"><CheckIn /></div>
    {state.checkIns.length > 0 && <CareSection title="Recent check-ins">
      {state.checkIns.slice(0, 4).map((entry) => <CareRow key={entry.id} icon={ClipboardCheck} title={entry.text} detail={formatCareDate(entry.createdAt)} />)}
    </CareSection>}
  </div>;
}
