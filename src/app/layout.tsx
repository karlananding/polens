import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://polens.gunukim.com"),
  title: "PO Lens: B2B Purchase Order & Invoice Guard",
  description:
    "AI-assisted PO and vendor invoice reconciliation. Gemini reads the documents; a deterministic TypeScript engine does every dollar of math, flags price variances, over-billing, unordered fees and tax mismatches, and drafts the vendor dispute email.",
  openGraph: {
    title: "PO Lens: B2B Purchase Order & Invoice Guard",
    description: "Three-way match a PO, receiving and a vendor invoice in seconds, with deterministic variance math and human-in-the-loop approval.",
    url: "https://polens.gunukim.com",
    siteName: "PO Lens",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "PO Lens: B2B Purchase Order & Invoice Guard",
    description: "Three-way match a PO, receiving and a vendor invoice in seconds, with deterministic variance math and human-in-the-loop approval.",
  },
};

export const viewport: Viewport = {
  themeColor: "#0f2f45",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="bg-slate-50 font-sans text-slate-900 antialiased">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
