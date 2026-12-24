"use client";

import { XIcon } from "@phosphor-icons/react";
import { useCallback, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const VARIANT = {
  primary: "bg-accent text-accent-ink hover:brightness-110",
  secondary: "bg-surface-2 text-ink hover:bg-surface-3",
  ghost: "bg-transparent text-ink-2 hover:bg-surface-2 hover:text-ink",
  danger: "bg-danger text-accent-ink hover:brightness-110",
};
const SIZE = { sm: "h-10 px-4 text-[14px]", md: "h-11 px-5 text-[15px]", lg: "h-13 px-6 text-[16px]", xl: "min-h-14 px-6 py-2.5 text-[16px]" };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANT;
  size?: keyof typeof SIZE;
  block?: boolean;
  loading?: boolean;
}

export function Button({ variant = "primary", size = "md", block, loading, disabled, className, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "relative inline-flex items-center justify-center rounded-full font-semibold whitespace-nowrap transition-[background-color,filter,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45",
        VARIANT[variant],
        SIZE[size],
        block && "w-full",
        className,
      )}
      {...rest}
    >
      <span className={cn("inline-flex items-center gap-2", loading && "invisible")}>{children}</span>
      {loading && <span className="absolute size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
    </button>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("relative h-8 w-[52px] shrink-0 rounded-full transition-colors duration-200", checked ? "bg-accent" : "bg-line-strong")}
    >
      <span className={cn("absolute top-1 left-1 size-6 rounded-full bg-white shadow-sm transition-transform duration-200", checked && "translate-x-5")} />
    </button>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cn("animate-pulse rounded-3xl bg-surface-2", className)} aria-hidden />;

/** A sheet from the bottom on a phone, a dialog in the middle on a computer. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const show = useCallback((el: HTMLDialogElement | null) => {
    if (el && !el.open) el.showModal();
  }, []);
  if (!open) return null;
  return (
    <dialog
      ref={show}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="sheet fixed inset-x-0 bottom-0 m-0 mx-auto w-full max-w-md rounded-t-[28px] bg-surface p-0 text-ink shadow-lift sm:inset-0 sm:m-auto sm:h-fit sm:rounded-[28px]"
    >
      <div className="p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[20px] font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-10 place-items-center rounded-full bg-surface-2 text-ink-2 hover:text-ink">
            <XIcon size={18} weight="bold" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
