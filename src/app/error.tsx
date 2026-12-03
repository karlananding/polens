"use client"; // Error boundaries must be Client Components

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useEffect } from "react";

/** Catches render errors in the page so a crash never shows a blank screen. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <AlertTriangle className="size-8 text-amber-500" aria-hidden />
      <h1 className="mt-3 text-base font-semibold text-slate-900">Something went wrong</h1>
      <p className="mt-1 text-sm text-slate-500">
        Nothing was saved or sent anywhere: your files never left this tab. Try again, or reload a demo scenario.
      </p>
      <button type="button" className="btn-primary mt-5" onClick={() => retry()}>
        <RotateCcw className="size-4" aria-hidden />
        Try again
      </button>
    </main>
  );
}
