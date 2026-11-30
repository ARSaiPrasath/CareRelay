"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, ClipboardList, HeartPulse, Home, MessageCircleQuestion, Mic, RotateCcw, SlidersHorizontal, Sparkles, UsersRound, Volume2, X, type LucideIcon } from "lucide-react";
import { languageLabels, roleLabels, type Language, type Role } from "@/lib/domain";
import { dictionaryPayload, parseDictionary, type DictionarySnapshot } from "@/lib/companion";
import { patientCopy } from "@/lib/patient-copy";
import type { ConversationTopic } from "@/lib/plan-conversation";
import { useCareRelay } from "@/lib/store";
import { speakText } from "@/lib/voice";
import CarePlan from "./CarePlan";
import CareTeamHome from "./CareTeamHome";
import Companion from "./Companion";
import PatientHome from "./PatientHome";
import PlanConversation from "./PlanConversation";
import TeachBack from "./TeachBack";
import Team, { type TeamTab } from "./Team";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

export type View = "recovery" | "talk" | "teach-back" | "care-plan" | "care-team" | "questions";
type ViewOptions = { itemId?: string; topic?: ConversationTopic; teamTab?: TeamTab; voiceIntent?: boolean };
type Route = { page: View } & ViewOptions;
export type Navigate = (page: View, options?: ViewOptions) => void;

const roles: Role[] = ["patient", "caregiver1", "caregiver2", "clinician"];
const languages = Object.keys(languageLabels) as Language[];
const views: View[] = ["recovery", "talk", "teach-back", "care-plan", "care-team", "questions"];
type NavItem = { id: View; label: string; icon: LucideIcon };

function navItems(role: Role, language: Language): NavItem[] {
  if (role === "clinician") return [
    { id: "recovery", label: "Overview", icon: Home },
    { id: "care-plan", label: "Care plan", icon: ClipboardList },
    { id: "care-team", label: "Reconcile", icon: UsersRound },
    { id: "questions", label: "Questions", icon: MessageCircleQuestion },
  ];
  if (role === "patient") {
    const text = patientCopy[language];
    return [
      { id: "recovery", label: text.navHome, icon: Home },
      { id: "talk", label: text.navTalk, icon: Mic },
      { id: "care-plan", label: text.navPlan, icon: ClipboardList },
    ];
  }
  return [
    { id: "recovery", label: "Today", icon: Home },
    { id: "talk", label: "Talk", icon: Mic },
    { id: "care-plan", label: "My plan", icon: ClipboardList },
    { id: "care-team", label: "Care team", icon: UsersRound },
  ];
}

function readRoute(): Route | null {
  const [target, raw] = window.location.hash.slice(1).split("?", 2);
  if (!target) return { page: "recovery" };
  const page = views.find((view) => view === target);
  if (!page) return null;
  const params = new URLSearchParams(raw);
  const topic = params.get("topic");
  const teamTab = params.get("tab");
  return {
    page,
    itemId: params.get("item") ?? undefined,
    topic: topic === "medication" || topic === "appointment" || topic === "precaution" ? topic : undefined,
    teamTab: teamTab === "Handovers" || teamTab === "Escalations" ? teamTab : undefined,
    voiceIntent: params.get("voice") === "1",
  };
}

function RoleNavigation({ role, language, page, navigate, mobile = false }: { role: Role; language: Language; page: View; navigate: Navigate; mobile?: boolean }) {
  const items = navItems(role, language);
  return <nav className={mobile ? "bottom-nav" : "sidebar-nav"} data-count={items.length} aria-label={mobile ? "Mobile navigation" : "Desktop navigation"}>
    {items.map(({ id, label, icon: Icon }) => {
      const current = page === id || (id === "talk" && page === "teach-back");
      return <Button key={id} asChild variant="ghost" className="navigation-link">
        <a href={`#${id}`} aria-current={current ? "page" : undefined} onClick={(event) => {
          if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          navigate(id);
        }}><Icon aria-hidden="true" /><span>{label}</span></a>
      </Button>;
    })}
  </nav>;
}

export default function Workspace() {
  const { state, role, setRole, setLanguage, resetDemo, ready, dismissReminder, pilot } = useCareRelay();
  const [route, setRoute] = useState<Route>({ page: "recovery" });
  const [companion, setCompanion] = useState(false);
  const [demoMenu, setDemoMenu] = useState(false);
  const wisprTrigger = useRef<HTMLButtonElement>(null);
  const [notices, setNotices] = useState(false);
  const [invited, setInvited] = useState(false);
  const [invitedDictionary, setInvitedDictionary] = useState<DictionarySnapshot | null>(null);
  const person = state.participants.find((participant) => participant.id === role);
  const language: Language = person?.language ?? "en";
  const text = patientCopy[language];
  const reminders = state.reminders.filter((item) => !item.dismissed && (role === "clinician" || item.participantId === role));
  const escalations = state.escalations.filter((item) => item.status === "open" && (role === "clinician" || item.participantId === role));

  useEffect(() => {
    function readLocation() {
      const location = readRoute();
      if (location) setRoute(location);
    }
    readLocation();
    window.addEventListener("hashchange", readLocation);
    return () => window.removeEventListener("hashchange", readLocation);
  }, []);

  useEffect(() => {
    if (!ready || pilot) return;
    const url = new URL(window.location.href);
    const invitation = url.searchParams.get("invite");
    if (invitation !== "caregiver1" && invitation !== "caregiver2") {
      try { setInvitedDictionary(parseDictionary(sessionStorage.getItem("care-relay/v2/invited-dictionary"))); } catch { /* optional storage */ }
      return;
    }
    const fragment = new URLSearchParams(url.hash.split("?")[1]);
    const dictionary = parseDictionary(fragment.get("vocab"));
    setInvitedDictionary(dictionary);
    try {
      if (dictionary) sessionStorage.setItem("care-relay/v2/invited-dictionary", dictionaryPayload(dictionary));
      else sessionStorage.removeItem("care-relay/v2/invited-dictionary");
    } catch { /* optional storage */ }
    setRole(invitation);
    setInvited(true);
    url.searchParams.delete("invite");
    url.hash = "recovery";
    window.history.replaceState(null, "", url);
    setRoute({ page: "recovery" });
  }, [ready, setRole, pilot]);

  function navigate(page: View, options: ViewOptions = {}) {
    setNotices(false);
    setDemoMenu(false);
    setRoute({ page, ...options });
    const params = new URLSearchParams();
    if (options.itemId) params.set("item", options.itemId);
    if (options.topic) params.set("topic", options.topic);
    if (options.teamTab) params.set("tab", options.teamTab);
    if (options.voiceIntent) params.set("voice", "1");
    window.location.hash = params.size ? `${page}?${params}` : page;
    window.scrollTo({ top: 0 });
  }

  function hearCurrentScreen() {
    const prompt = route.page === "recovery" ? `${text.greeting}. ${text.ask} ${text.tapToSpeak}.`
      : route.page === "talk" ? `${text.talk}. ${text.talkHint}`
      : route.page === "teach-back" ? `${text.tileCheck}. ${text.checkHint}`
      : `${text.navPlan}. ${text.today}`;
    speakText(prompt, language, state.settings.playbackSpeed, () => undefined);
  }

  return <div className="workspace">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <header className="topbar">
      <a className="wordmark" href="#recovery" onClick={() => navigate("recovery")}>
        <span className="brand-icon"><HeartPulse size={25} aria-hidden="true" /></span>CareRelay
      </a>
      <div className="top-actions">
        {role === "patient" ? <>
          <Button variant="outline" onClick={() => setLanguage("patient", language === "ta" ? "en" : "ta")} aria-label="Switch language">
            {language === "ta" ? "English" : "தமிழ்"}
          </Button>
          <Button variant="outline" onClick={hearCurrentScreen}>
            <Volume2 aria-hidden="true" /><span>{text.hearScreen}</span>
          </Button>
          {pilot && <Button variant="ghost" onClick={() => void pilot.signOut()} aria-label={`Sign out as ${roleLabels[role]}`}>Sign out</Button>}
          <div className="demo-menu-wrap">
            <Button ref={wisprTrigger} variant="ghost" aria-expanded={demoMenu} aria-label={text.demoControls} onClick={() => setDemoMenu(!demoMenu)}>
              <SlidersHorizontal aria-hidden="true" /><span>{text.demoControls}</span>
            </Button>
            {demoMenu && <Card className="demo-menu" aria-label={text.demoControls}>
              <div className="demo-menu-head">
                <strong>{text.demoControls}</strong>
                <Button size="icon" variant="ghost" aria-label="Close menu" onClick={() => setDemoMenu(false)}><X /></Button>
              </div>
              {!pilot && <NativeSelect aria-label="Demo role" value={role} onChange={(event) => { setRole(event.target.value as Role); setDemoMenu(false); navigate("recovery"); }}>
                {roles.map((id) => <NativeSelectOption key={id} value={id}>{roleLabels[id]}</NativeSelectOption>)}
              </NativeSelect>}
              <NativeSelect aria-label="Language" value={language} onChange={(event) => setLanguage(role, event.target.value as Language)}>
                {languages.map((lang) => <NativeSelectOption key={lang} value={lang}>{languageLabels[lang]}</NativeSelectOption>)}
              </NativeSelect>
              {!pilot && resetDemo && <Button variant="outline" onClick={() => { resetDemo(); setDemoMenu(false); navigate("recovery"); }}>
                <RotateCcw aria-hidden="true" />{text.resetDemo}
              </Button>}
              <Button variant="outline" onClick={() => { setDemoMenu(false); setCompanion(true); }}>
                <Sparkles aria-hidden="true" />Wispr
              </Button>
            </Card>}
          </div>
        </> : <>
          <NativeSelect aria-label="Language" value={language} onChange={(event) => setLanguage(role, event.target.value as Language)}>
            {languages.map((lang) => <NativeSelectOption key={lang} value={lang}>{languageLabels[lang]}</NativeSelectOption>)}
          </NativeSelect>
          {!pilot && <NativeSelect aria-label="Demo role" value={role} onChange={(event) => { setRole(event.target.value as Role); navigate("recovery"); }}>
            {roles.map((id) => <NativeSelectOption key={id} value={id}>{roleLabels[id]}</NativeSelectOption>)}
          </NativeSelect>}
          {!pilot && resetDemo && <Button variant="ghost" onClick={() => { resetDemo(); navigate("recovery"); }} aria-label="Reset demo">
            <RotateCcw aria-hidden="true" />
          </Button>}
          {pilot && <Button variant="ghost" onClick={() => void pilot.signOut()} aria-label={`Sign out as ${roleLabels[role]}`}>Sign out</Button>}
          {(reminders.length + escalations.length > 0 || notices) && <div className="notifications">
            <Button size="icon" variant="outline" className="notify-button" aria-label="Notifications" aria-expanded={notices} onClick={() => setNotices(!notices)}>
              <Bell aria-hidden="true" /><span className="notification-dot" />
            </Button>
            {notices && <Card className="notice-menu gap-0" aria-label="Notifications">
              <div className="notice-heading"><h2>Notifications</h2><Button size="icon" variant="ghost" aria-label="Close notifications" onClick={() => setNotices(false)}><X /></Button></div>
              {reminders.map((item) => <div className="notice-item" key={item.id}><span>{item.message}</span><Button variant="ghost" onClick={() => {
                if (role === "clinician" && pilot) navigate("care-team");
                else {
                  if (role === "clinician") setRole(item.participantId);
                  else dismissReminder(item.id);
                  navigate("teach-back", { itemId: item.itemId });
                }
              }}>Open</Button></div>)}
              {escalations.map((item) => <div className="notice-item" key={item.id}><span>{item.question}</span><Button variant="ghost" onClick={() => navigate("questions")}>Open</Button></div>)}
            </Card>}
          </div>}
          <Button ref={wisprTrigger} variant="outline" onClick={() => setCompanion(true)}><Sparkles aria-hidden="true" />Wispr</Button>
        </>}
      </div>
    </header>
    <div className="workspace-layout">
      <aside className="sidebar">
        <RoleNavigation role={role} language={language} page={route.page} navigate={navigate} />
        <p className="sidebar-footer">Synthetic data only</p>
      </aside>
      <main id="main-content" tabIndex={-1} className="page-content" data-role={role}>
        {pilot?.error && <p className="banner" role="alert">{pilot.error}</p>}
        {pilot?.pending && <p className="sr-only" role="status">Saving to the shared workspace</p>}
        {invited && <Card className="invite-banner gap-2 p-3">
          <p>{invitedDictionary ? "The shared dictionary is available in Wispr Companion." : "You opened a caregiver invitation."}</p>
          <Button variant="ghost" onClick={() => setCompanion(true)}>Open Wispr</Button>
          <Button variant="ghost" size="icon" aria-label="Dismiss invitation notice" onClick={() => setInvited(false)}><X /></Button>
        </Card>}
        {route.page === "recovery" && (role === "patient" ? <PatientHome navigate={navigate} /> : <CareTeamHome navigate={navigate} />)}
        {route.page === "care-plan" && <CarePlan openInstruction={(itemId) => navigate("talk", { itemId })} />}
        {route.page === "talk" && <PlanConversation key={`${role}/${person?.language}/${route.topic ?? ""}/${route.itemId ?? ""}/${Boolean(route.voiceIntent)}`}
          topic={route.topic} itemId={route.itemId} voiceIntent={route.voiceIntent}
          openPlan={() => navigate("care-plan")} openCheck={() => navigate("teach-back")} />}
        {route.page === "teach-back" && <TeachBack initialItemId={route.itemId} openCarePlan={() => navigate("care-plan")} />}
        {(route.page === "care-team" || route.page === "questions") && <Team
          key={`${route.page}/${route.teamTab ?? ""}`} navigate={navigate} queueOnly={route.page === "questions"}
          initialTab={route.page === "questions" ? "Escalations" : route.teamTab} />}
      </main>
    </div>
    <RoleNavigation role={role} language={language} page={route.page} navigate={navigate} mobile />
    <Companion open={companion} close={() => setCompanion(false)} invitedDictionary={invitedDictionary} trigger={wisprTrigger} />
  </div>;
}
