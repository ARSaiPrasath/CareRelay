import { Mic, ShieldCheck, Square, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { CarePlan } from "@/lib/domain";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

export function PageHeading({ title, description, action }: {
  title: string; description: string; action?: ReactNode;
}) {
  return <header className="care-heading">
    <div><h1>{title}</h1><p>{description}</p></div>
    {action}
  </header>;
}

export function PlanStatus({ plan, emptyLabel = "Waiting for clinician approval", verifiedLabel = "Verified plan" }: {
  plan: CarePlan | null; emptyLabel?: string; verifiedLabel?: string;
}) {
  return <Badge variant="secondary" className="plan-status"><ShieldCheck aria-hidden="true" />
    {plan ? `${verifiedLabel} · v${plan.version}` : emptyLabel}
  </Badge>;
}

export function CareRow({ icon: Icon, title, detail, action }: {
  icon: LucideIcon; title: ReactNode; detail?: ReactNode; action?: ReactNode;
}) {
  return <div className="care-row">
    <span className="care-icon"><Icon size={22} aria-hidden="true" /></span>
    <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
      <h3>{title}</h3>
      {detail && <div className="care-detail">{detail}</div>}
    </div>
    {action}
  </div>;
}

export function CareSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <Card className="care-section gap-0 py-0">
    <div className="care-card-heading"><h2>{title}</h2>{action}</div>
    {children}
  </Card>;
}

export function VoiceOrb({ label, listening = false, disabled, onClick }: {
  label: string; listening?: boolean; disabled?: boolean; onClick: () => void;
}) {
  return <div className="voice-control">
    {listening && <div className="voice-wave" aria-hidden="true">{[12, 25, 17, 34, 23, 30, 14].map((height, index) => <span key={height} style={{ height, animationDelay: `${index * 85}ms` }} />)}</div>}
    <Button type="button" className="voice-orb" aria-label={label} data-listening={listening} disabled={disabled} onClick={onClick}>
      {listening ? <Square size={32} fill="currentColor" aria-hidden="true" /> : <Mic size={38} aria-hidden="true" />}
    </Button>
    <span className="voice-orb-label" aria-hidden="true">{label}</span>
  </div>;
}
