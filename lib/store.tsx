"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createEmptyState, defaultSettings, roleLabels, type CareState, type Role } from "./domain";
import { createCareActions, type CareActions, type Update } from "./care-actions";
import { createDemoState } from "./demo-fixture";

const storageKey = "care-relay/v2/demo";
const roleKey = "care-relay/v2/demo/role";
type ActionResult<K extends keyof CareActions> = ReturnType<CareActions[K]> |
  (K extends "addCheckIn" ? null : K extends "publishDraft" | "recordAssessment" ? never : false);
type ConnectedCareActions = { [K in keyof CareActions]: K extends "setSetting" ? CareActions[K]
  : (...args: Parameters<CareActions[K]>) => ActionResult<K> | Promise<ActionResult<K>> };

export interface CareRelayContext extends ConnectedCareActions {
  state: CareState;
  role: Role;
  ready: boolean;
  setRole(role: Role): void;
  resetDemo?: () => void;
  pilot?: { error: string; pending: boolean; signOut: () => Promise<void> };
}

export const CareRelayContextProvider = createContext<CareRelayContext | null>(null);

function fromStorage(value: string | null): CareState | null {
  if (!value) return null;
  try {
    const data = JSON.parse(value) as Partial<CareState>;
    if (
      !data.plan || !Array.isArray(data.plan.items) || !Array.isArray(data.participants) ||
      !Array.isArray(data.discrepancies)
    ) return null;
    return { ...createEmptyState(), ...data, settings: { ...defaultSettings, ...data.settings, recordingConsent: false } };
  } catch {
    return null;
  }
}

function readStorage(): CareState | null {
  try {
    return fromStorage(window.localStorage.getItem(storageKey));
  } catch {
    return null;
  }
}

function writeStorage(state: CareState): boolean {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify({ ...state, settings: { ...state.settings, recordingConsent: false } }));
    return true;
  } catch {
    return false;
  }
}

function readRole(): Role {
  try {
    const saved = window.sessionStorage.getItem(roleKey);
    if (saved && Object.hasOwn(roleLabels, saved)) return saved as Role;
  } catch {
    // Session navigation works with the default role when storage is blocked.
  }
  return "patient";
}

function saveRole(role: Role): void {
  try {
    window.sessionStorage.setItem(roleKey, role);
  } catch {
    // Role can still change in memory.
  }
}

export function CareRelayProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(createEmptyState);
  const [role, changeRole] = useState<Role>("patient");
  const [ready, setReady] = useState(false);
  const stateRef = useRef(state);
  const persistenceBlocked = useRef(false);

  useEffect(() => {
    const stored = readStorage() ?? createDemoState();
    stateRef.current = stored;
    setState(stored);
    persistenceBlocked.current = !writeStorage(stored);
    changeRole(readRole());
    setReady(true);
    function synchronize(event: StorageEvent) {
      if (persistenceBlocked.current || (event.key !== storageKey && event.key !== null)) return;
      const next = readStorage() ?? createDemoState();
      next.settings.recordingConsent = stateRef.current.settings.recordingConsent;
      stateRef.current = next;
      setState(next);
    }
    window.addEventListener("storage", synchronize);
    return () => window.removeEventListener("storage", synchronize);
  }, []);

  const value = useMemo<CareRelayContext>(() => {
    function commit(update: Update): boolean {
      const current = (persistenceBlocked.current ? null : readStorage()) ?? stateRef.current;
      current.settings.recordingConsent = stateRef.current.settings.recordingConsent;
      const next = update(current);
      if (next === current) return false;
      stateRef.current = next;
      persistenceBlocked.current = !writeStorage(next);
      setState(next);
      return true;
    }

    return {
      state, role, ready,
      resetDemo() {
        const next = createDemoState();
        stateRef.current = next;
        persistenceBlocked.current = !writeStorage(next);
        setState(next);
        saveRole("patient");
        changeRole("patient");
      },
      setRole(next) {
        saveRole(next);
        changeRole(next);
      },
      ...createCareActions(role, commit),
    };
  }, [state, role, ready]);

  return <CareRelayContextProvider.Provider value={value}>{children}</CareRelayContextProvider.Provider>;
}

export function useCareRelay(): CareRelayContext {
  const context = useContext(CareRelayContextProvider);
  if (!context) throw new Error("CareRelayProvider is required.");
  return context;
}
