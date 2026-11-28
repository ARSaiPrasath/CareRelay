"use client";

import { useState, type FormEvent } from "react";
import {
  ArrowUpRight, AudioLines, BellRing, Check, CheckCircle2, ClipboardCheck, FileText, GitCompare,
  History, Link2, MessageCircle, Plus, ShieldCheck, TriangleAlert, UsersRound,
} from "lucide-react";
import { activePlan, findWarningSign, languageLabels, normalizeCareText, roleLabels, type AuditLog, type CareItem, type Role, type SourceRef } from "@/lib/domain";
import { useCareRelay } from "@/lib/store";
import { copyText, dictionaryPayload, downloadDictionary, planDictionary } from "@/lib/companion";
import DictationField from "./DictationField";
import EmergencyAlert from "./EmergencyAlert";
import type { Navigate } from "./Workspace";
import { PageHeading } from "./care-ui";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Textarea } from "./ui/textarea";

const tabs = ["Discrepancies", "Handovers", "Escalations", "Activity"] as const;
export type TeamTab = (typeof tabs)[number];

export default function Team({ navigate, initialTab = "Discrepancies", queueOnly = false }: {
  navigate: Navigate; initialTab?: TeamTab; queueOnly?: boolean;
}) {
  const { state, role, setRole, resolveDiscrepancy, createHandover, acknowledgeHandover, removeHandover, resolveEscalation, addEscalation, pilot } = useCareRelay();
  const [tab, setTab] = useState<TeamTab>(initialTab);
  const [inviteRole, setInviteRole] = useState<"patient" | "caregiver1" | "caregiver2">("caregiver1");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviting, setInviting] = useState(false);
  const [inviteUrl, setInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [handover, setHandover] = useState("");
  const [handoverHint, setHandoverHint] = useState("");
  const [dutyId, setDutyId] = useState("");
  const [assigneeId, setAssigneeId] = useState<Role>("caregiver1");
  const [question, setQuestion] = useState("");
  const [urgent, setUrgent] = useState<CareItem>();
  const [responses, setResponses] = useState<Record<string, string>>({});
  const plan = activePlan(state);
  const people = state.participants.filter((person) => person.id !== "clinician");
  const dictionary = planDictionary(plan, state.participants.map((person) => person.name));
  const duties = plan?.items.filter((item) => item.kind === "duty") ?? [];
  const duty = duties.find((item) => item.id === dutyId) ?? duties[0];
  const language = state.participants.find((person) => person.id === role)?.language ?? "en";
  const escalations = state.escalations.filter((entry) => role === "clinician" || entry.participantId === role);
  const openIssues = state.discrepancies.filter((entry) => entry.status === "open");
  const pendingHandover = state.handovers.filter((entry) => entry.status === "pending").length;

  async function makeInvite() {
    const url = new URL(window.location.href);
    if (pilot) {
      setInviting(true);
      setInviteError("");
      setInviteUrl("");
      try {
        const response = await fetch("/api/pilot/invite", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
        });
        const payload = await response.json();
        if (!response.ok) { setInviteError(payload.error); return; }
        const link = new URL(payload.path, url.origin).href;
        setInviteUrl(link);
        setCopied(await copyText(link));
      } catch { setInviteError("The invitation could not be created."); }
      finally { setInviting(false); }
      return;
    }
    url.searchParams.set("invite", inviteRole);
    const fragment = new URLSearchParams();
    if (dictionary?.entries.length) fragment.set("vocab", dictionaryPayload(dictionary));
    url.hash = fragment.size ? `recovery?${fragment}` : "recovery";
    setInviteUrl(url.href);
    setCopied(await copyText(url.href));
  }

  async function postHandover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!duty || !handover.trim()) return;
    if (pilot?.pending || await createHandover({ text: handover.trim(), itemId: duty.id, assigneeId }) === false) return;
    setHandover("");
    setHandoverHint("");
  }

  function fillAssignment() {
    const agreement = normalizeCareText(handover);
    const matchingPeople = people.filter((person) => person.id !== "patient" && agreement.includes(normalizeCareText(person.name)));
    const matchingDuties = duties.filter((item) => agreement.includes(normalizeCareText(item.title)));
    if (matchingPeople.length === 1) setAssigneeId(matchingPeople[0].id);
    if (matchingDuties.length === 1) setDutyId(matchingDuties[0].id);
    setHandoverHint(
      matchingPeople.length === 1 && matchingDuties.length === 1
        ? "Suggested assignment filled. Check the caregiver and responsibility before proposing it."
        : "Choose any missing or ambiguous fields before proposing the assignment."
    );
  }

  async function postQuestion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question.trim() || pilot?.pending) return;
    const warning = plan && findWarningSign(plan.items, question);
    if (warning) setUrgent(warning);
    const saved = await addEscalation({ participantId: role, question: question.trim(),
      context: warning?.instruction ?? "Question submitted from the Care Team escalation queue.", urgent: Boolean(warning), itemId: warning?.id });
    if (saved !== false) setQuestion("");
  }

  return (
    <div className={queueOnly ? "team-view team-queue" : "team-view"}>
      <PageHeading title={queueOnly ? (role === "clinician" ? "Clinician questions" : "My questions") : role === "clinician" ? "Shared understanding" : role === "patient" ? "Family care team" : "Care team"}
        description={queueOnly ? "Review questions and follow up with the care team." : "See what needs clarification and coordinate responsibilities."} />
      {urgent && <EmergencyAlert warning={urgent} language={language} speed={state.settings.playbackSpeed} dismiss={() => setUrgent(undefined)} />}
      {!queueOnly && <Card className="gap-0">
        <div className="card-heading"><div><span className="section-icon violet"><UsersRound size={20} /></span><h2>Comprehension by participant</h2></div></div>
        <div className="participant-grid">
          {people.map((person, index) => {
            const latestByItem = new Map<string, (typeof state.assessments)[number]>();
            for (const assessment of state.assessments.filter((entry) => entry.participantId === person.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
              if (!latestByItem.has(assessment.itemId)) latestByItem.set(assessment.itemId, assessment);
            }
            const entries = [...latestByItem.values()];
            const unread = entries.filter((entry) => entry.stale).length;
            const review = unread > 0 || state.reminders.some((entry) => entry.participantId === person.id && entry.requiresReassessment &&
              !entries.some((result) => result.itemId === entry.itemId && result.status === "understood" && !result.stale));
            const participantIssues = openIssues.filter((entry) => entry.participantId === person.id).length;
            const complete = entries.filter((entry) => !entry.stale && entry.status === "understood").length;
            return <article className="participant-card" key={person.id}>
              <div className="person-row"><span className={`person-avatar tone-${index}`}>{person.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><div><strong>{person.name}</strong><small>{languageLabels[person.language]}</small></div></div>
              <div className="participant-status"><span className={`badge ${review || participantIssues ? "warning" : complete ? "good" : "neutral"}`}>{review ? "Reassessment due" : participantIssues ? "Needs clarification" : complete ? "Recall confirmed" : "Awaiting teach-back"}</span>
                {(person.id === role || (role === "clinician" && !pilot)) && <Button type="button" variant="ghost" onClick={() => { setRole(person.id); navigate("teach-back"); }}>Care check <ArrowUpRight aria-hidden="true" /></Button>}</div>
              {entries.length > 0 && <details className="assessment-details"><summary>Review responses ({entries.length})</summary><ul>{entries.map((entry) => <li key={entry.id}><strong>{plan?.items.find((item) => item.id === entry.itemId)?.title ?? entry.itemId}</strong><small>{entry.stale ? "Reassessment due" : entry.status} · v{entry.version}</small><p>“{entry.response}”</p><p>{entry.feedback}</p></li>)}</ul></details>}
            </article>;
          })}
        </div>
      </Card>}
      <div className="team-layout">
        <Card className="gap-0 reconciliation-panel">
          {!queueOnly && <div className="view-tabs" aria-label="Care team views">
            {tabs.map((name) => <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{name}{name === "Discrepancies" && <span>{openIssues.length}</span>}{name === "Handovers" && pendingHandover > 0 && <span>{pendingHandover}</span>}</button>)}
          </div>}
          {tab === "Discrepancies" && <div className="tab-content">
            <div className="card-heading"><div><span className="section-icon amber"><GitCompare size={20} /></span><h2>Discrepancies</h2></div></div>
            {state.discrepancies.length === 0 && <p className="empty-copy">There are no discrepancies to review.</p>}
            {[...state.discrepancies].sort((a, b) => Number(a.status === "resolved") - Number(b.status === "resolved")).map((entry) => {
              const person = entry.participantId && people.find((participant) => participant.id === entry.participantId);
              return <article key={entry.id} className="issue-row">
                <span className={`list-icon ${entry.status === "open" ? "amber" : "mint"}`}>{entry.status === "open" ? <TriangleAlert size={19} /> : <CheckCircle2 size={19} />}</span>
                <div><h3>{entry.title}</h3><p>{entry.description}</p>
                  {entry.sources.length > 0 && <details className="assessment-details"><summary>View supporting evidence</summary><div className="evidence-list">{entry.sources.map((source, index) => <div key={index}><FileText size={15} /><SourceEvidence source={source} /></div>)}</div></details>}
                  {entry.status === "open" && <div className="issue-actions">
                    {person && (person.id === role || (role === "clinician" && !pilot)) && <button className="text-button" type="button" onClick={() => { setRole(person.id); navigate("teach-back", { itemId: entry.itemId }); }}>Reassess {person.name}</button>}
                    {entry.type === "source-conflict" && <button className="text-button" type="button" onClick={() => navigate("care-plan")}>Review care plan</button>}
                    {entry.type.startsWith("duty-") && <button className="text-button" type="button" onClick={() => setTab("Handovers")}>Review assignments</button>}
                    {role === "clinician" && !entry.type.startsWith("duty-") && entry.type !== "source-conflict" && <button className="text-button" type="button" onClick={() => resolveDiscrepancy(entry.id)}>Mark reviewed</button>}
                  </div>}
                </div>
                <span className={`badge ${entry.status === "open" ? "warning" : "good"}`}>{entry.status === "open" ? "Open" : "Resolved"}</span>
              </article>;
            })}
          </div>}
          {tab === "Handovers" && <div className="tab-content">
            <div className="card-heading"><div><span className="section-icon mint"><ClipboardCheck size={20} /></span><h2>Care handovers</h2></div></div>
            {!duties.length ? <p className="empty-copy">Handover assignments require a verified plan with documented responsibilities.</p> : (
              <form className="stack-form" onSubmit={postHandover}>
                <div className="form-columns"><label className="field"><span>Responsibility</span><select value={duty?.id} onChange={(event) => setDutyId(event.target.value)}>{duties.map((duty) => <option value={duty.id} key={duty.id}>{duty.title}</option>)}</select></label><label className="field"><span>Assigned caregiver</span><select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value as Role)}>{people.filter((person) => person.id !== "patient").map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label></div>
                <DictationField id="handover-notes" label="Handover agreement" value={handover} onChange={(value) => { setHandover(value); setHandoverHint(""); }} placeholder="Say or type what the caregiver agreed to do…" />
                <div className="handover-controls"><button type="button" className="button secondary" disabled={!handover.trim()} onClick={fillAssignment}>Fill from agreement</button><button type="submit" className="button primary" disabled={!handover.trim()}><Plus size={18} /> Propose handover</button></div>
                {handoverHint && <p className="muted" role="status">{handoverHint}</p>}
              </form>
            )}
            {state.handovers.map((entry) => <article className="issue-row" key={entry.id}>
              <span className="list-icon mint"><ClipboardCheck size={19} /></span>
              <div><h3>{duties.find((duty) => duty.id === entry.itemId)?.title ?? "Care responsibility"}</h3><p>{entry.text}</p><p className="muted">Assigned to {people.find((person) => person.id === entry.assigneeId)?.name}</p><div className="issue-actions">{entry.status === "pending" && role === entry.assigneeId && <button className="text-button" onClick={() => acknowledgeHandover(entry.id)}><Check size={17} /> Acknowledge</button>}{(role === "clinician" || role === entry.authorId || role === entry.assigneeId) && <button className="text-button" onClick={() => removeHandover(entry.id)}>Remove assignment</button>}</div></div>
              <span className={`badge ${entry.status === "pending" ? "warning" : "good"}`}>{entry.status === "pending" ? "Pending" : "Acknowledged"}</span>
            </article>)}
          </div>}
          {tab === "Escalations" && <div className="tab-content">
            <div className="card-heading"><div><span className="section-icon violet"><BellRing size={20} /></span><h2>Voice-to-clinician queue</h2></div></div>
            {role !== "clinician" && <form className="stack-form" onSubmit={postQuestion}><DictationField id="escalation-question" label="What would you like to ask the clinician?" value={question} onChange={setQuestion} placeholder="Speak or type a question about the verified plan…" /><button className="button primary" disabled={!question.trim()}><MessageCircle size={17} /> Send to demo queue</button></form>}
            {escalations.length === 0 && <p className="empty-copy">The escalation queue is clear.</p>}
            {[...escalations].reverse().map((entry) => <article className="issue-row" key={entry.id}>
              <span className={`list-icon ${entry.urgent ? "amber" : "violet"}`}><MessageCircle size={19} /></span>
              <div><h3>{entry.question}</h3><p>{entry.context}</p><p className="muted">{state.participants.find((person) => person.id === entry.participantId)?.name} · {entry.version ? `Plan v${entry.version}` : "Draft"}</p>
                {entry.response && <p className="banner response-banner">{entry.response}</p>}
                {role === "clinician" && entry.status === "open" && <form className="resolve-form" onSubmit={(event) => { event.preventDefault(); const response = responses[entry.id]?.trim(); if (response) resolveEscalation(entry.id, response); }}><label className="field"><span>Clinician response</span><Textarea value={responses[entry.id] ?? ""} onChange={(event) => setResponses({ ...responses, [entry.id]: event.target.value })} rows={2} /></label><Button variant="outline" type="submit" disabled={!responses[entry.id]?.trim()}>Reply and resolve</Button></form>}
              </div>
              <span className={`badge ${entry.urgent && entry.status === "open" ? "danger" : entry.status === "open" ? "warning" : "good"}`}>{entry.status === "resolved" ? "Resolved" : entry.urgent ? "Urgent" : "Open"}</span>
            </article>)}
          </div>}
          {tab === "Activity" && <div className="tab-content"><div className="card-heading"><div><span className="section-icon blue"><History size={20} /></span><h2>Activity history</h2></div></div>
            {state.audit.length ? <div className="audit-list">{state.audit.map((entry) => <AuditEvidence key={entry.id} entry={entry} />)}</div> : <p className="empty-copy">Team actions will appear here.</p>}
          </div>}
        </Card>
        {!queueOnly && (!pilot || role === "clinician") && <Card className="team-invite">
          <div className="card-heading"><div><span className="section-icon mint"><Link2 size={20} /></span><h2>{pilot ? "Invite a care team member" : "Invite a caregiver"}</h2></div></div>
          <p>{pilot ? "Use the email of an existing pilot account. The link expires after 24 hours." : "Demo links open the selected caregiver view and include the verified plan’s dictionary when available. Care plan changes are shared across roles in this browser."}</p>
          <label className="field"><span>{pilot ? "Role" : "Caregiver"}</span><select value={inviteRole} onChange={(event) => { setInviteRole(event.target.value as typeof inviteRole); setInviteUrl(""); setCopied(false); }}>{pilot && <option value="patient">{roleLabels.patient}</option>}<option value="caregiver1">{roleLabels.caregiver1}</option><option value="caregiver2">{roleLabels.caregiver2}</option></select></label>
          {pilot && <label className="field"><span>Invitee email</span><input type="email" value={inviteEmail} onChange={(event) => { setInviteEmail(event.target.value); setInviteUrl(""); }} /></label>}
          {inviteError && <p role="alert">{inviteError}</p>}
          <button type="button" className="button primary" disabled={inviting || Boolean(pilot && !inviteEmail.trim())} onClick={() => void makeInvite()}><Link2 size={17} /> {pilot ? "Create invitation" : "Copy demo invitation"}</button>
          {inviteUrl && <div className="invite-result"><p role="status">{copied ? "Invitation link copied." : "Select and copy the invitation link below."}</p><input aria-label="Invitation link" readOnly value={inviteUrl} onFocus={(event) => event.target.select()} /></div>}
          <button className="text-button" type="button" disabled={!dictionary?.entries.length} onClick={() => downloadDictionary(dictionary)}><AudioLines size={17} /> Download shared dictionary</button>
          <p className="invite-note"><ShieldCheck size={17} /> Use fictional recovery details in this demo.</p>
        </Card>}
      </div>
    </div>
  );
}

function SourceEvidence({ source }: { source: SourceRef }) {
  return <span><strong>{source.label}</strong>{source.locator && ` · ${source.locator}`}<br /><q>{source.quote}</q></span>;
}

function AuditEvidence({ entry }: { entry: AuditLog }) {
  return <div className="audit-row"><History size={17} /><div><strong>{entry.action}</strong><p>{entry.detail}</p><small>{roleLabels[entry.actorId]} · {new Date(entry.createdAt).toLocaleString()}</small></div></div>;
}
