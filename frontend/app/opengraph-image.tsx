import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "Braille Recognition — AI-Powered Braille Photo to Text & Audio Translator";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          background: "linear-gradient(135deg, #030712 0%, #0f172a 55%, #091e2c 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
        }}
      >
        {/* Top Badge */}
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: "52px",
              height: "52px",
              borderRadius: "14px",
              background: "rgba(59, 130, 246, 0.18)",
              border: "1px solid rgba(59, 130, 246, 0.4)",
              fontSize: "28px",
            }}
          >
            ⠿
          </div>
          <span
            style={{
              fontSize: "20px",
              color: "#93c5fd",
              background: "rgba(59, 130, 246, 0.12)",
              border: "1px solid rgba(59, 130, 246, 0.3)",
              padding: "8px 18px",
              borderRadius: "999px",
            }}
          >
            braille-recognition.com
          </span>
        </div>

        {/* Main Title & Subtitle */}
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div
            style={{
              fontSize: "68px",
              fontWeight: 800,
              lineHeight: 1.1,
              background: "linear-gradient(90deg, #60a5fa, #34d399)",
              backgroundClip: "text",
              color: "transparent",
            }}
          >
            Braille Recognition
          </div>
          <div
            style={{
              fontSize: "30px",
              color: "#cbd5e1",
              lineHeight: 1.35,
              maxWidth: "960px",
            }}
          >
            AI-powered Braille photo-to-text recognition &amp; instant audio translation
          </div>
        </div>

        {/* Supported Languages Pills */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          {["Arabic", "French", "English G1 & G2", "Russian", "Chinese", "Text-to-Speech"].map(
            (item) => (
              <div
                key={item}
                style={{
                  fontSize: "20px",
                  color: "#e2e8f0",
                  background: "rgba(30, 41, 59, 0.85)",
                  border: "1px solid rgba(71, 85, 105, 0.7)",
                  padding: "10px 20px",
                  borderRadius: "999px",
                }}
              >
                {item}
              </div>
            )
          )}
        </div>
      </div>
    ),
    { ...size }
  );
}
