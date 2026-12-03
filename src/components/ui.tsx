"use client";

import { Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

export function formatUsd(cents: number, opts: { signed?: boolean } = {}) {
  const abs = (Math.abs(cents) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
  if (cents < 0) return `-${abs}`;
  return opts.signed && cents > 0 ? `+${abs}` : abs;
}

export function formatUnit(dollars: number) {
  const hasSubCents = Math.round(dollars * 100) !== Math.round(dollars * 10000) / 100;
  return dollars.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: hasSubCents ? 4 : 2 });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback for browsers / iframes without async clipboard permission.
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

export function CopyButton({ getText, label, className, primary }: { getText: () => string; label: string; className?: string; primary?: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return (
    <button
      type="button"
      className={cx(primary ? "btn-primary" : "btn-secondary", className)}
      onClick={async () => {
        const ok = await copyText(getText());
        setState(ok ? "copied" : "failed");
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setState("idle"), 1800);
      }}
    >
      {state === "copied" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}</span>
    </button>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-auto w-[min(44rem,calc(100vw-2rem))] rounded-2xl bg-white p-0 text-slate-900 shadow-2xl ring-1 ring-slate-200 backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm"
      aria-labelledby="modal-title"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <h2 id="modal-title" className="text-base font-semibold tracking-tight">
          {title}
        </h2>
        <button type="button" onClick={onClose} className="btn-ghost -mr-2 p-1.5" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      <div className="max-h-[75vh] overflow-y-auto px-6 py-5">{children}</div>
    </dialog>
  );
}

export function SectionTitle({
  icon,
  title,
  hint,
  id,
  badge,
  children,
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
  id?: string;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3 sm:items-center">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100 [&>svg]:size-5">{icon}</span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 id={id} className="scroll-mt-40 text-xl font-bold tracking-tight text-slate-900 md:text-2xl">
              {title}
            </h2>
            {badge}
          </div>
          {hint && <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">{hint}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

/** PO Lens mark: two overlapping sheets (PO + invoice) with a verification check. Same artwork as app/icon.svg. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden focusable="false">
      <rect width="32" height="32" rx="7.5" fill="#0f2f45" />
      <rect x="6" y="5.5" width="13" height="16.5" rx="2" fill="#2dd4bf" fillOpacity=".38" />
      <path d="M9 9.5h7M9 12.5h7M9 15.5h4.5" stroke="#99f6e4" strokeOpacity=".75" strokeWidth="1.4" strokeLinecap="round" />
      <rect x="11" y="10" width="13.5" height="17" rx="2" fill="#fff" />
      <path d="M13.8 14.5h7.9M13.8 17.5h7.9M13.8 20.5h4.4" stroke="#0f2f45" strokeOpacity=".38" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="23.5" cy="23.5" r="6" fill="#10b981" stroke="#0f2f45" strokeWidth="1.8" />
      <path d="m20.9 23.6 1.8 1.8 3.4-3.6" fill="none" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
