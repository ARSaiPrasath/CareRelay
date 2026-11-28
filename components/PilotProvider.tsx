"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { defaultSettings, type CareItem, type CareState, type Role } from "@/lib/domain";
import { CareRelayContextProvider, type CareRelayContext } from "@/lib/store";
import type { PilotCommand } from "@/lib/pilot-commands";
import PilotGate from "./PilotGate";

type Snapshot = { state: CareState; revision: number; role: Role; warning?: CareItem };

export default function PilotProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(0);
  const [settings, setSettings] = useState({ ...defaultSettings });
  const current = useRef<Snapshot>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const generation = useRef(0);
  const outstanding = useRef(0);

  const accept = useCallback((data: Snapshot) => {
    if (!current.current || current.current.revision <= data.revision) {
      current.current = data;
      setSnapshot(data);
    }
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    const atStart = generation.current;
    try {
      const response = await fetch("/api/pilot/workspace", { cache: "no-store" });
      const data = await response.json();
      if (atStart !== generation.current) return false;
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          current.current = undefined;
          setSnapshot(undefined);
        }
        if (!quiet || response.status !== 401) setError(response.status === 401 ? "" : data.error);
        return false;
      }
      accept(data);
      if (!quiet) setError("");
      return true;
    } catch {
      if (atStart === generation.current && !quiet) setError("The shared workspace is unavailable. Check your connection.");
      return false;
    } finally {
      if (atStart === generation.current) setLoading(false);
    }
  }, [accept]);

  useEffect(() => {
    void refresh();
    function update() {
      if (document.visibilityState === "visible" && outstanding.current === 0 && current.current) void refresh(true);
    }
    const interval = setInterval(update, 12_000);
    window.addEventListener("focus", update);
    return () => { clearInterval(interval); window.removeEventListener("focus", update); };
  }, [refresh]);

  async function signOut() {
    try {
      await queue.current;
      const response = await fetch("/api/pilot/session", { method: "DELETE" });
      if (!response.ok) throw new Error();
      generation.current++;
      current.current = undefined;
      setSnapshot(undefined);
      setSettings({ ...defaultSettings });
      setError("");
      window.history.replaceState(null, "", window.location.pathname);
    } catch {
      setError("Could not sign out. Try again.");
    }
  }

  function submit(command: PilotCommand): Promise<Snapshot | undefined> {
    const atStart = generation.current;
    outstanding.current++;
    setPending(outstanding.current);
    const save = queue.current.then(async () => {
      if (atStart !== generation.current || !current.current) return undefined;
      try {
        const response = await fetch("/api/pilot/workspace", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ command, revision: current.current.revision }),
        });
        const data = await response.json();
        if (atStart !== generation.current) return undefined;
        if (!response.ok) {
          if ([401, 403, 409].includes(response.status)) await refresh(true);
          setError(data.error);
          return undefined;
        }
        accept(data);
        setError("");
        return data as Snapshot;
      } catch {
        setError("The shared workspace could not save the change. Try again.");
        return undefined;
      }
    }).finally(() => { outstanding.current--; setPending(outstanding.current); });
    queue.current = save;
    return save;
  }

  if (loading) return <main className="p-8" role="status">Opening the CareRelay pilot…</main>;
  if (!snapshot) return <PilotGate message={error} onReady={refresh} />;
  const { role } = snapshot;

  const actions: CareRelayContext = {
    state: { ...snapshot.state, settings },
    role, ready: true, setRole() {},
    pilot: { error, pending: pending > 0, signOut },
    setSetting(key, value) { setSettings((previous) => ({ ...previous, [key]: value })); },
    setLanguage(person, language) { void submit({ action: "setLanguage", args: [person, language] }); },
    async openRevision() { if (!await submit({ action: "openRevision", args: [] })) return false; },
    async updateDraftItem(item) { if (!await submit({ action: "updateDraftItem", args: [item] })) return false; },
    async removeDraftItem(id) { if (!await submit({ action: "removeDraftItem", args: [id] })) return false; },
    async importSource(source, items) { if (!await submit({ action: "importSource", args: [source, items, true] })) return false; },
    async removeSource(id) { await submit({ action: "removeSource", args: [id] }); },
    async resolveDiscrepancy(id) { await submit({ action: "resolveDiscrepancy", args: [id] }); },
    async publishDraft() { return Boolean(await submit({ action: "publishDraft", args: [] })); },
    async recordAssessment(answer, version) {
      return Boolean(await submit({ action: "recordAssessment", args: [{
        itemId: answer.itemId, response: answer.response, transcriptionConfidence: answer.transcriptionConfidence,
      }, version ?? snapshot.state.plan.version] }));
    },
    async createHandover(agreement) {
      if (agreement.assigneeId === "caregiver1" || agreement.assigneeId === "caregiver2") {
        if (!await submit({ action: "createHandover", args: [{ ...agreement, assigneeId: agreement.assigneeId }] })) return false;
      }
    },
    async acknowledgeHandover(id) { await submit({ action: "acknowledgeHandover", args: [id] }); },
    async removeHandover(id) { await submit({ action: "removeHandover", args: [id] }); },
    async addCheckIn({ text }) {
      const result = await submit({ action: "addCheckIn", args: [{ text }] });
      if (!result) return null;
      return result.warning;
    },
    async addEscalation(input) { if (!await submit({ action: "addEscalation", args: [{
      question: input.question, context: input.context, itemId: input.itemId,
    }] })) return false; },
    async resolveEscalation(id, response) { await submit({ action: "resolveEscalation", args: [id, response] }); },
    async dismissReminder(id) { await submit({ action: "dismissReminder", args: [id] }); },
  };

  return <CareRelayContextProvider.Provider value={actions}>{children}</CareRelayContextProvider.Provider>;
}
