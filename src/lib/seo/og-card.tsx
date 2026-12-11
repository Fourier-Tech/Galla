import { ImageResponse } from "next/og";

export const OG_IMAGE_SIZE = {
  width: 1200,
  height: 630,
};

export function renderGallaOgCard({
  eyebrow = "Salon & Parlour Operating System",
  headlineTop = "Calm, complete control for",
  headlineAccent = "your salon counter.",
  subtitle = "Counter billing, advance bookings, customer khata dues, split retail & backbar inventory, digital receipts, and owner analytics.",
}: {
  eyebrow?: string;
  headlineTop?: string;
  headlineAccent?: string;
  subtitle?: string;
} = {}) {
  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#FAF8F9",
          padding: "56px 64px",
          color: "#1E1217",
          fontFamily: "sans-serif",
          borderTop: "10px solid #8B4A5E",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "baseline", gap: "14px" }}>
            <span
              style={{
                fontSize: "40px",
                fontWeight: 800,
                letterSpacing: "-0.03em",
                color: "#1E1217",
              }}
            >
              Galla
            </span>
            <span
              style={{
                fontSize: "20px",
                fontWeight: 500,
                color: "#6B5B62",
              }}
            >
              by FourierTech
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "10px 20px",
              borderRadius: "999px",
              backgroundColor: "#F3E8EC",
              color: "#8B4A5E",
              fontSize: "18px",
              fontWeight: 700,
            }}
          >
            {eyebrow}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            maxWidth: "960px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: "62px",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              color: "#1E1217",
            }}
          >
            <span>{headlineTop}</span>
            <span style={{ color: "#8B4A5E", fontStyle: "italic" }}>
              {headlineAccent}
            </span>
          </div>
          <div
            style={{
              fontSize: "24px",
              lineHeight: 1.4,
              color: "#5C4D54",
            }}
          >
            {subtitle}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid #E8DFE3",
            paddingTop: "24px",
            fontSize: "20px",
            color: "#6B5B62",
          }}
        >
          <span>Free Trial Before Onboarding · Phone · Tablet · Desktop</span>
          <span style={{ fontWeight: 700, color: "#8B4A5E" }}>
            galla.fouriertech.in
          </span>
        </div>
      </div>
    ),
    { ...OG_IMAGE_SIZE },
  );
}
