"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Btn } from "@/components/social/kit";
import { Frame } from "@/components/social/shell";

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
    <Frame>
      <form onSubmit={(e) => void submit(e)} className="mx-auto w-full max-w-[420px] px-5 pt-[14vh] pb-10">
        <h1 className="pw-display text-[40px]">Postwala</h1>
        <p className="mt-2 text-[16px] text-ink-2">Log in to post.</p>
        <label htmlFor="password" className="mt-8 block text-[15px] font-bold">Password</label>
        <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="mt-2 h-14 w-full rounded-[8px] border-2 border-line bg-surface px-4 text-[17px] outline-none focus:border-ink" />
        {error && <p role="alert" className="mt-3 text-[15px] font-medium text-danger">{error}</p>}
        <Btn type="submit" className="mt-5 w-full" busy={busy}>Log in</Btn>
      </form>
    </Frame>
  );
}
