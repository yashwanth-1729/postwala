"use client";

import { ArrowLeftIcon, XIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { archivo } from "./font";
import "./postwala.css";

export function Frame({ children }: { children: ReactNode }) {
  return (
    <main className={cn("pw relative min-h-[100dvh]", archivo.variable)}>
      <div className="pw-airmail" aria-hidden />
      {children}
    </main>
  );
}

const SQUARE = "grid size-11 shrink-0 place-items-center rounded-[6px] bg-surface text-ink transition-colors hover:bg-surface-2 disabled:opacity-50";

export function PageHead({ title, onBack, onClose, closing, step }: { title: string; onBack?: () => void; onClose?: () => void; closing?: boolean; step?: number }) {
  return (
    <div className="mx-auto w-full max-w-[560px] px-5 pt-4">
      <div className="flex min-h-11 justify-between">
        {onBack ? <button type="button" aria-label="Back" onClick={onBack} className={SQUARE}><ArrowLeftIcon size={22} weight="bold" aria-hidden /></button> : <span />}
        {onClose && <button type="button" aria-label="Close" disabled={closing} onClick={onClose} className={SQUARE}><XIcon size={22} weight="bold" aria-hidden /></button>}
      </div>
      {step !== undefined && (
        <div role="img" aria-label={`Step ${step + 1} of 3`} className="mt-4 flex gap-1.5">
          {[0, 1, 2].map((i) => <span key={i} className={cn("h-1.5 flex-1 rounded-full transition-colors duration-300", i <= step ? "bg-accent" : "bg-line")} />)}
        </div>
      )}
      <h1 className="pw-display mt-5 text-[28px]">{title}</h1>
    </div>
  );
}

/** Stays at the bottom of the screen, under the thumb. */
export function Footer({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("fixed inset-x-0 bottom-0 z-10 border-t-2 border-line bg-bg", className)}>
      <div className="mx-auto w-full max-w-[560px] px-5 pt-4 pb-[max(env(safe-area-inset-bottom),1.25rem)]">{children}</div>
    </div>
  );
}
