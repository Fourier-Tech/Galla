import type { Metadata } from "next";
import { Receipt } from "lucide-react";
import { getPublicBillData } from "@/lib/bills/get-public-bill";
import { PublicBillView } from "@/components/bills/public-bill-view";
import "./public-bill.css";

export const dynamic = "force-dynamic";

function sanitizePdfTitlePart(value: string): string {
  return value.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const billData = await getPublicBillData(token);

  if (!billData) {
    return {
      title: "Digital Receipt — Galla",
      description: "Verified digital salon receipt powered by Galla.",
      robots: { index: false, follow: false },
    };
  }

  const safeSalon = sanitizePdfTitlePart(billData.salon.name || "Salon");
  const safeOrder = sanitizePdfTitlePart(billData.order.displayOrderNumber);

  return {
    title: `${safeSalon} - Order ${safeOrder} Digital Receipt`,
    description: `Digital receipt for Order ${safeOrder} from ${billData.salon.name}.`,
    robots: {
      index: false,
      follow: false,
    },
  };
}

export default async function PublicBillPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const billData = await getPublicBillData(token);

  if (!billData) {
    return (
      <div className="min-h-dvh bg-galla-paper flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-[10px] border border-galla-line bg-white p-7 text-center shadow-sm space-y-3">
          <div className="mx-auto h-11 w-11 rounded-full bg-galla-teal-soft text-galla-teal flex items-center justify-center">
            <Receipt className="h-5 w-5" />
          </div>
          <h1 className="text-[18px] font-bold text-galla-ink">
            Receipt Unavailable
          </h1>
          <p className="text-[13px] text-galla-ink-soft leading-relaxed">
            This digital bill link is invalid, expired, or the order was removed.
            Please ask the salon counter for an updated receipt link.
          </p>
        </div>
      </div>
    );
  }

  return <PublicBillView data={billData} />;
}
