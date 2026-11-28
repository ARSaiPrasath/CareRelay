import { CareRelayProvider } from "@/lib/store";
import Workspace from "@/components/Workspace";
import PilotProvider from "@/components/PilotProvider";
import { pilotEnabled } from "@/lib/pilot-mode";

export const dynamic = "force-dynamic";

export default function Home() {
  if (pilotEnabled) return <PilotProvider><Workspace /></PilotProvider>;
  return (
    <CareRelayProvider>
      <Workspace />
    </CareRelayProvider>
  );
}
