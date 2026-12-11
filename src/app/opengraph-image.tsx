import { renderGallaOgCard } from "@/lib/seo/og-card";

export const alt = "Galla — Salon & Parlour Management Software by FourierTech";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return renderGallaOgCard();
}
