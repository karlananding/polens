"use client";

import type { ReactNode } from "react";
import { Modal } from "./ui";

const link = "text-indigo-600 underline underline-offset-2 hover:text-indigo-800";
const strong = "font-semibold text-slate-800";

// Order matters: portfolio purpose, data handling and liability come first.
const TERMS: { title: string; body: ReactNode }[] = [
  {
    title: "Portfolio Demonstration Only",
    body: (
      <>
        PO Lens is an independent portfolio project built by Gunu Kim (
        <a href="https://gunukim.com" target="_blank" rel="noreferrer" className={link}>
          gunukim.com
        </a>
        ) to showcase operational workflow and software design. It is non-commercial, is not offered as a product or service, and is{" "}
        <strong className={strong}>not a substitute for certified accounting, ERP, accounts-payable or audit systems</strong>. All demo companies,
        documents and amounts are fictional.
      </>
    ),
  },
  {
    title: "Acceptable Use",
    body: (
      <>
        You may use PO Lens to evaluate the demo, preferably with the built-in scenarios and sample files. Do not upload documents you are not
        authorized to share, attempt to overload, probe or bypass the service&apos;s rate limits and access controls, or use it for automated
        extraction, resale or any unlawful purpose.
      </>
    ),
  },
  {
    title: "Data Processing & Privacy",
    body: (
      <>
        <strong className={strong}>No financial files are stored on any server, and none are used to train AI models.</strong> CSV and Excel
        files are processed 100% client-side in your browser: they never leave your device, are never sent to any external AI service, and are
        never used for model training. PDF and text extraction is optional: the file passes through the PO Lens server only to be sent to
        Google&apos;s Gemini API, which this deployment uses under a paid-tier configuration where Google does not use prompts or documents to
        train its models, and it is discarded once the response returns (not saved or logged). If no Gemini API key is configured on the
        deployment, PDF extraction is disabled and nothing is sent anywhere. Your IP address is held briefly in memory for rate limiting. The site
        uses Vercel Web Analytics for anonymous, cookie-free page-view counts. Reconciliation results live only in your browser tab and disappear
        when you close or reload it.
      </>
    ),
  },
  {
    title: "Third-Party Processing by Google",
    body: (
      <>
        PDF and text uploads are processed by Google under the{" "}
        <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noreferrer" className={link}>
          Gemini API Additional Terms of Service
        </a>
        , which govern how Google handles that content (under paid-tier terms, Google does not use it to improve its products). Use the
        built-in sample files or CSV/Excel uploads if you prefer not to send documents to a third party.
      </>
    ),
  },
  {
    title: "No Warranty & Limitation of Liability",
    body: (
      <>
        PO Lens and every reconciliation result, variance, status, export and dispute-email draft it produces are provided{" "}
        <strong className={strong}>&ldquo;AS IS&rdquo;</strong> and <strong className={strong}>&ldquo;AS AVAILABLE&rdquo;</strong>, without
        warranties of any kind, express or implied, including accuracy, completeness, merchantability or fitness for a particular purpose. Nothing
        here is accounting, tax, audit or legal advice. To the fullest extent permitted by law,{" "}
        <strong className={strong}>Gunu Kim assumes no responsibility or liability</strong> for payment decisions, approvals or holds, financial
        losses, errors or omissions, or any direct, indirect, incidental or consequential damages arising from use of this tool. A qualified
        professional must review every result before any payment is released or withheld.
      </>
    ),
  },
  {
    title: "Intellectual Property",
    body: (
      <>
        © 2026 Gunu Kim. All rights reserved. The PO Lens name, interface design, reconciliation workflow, matching and rules logic, and source code
        are protected by copyright. Unauthorized reproduction, scraping, commercial redistribution or cloning of the interface or workflow is
        prohibited.
      </>
    ),
  },
];

export function TermsOfService({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Terms of Service">
      <p className="text-xs text-slate-500">Last updated December 3, 2026</p>
      <ol className="mt-4 space-y-5">
        {TERMS.map((t, i) => (
          <li key={t.title}>
            <h3 className="text-sm font-semibold text-slate-900">
              {i + 1}. {t.title}
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">{t.body}</p>
          </li>
        ))}
      </ol>
      <p className="mt-6 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-500">
        © 2026 Gunu Kim (
        <a href="https://gunukim.com" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-900">
          gunukim.com
        </a>
        ). All rights reserved.
      </p>
    </Modal>
  );
}
