"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui";

export function LoginForm() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      if (res.ok) {
        router.replace("/");
        return router.refresh();
      }
      setError(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "That did not work. Try again.");
    } catch {
      setError("No internet. Try again.");
    }
    setBusy(false);
  };

  return (
    <main className="grid min-h-[100dvh] place-items-center px-5 py-10">
      <form onSubmit={(e) => void submit(e)} className="w-full max-w-sm">
        <h1 className="font-display text-[40px]">Postwala</h1>
        <p className="mt-2 text-[16px] text-ink-2">Log in to post.</p>
        <label htmlFor="password" className="mt-8 block text-[14px] font-semibold">Password</label>
        <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 h-14 w-full rounded-2xl border border-line-strong/60 bg-surface px-4 text-[17px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/25" />
        {error && <p role="alert" className="mt-3 text-[15px] font-medium text-danger">{error}</p>}
        <Button type="submit" size="xl" block className="mt-5" loading={busy}>Log in</Button>
      </form>
    </main>
  );
}
