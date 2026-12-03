import { ImageResponse } from "next/og";

export const alt = "PO Lens: B2B Purchase Order & Invoice Guard";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Social preview card, generated at build time. Mirrors the app icon's palette. */
export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 80,
          background: "#0f2f45",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <div style={{ position: "relative", display: "flex", width: 120, height: 120 }}>
            <div style={{ position: "absolute", left: 4, top: 0, width: 62, height: 80, borderRadius: 10, background: "rgba(45, 212, 191, 0.45)" }} />
            <div style={{ position: "absolute", left: 28, top: 22, width: 64, height: 82, borderRadius: 10, background: "#ffffff" }} />
            <div
              style={{
                position: "absolute",
                left: 66,
                top: 66,
                width: 52,
                height: 52,
                borderRadius: 26,
                background: "#10b981",
                border: "6px solid #0f2f45",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg width="26" height="26" viewBox="0 0 24 24">
                <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#ffffff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
          <div style={{ fontSize: 84, fontWeight: 700, letterSpacing: -2 }}>PO Lens</div>
        </div>
        <div style={{ marginTop: 36, fontSize: 40, color: "#99f6e4", lineHeight: 1.25 }}>
          Three-way match a PO, receiving and a vendor invoice in seconds
        </div>
        <div style={{ marginTop: 44, fontSize: 26, color: "#cbd5e1" }}>Deterministic, cent-exact reconciliation · polens.gunukim.com</div>
      </div>
    ),
    size,
  );
}
