"use client";

import { BellRing, ClipboardCheck, FileText, ListChecks, Mic, ShieldCheck, TriangleAlert, UserRound } from "lucide-react";
import { activePlan, languageLabels, latestAssessment, roleLabels } from "@/lib/domain";
import { useCareRelay } from "@/lib/store";
import { CareRow, CareSection, PageHeading, PlanStatus } from "./care-ui";
import { Alert, AlertDescription } from "./ui/alert";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import CheckIn from "./CheckIn";
import type { Navigate } from "./Workspace";

export default function CareTeamHome({ navigate }: { navigate: Navigate }) {
  const { state, role, acknowledgeHandover } = useCareRelay();
  const plan = activePlan(state);
  const team = state.participants.filter((person) => person.id !== "clinician");
  const statuses = team.map((person) => {
    const assessments = plan?.items.map((item) => latestAssessment(state.assessments, person.id, item.id)).filter(Boolean) ?? [];
    const reassess = assessments.some((entry) => entry?.stale)
      || state.reminders.some((entry) => entry.participantId === person.id && entry.requiresReassessment &&
        !assessments.some((result) => result?.itemId === entry.itemId && result.status === "understood" && !result.stale));
    const clarification = state.discrepancies.some((entry) => entry.status === "open" && entry.participantId === person.id);
    const understood = !reassess && !clarification && assessments.some((entry) => entry?.status === "understood");
    const status = reassess ? "Reassessment due" : clarification ? "Needs clarification" : understood ? "Recall confirmed" : "Awaiting care check";
    return { ...person, understood, status };
  });

  const teamList = <CareSection title={role === "clinician" ? "Family understanding" : "Family care team"}
    action={<Button variant="ghost" onClick={() => navigate("care-team")}>View team</Button>}>
    {statuses.map((person) => <CareRow key={person.id} icon={UserRound} title={person.name}
      detail={languageLabels[person.language]} action={<Badge variant="secondary" className="text-wrap">{person.status}</Badge>} />)}
  </CareSection>;

  if (role === "clinician") {
    const conflicts = state.discrepancies.filter((entry) => entry.type === "source-conflict" && entry.status === "open").length;
    const questions = state.escalations.filter((entry) => entry.status === "open").length;
    return <div className="role-home">
      <PageHeading title="Care overview" description="Review instructions and help families understand care." />
      <div className="clinician-metrics">
        <Metric label="Active plans" value={plan ? 1 : 0} onClick={() => navigate("care-plan")} />
        <Metric label="Source conflicts" value={conflicts} onClick={() => navigate("care-plan")} />
        <Metric label="Care checks aligned" value={`${statuses.filter((person) => person.understood).length}/${team.length}`} onClick={() => navigate("care-team")} />
      </div>
      <CareSection title="Discharge care plan" action={<PlanStatus plan={plan} emptyLabel="Draft" />}>
        <CareRow icon={FileText} title={plan ? "Verified instructions" : "Care plan verification"}
          detail={plan ? `${plan.items.length} clinician-approved instructions` : "Import source documents or enter instructions to begin."}
          action={<Button onClick={() => navigate("care-plan")}>Review care plan</Button>} />
        {conflicts > 0 && <Alert className="care-warning"><TriangleAlert /><AlertDescription>Review {conflicts} open {conflicts === 1 ? "source conflict" : "source conflicts"} before approving the draft.</AlertDescription></Alert>}
      </CareSection>
      <CareSection title="Questions for the clinician">
        <CareRow icon={BellRing} title={questions === 0 ? "No open questions" : `${questions} awaiting review`}
          action={<Button variant="outline" onClick={() => navigate("questions")}>Open queue</Button>} />
      </CareSection>
      {teamList}
      <CheckIn />
    </div>;
  }

  const handovers = state.handovers.filter((entry) => entry.assigneeId === role);
  return <div className="role-home">
    <PageHeading title={`Welcome, ${roleLabels[role]}`} description="See what you’re responsible for and help the patient recover at home." />
    <PlanStatus plan={plan} />
    <CareSection title="Your responsibilities" action={<Button variant="ghost" onClick={() => navigate("care-team", { teamTab: "Handovers" })}>View handovers</Button>}>
      {handovers.length === 0 && <p className="care-detail mt-3">Assignments will appear here when the care team proposes them.</p>}
      {handovers.map((entry) => <CareRow key={entry.id} icon={ListChecks} title={plan?.items.find((item) => item.id === entry.itemId)?.title ?? "Care responsibility"}
        detail={entry.text} action={entry.status === "pending"
          ? <Button onClick={() => acknowledgeHandover(entry.id)}>Acknowledge</Button>
          : <Badge variant="secondary"><ClipboardCheck />Acknowledged</Badge>} />)}
    </CareSection>
    <CareSection title="Check your understanding">
      <CareRow icon={ShieldCheck} title="A quick care check" detail="Explain the instructions in your own words."
        action={<Button onClick={() => navigate("teach-back")}><Mic />Start care check</Button>} />
    </CareSection>
    {teamList}
    <CheckIn />
  </div>;
}

function Metric({ label, value, onClick }: { label: string; value: number | string; onClick: () => void }) {
  return <Card className="metric-card gap-0 py-0">
    <button type="button" onClick={onClick}><span>{label}</span><strong>{value}</strong></button>
  </Card>;
}
