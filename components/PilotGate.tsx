"use client";

import { useState, type FormEvent } from "react";
import { HeartPulse } from "lucide-react";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

export default function PilotGate({ message, onReady }: { message?: string; onReady: () => Promise<boolean> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const invite = /^#join=([\da-f]{64})$/.exec(window.location.hash)?.[1];
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/pilot/session", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), password: form.get("password"), invite }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload.error);
        return;
      }
      if (invite) window.history.replaceState(null, "", window.location.pathname);
      await onReady();
    } catch {
      setError("Sign-in is unavailable. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="mx-auto max-w-lg px-4 py-12">
    <Card className="gap-4">
      <div className="brand-icon"><HeartPulse aria-hidden="true" /></div>
      <h1>Sign in to CareRelay</h1>
      <p className="muted">Use the email and password provided for this invite-only pilot. Enter fictional care information only.</p>
      <form className="grid gap-4" onSubmit={signIn}>
        <label className="field"><span>Email</span><input name="email" type="email" autoComplete="username" required /></label>
        <label className="field"><span>Password</span><input name="password" type="password" autoComplete="current-password" required /></label>
        <Button disabled={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</Button>
      </form>
      {(error || message) && <p className="banner" role="status">{error || message}</p>}
    </Card>
  </main>;
}
