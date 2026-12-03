"use client";

import { Database, Inbox, ShieldCheck, Workflow } from "lucide-react";
import type { ReactNode } from "react";
import { Modal } from "./ui";

const code = "rounded bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-slate-800";
const pill = (tone: "ok" | "hold", text: string) => (
  <span
    className={
      tone === "ok"
        ? "rounded-full bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200"
        : "rounded-full bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200"
    }
  >
    {text}
  </span>
);

const STEPS: { icon: typeof Inbox; title: string; body: ReactNode }[] = [
  {
    icon: Inbox,
    title: "1. Automated Document Ingestion (Email / SFTP / EDI)",
    body: (
      <>
        Inbound vendor invoices arriving at <code className={code}>ap@company.com</code> or through vendor portals are captured automatically by email
        webhooks (Power Automate, Make, or serverless webhook triggers), SFTP drops or EDI feeds. No one downloads or re-uploads a file.
      </>
    ),
  },
  {
    icon: Database,
    title: "2. Live ERP Sync & Schema Normalization",
    body: (
      <>
        The matching purchase order and receiving log are fetched in real time through ERP REST APIs (NetSuite, SAP, QuickBooks, Dynamics). Unstructured
        PDFs are read by structured AI extraction, and every source is normalized into one unified schema.
      </>
    ),
  },
  {
    icon: Workflow,
    title: "3. Deterministic Rule Engine & Exception Routing",
    body: (
      <ul className="mt-1 space-y-1.5">
        <li>
          <span className="font-semibold text-slate-800">Clean matches</span> {pill("ok", "AUTO-APPROVED")}: invoices that match PO quantities, unit
          prices and totals are posted to the ERP payment queue with zero human touch.
        </li>
        <li>
          <span className="font-semibold text-slate-800">Discrepancies</span> {pill("hold", "HOLD FOR REVIEW")}: flagged variances (
          <code className={code}>QTY</code>, <code className={code}>PRICE</code>, <code className={code}>AMT</code>,{" "}
          <code className={code}>UNORDERED</code>) place an automatic payment hold, alert the buyer or accountant in Slack or Microsoft Teams, and stage a
          pre-filled vendor dispute email.
        </li>
      </ul>
    ),
  },
  {
    icon: ShieldCheck,
    title: "4. Human-in-the-Loop Governance & Audit Trail",
    body: (
      <>
        Finance and operations staff review only the flagged exceptions, keeping full financial control, audit-ready logs and oversight of every vendor
        communication.
      </>
    ),
  },
];

export function AutomationRoadmap({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Automation Roadmap">
      <p className="text-sm italic text-slate-600">How PO Lens scales from an interactive reconciliation sandbox into a zero-touch AP/Purchasing workflow:</p>
      <ol className="mt-5 space-y-4">
        {STEPS.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
              <Icon className="size-4" aria-hidden />
            </span>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
              <div className="mt-0.5 text-sm leading-relaxed text-slate-600">{body}</div>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-6 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200">
        This live web app demonstrates Step 3 &amp; Step 4 locally in your browser with sample or uploaded files—requiring zero ERP credentials or API keys
        to test.
      </p>
    </Modal>
  );
}
