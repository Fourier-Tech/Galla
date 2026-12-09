import { cache } from "react";
import { connectToDatabase } from "@/lib/db/mongodb";
import Order from "@/lib/db/models/order.model";
import Tenant from "@/lib/db/models/tenant.model";
import { verifyOrderBillToken } from "@/lib/security/bill-token";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";
import { hasTenantFeature } from "@/lib/features/feature-gate";
import { DIGITAL_BILLS_REVIEWS_FEATURE_KEY } from "@/lib/features/feature-registry";
import {
  buildOrderBillBreakdown,
  formatDisplayNumber,
  getOrderEffectiveStatus,
  getOrderSettledDuesAmount,
  resolveOrderLineItems,
  serializeClearedDues,
  type BillBreakdownResult,
} from "@/lib/utils";

export interface PublicBillPaymentItem {
  amount: number;
  mode: "cash" | "upi" | "card" | string;
  type: string;
  recordedAt: string;
  label: string;
}

export interface PublicBillLineItem {
  name: string;
  itemType: "product" | "service" | "package";
  unitPrice: number;
  quantity: number;
  finalPrice: number;
  fulfilled: boolean;
  returnedQuantity: number;
  replacedQuantity: number;
  packageComponents: string[];
}

export interface PublicBillReturnItem {
  productName: string;
  quantity: number;
  refundAmount: number;
  customerResolution: "refund" | "replacement";
  replacementProductName?: string;
  expectedPickupDate?: string;
  priceDifference?: number;
  returnedAt: string;
}

export interface PublicBillData {
  salon: {
    name: string;
    phone: string;
    address: string;
    gstin: string;
    profileImageUrl: string;
    googleReviewUrl: string;
  };
  order: {
    displayOrderNumber: string;
    rawOrderNumber: string;
    orderType: "product_sale" | "service_booking" | "package_sale" | "mixed";
    orderTypeLabel: string;
    effectiveStatus: string;
    placedAt: string;
    completedAt: string | null;
    refundedAt: string | null;
    scheduledFor: string | null;
    scheduledTime: string | null;
    customer: {
      name: string;
      phone: string;
      address: string;
    };
    lineItems: PublicBillLineItem[];
    payments: PublicBillPaymentItem[];
    returns: PublicBillReturnItem[];
    clearedDues: { orderNumber: string; amount: number }[];
    refundDetails: {
      refundAmount: number;
      refundMode: string;
      refundedAt: string;
    } | null;
    conversionDetails: {
      transferredAmount: number;
      convertedAt: string;
    } | null;
    totals: {
      netBillAmount: number;
      netAmountPaid: number;
      dueAmount: number;
      totalRefunded: number;
    };
    breakdown: BillBreakdownResult;
  };
  termsUrl: string;
}

function mapOrderTypeLabel(orderType?: string): string {
  switch (orderType) {
    case "product_sale":
      return "Retail Product Order";
    case "package_sale":
      return "Package Booking";
    case "mixed":
      return "Services & Products";
    default:
      return "Service Order";
  }
}

function buildPublicPaymentLabel(
  payment: { amount: number; mode?: string; type?: string },
  index: number,
  totalCount: number,
  effectiveStatus: string,
): string {
  const modeLabel = (payment.mode || "cash").toUpperCase();
  if (payment.type === "refund" || payment.amount < 0) {
    return `Refund Issued (${modeLabel})`;
  }
  if (payment.type === "advance") {
    return `Advance Deposit (${modeLabel})`;
  }
  if (payment.type === "settlement") {
    return `Final Settlement (${modeLabel})`;
  }
  if (payment.type === "full_payment") {
    return `Full Payment (${modeLabel})`;
  }
  if (totalCount > 1 && index === 0 && effectiveStatus !== "created") {
    return `Advance Deposit (${modeLabel})`;
  }
  if (totalCount > 1 && index === totalCount - 1 && effectiveStatus === "completed") {
    return `Final Settlement (${modeLabel})`;
  }
  if (effectiveStatus === "advance_paid") {
    return `Advance Deposit (${modeLabel})`;
  }
  return `Payment Received (${modeLabel})`;
}

/**
 * Loads sanitized, read-only public bill data for a verified signed order token.
 * Enforces strict tenant isolation from the cryptographically verified payload.
 */
export const getPublicBillData = cache(async function getPublicBillData(
  token: string,
): Promise<PublicBillData | null> {
  const verified = verifyOrderBillToken(token);
  if (!verified) return null;

  await connectToDatabase();

  const [order, tenant, hasBillReviewsFeature] = await Promise.all([
    Order.findOne({
      tenantId: verified.tenantId,
      orderNumber: verified.orderNumber,
      isDeleted: { $ne: true },
    })
      .select(
        "orderNumber customerSnapshot orderType status lineItems subtotal discountType discountValue discountAmount totalAmount amountPaid amountPending paymentMode payments returns refundDetails clearedDues conversionDetails orderDate scheduledFor scheduledTime completedAt createdAt",
      )
      .lean(),
    Tenant.findById(verified.tenantId)
      .select("name phone address gstin profileImageUrl googleReviewUrl")
      .lean(),
    hasTenantFeature(verified.tenantId, DIGITAL_BILLS_REVIEWS_FEATURE_KEY),
  ]);

  if (!order || !tenant || !hasBillReviewsFeature) return null;

  const returnEvents = Array.isArray(order.returns) ? order.returns : [];
  const totalReturnRefundAmount = returnEvents
    .filter((r) => r.customerResolution === "refund")
    .reduce((sum, r) => sum + (r.refundAmount || 0), 0);

  const totalCashRefund = returnEvents.reduce((sum, r) => {
    const explicit = r.cashRefund;
    if (typeof explicit === "number") return sum + explicit;
    return (
      sum +
      (r.refundMode !== "reduce_due" && r.customerResolution === "refund"
        ? r.refundAmount || 0
        : 0)
    );
  }, 0);

  const resolvedItems = resolveOrderLineItems(order.lineItems, returnEvents);
  const originalSubtotal =
    resolvedItems.length > 0
      ? resolvedItems.reduce(
          (sum, item) => sum + (item.unitPrice || 0) * (item.quantity || 1),
          0,
        )
      : typeof order.subtotal === "number"
        ? order.subtotal
        : order.totalAmount || 0;

  const originalDiscountAmount = order.discountAmount || 0;

  const replacementUpgradeTotal = returnEvents
    .filter(
      (r) =>
        r.customerResolution === "replacement" && (r.priceDifference || 0) > 0,
    )
    .reduce((sum, r) => sum + (r.priceDifference || 0), 0);

  const replacementDowngradeTotal = returnEvents
    .filter(
      (r) =>
        r.customerResolution === "replacement" && (r.priceDifference || 0) < 0,
    )
    .reduce((sum, r) => sum + Math.abs(r.priceDifference || 0), 0);

  const originalBillAmount = Math.max(
    0,
    (order.totalAmount || 0) + replacementDowngradeTotal,
  );

  const rawPayments = Array.isArray(order.payments) ? order.payments : [];
  const positivePayments = rawPayments
    .filter((p) => p.amount > 0 && p.type !== "refund")
    .reduce((sum, p) => sum + p.amount, 0);
  const negativePayments = rawPayments
    .filter((p) => p.amount < 0 || p.type === "refund")
    .reduce((sum, p) => sum + Math.abs(p.amount), 0);

  const originalAmountPaid =
    positivePayments > 0
      ? positivePayments
      : (order.amountPaid || 0) + totalCashRefund;

  const netBillAmount = Math.max(
    0,
    originalBillAmount - totalReturnRefundAmount - replacementDowngradeTotal,
  );
  const netAmountPaid =
    positivePayments > 0
      ? Math.max(
          0,
          positivePayments -
            Math.max(
              negativePayments,
              totalCashRefund + replacementDowngradeTotal,
            ),
        )
      : Math.max(0, originalAmountPaid - totalCashRefund);

  const normalizedStatus =
    (order.status as string) === "paid_full" ? "completed" : order.status;
  const effectiveStatus = getOrderEffectiveStatus({
    status: normalizedStatus,
    amount: order.totalAmount || 0,
    paid: order.amountPaid || 0,
    returns: returnEvents,
  });

  const isCompleted =
    effectiveStatus === "completed" ||
    effectiveStatus === "replacement_completed";
  const isRefunded = effectiveStatus === "cancelled_refunded";
  const isConverted = effectiveStatus === "cancelled_converted";

  const balanceDue = Math.max(0, netBillAmount - netAmountPaid);
  const dueAmount = isCompleted || isRefunded || isConverted ? 0 : balanceDue;
  const isDue = dueAmount > 0;

  // Build public payment ledger without exposing staff names or raw internal notes
  const paymentEntries = rawPayments
    .filter((p) => (Number(p.amount) || 0) !== 0)
    .map((p) => ({
      amount: p.amount,
      mode: p.mode || "cash",
      type: p.type || (p.amount < 0 ? "refund" : "payment"),
      recordedAt: p.recordedAt
        ? new Date(p.recordedAt).toISOString()
        : new Date(order.createdAt).toISOString(),
      rawNote: p.notes || "",
    }));

  if (!isRefunded && returnEvents.length > 0) {
    for (const ret of returnEvents) {
      if (
        ret.customerResolution === "refund" &&
        (ret.cashRefund || ret.refundAmount) > 0
      ) {
        const cashAmt =
          typeof ret.cashRefund === "number"
            ? ret.cashRefund
            : ret.refundMode !== "reduce_due"
              ? ret.refundAmount
              : 0;
        if (cashAmt <= 0) continue;
        const alreadyIn = paymentEntries.some(
          (p) =>
            (p.type === "refund" || p.amount < 0) &&
            Math.abs(Math.abs(p.amount) - cashAmt) < 0.01 &&
            (p.rawNote.includes(ret.productName) ||
              (ret.returnedAt &&
                Math.abs(
                  new Date(p.recordedAt).getTime() -
                    new Date(ret.returnedAt).getTime(),
                ) < 60000)),
        );
        if (!alreadyIn) {
          paymentEntries.push({
            amount: -cashAmt,
            mode:
              ret.refundMode === "reduce_due"
                ? "cash"
                : ret.refundMode || "cash",
            type: "refund",
            recordedAt: ret.returnedAt
              ? new Date(ret.returnedAt).toISOString()
              : new Date(order.createdAt).toISOString(),
            rawNote: "",
          });
        }
      }
    }
  }

  const publicPayments: PublicBillPaymentItem[] = paymentEntries.map(
    (p, idx) => ({
      amount: p.amount,
      mode: p.mode,
      type: p.type,
      recordedAt: p.recordedAt,
      label: buildPublicPaymentLabel(
        p,
        idx,
        paymentEntries.length,
        effectiveStatus,
      ),
    }),
  );

  const clearedDuesList = (serializeClearedDues(order.clearedDues) || []).map(
    (cd) => ({
      orderNumber: cd.id,
      amount: cd.amount,
    }),
  );
  const settledDuesTotal = getOrderSettledDuesAmount({
    clearedDues: clearedDuesList,
  });

  const totalCollected = originalAmountPaid;
  const totalRefunded = isRefunded
    ? (order.refundDetails?.refundAmount ??
      (negativePayments > 0 ? negativePayments : order.amountPaid || 0))
    : totalReturnRefundAmount;
  const retainedByShop = Math.max(
    0,
    totalCollected - totalRefunded - settledDuesTotal,
  );

  const expectedNet = Math.max(0, originalSubtotal - originalDiscountAmount);
  const otherExtraOnBill = Math.max(
    0,
    originalBillAmount - expectedNet - replacementUpgradeTotal,
  );
  const previousDuesOnBill =
    settledDuesTotal > 0 ? Math.min(otherExtraOnBill, settledDuesTotal) : 0;
  const extraPaidOnBill = Math.max(0, otherExtraOnBill - previousDuesOnBill);

  const matchesPercentageDiscount =
    order.discountType === "percentage" &&
    typeof order.discountValue === "number" &&
    originalSubtotal > 0 &&
    Math.abs(
      Math.round(
        (originalSubtotal * Math.min(100, order.discountValue)) / 100,
      ) - originalDiscountAmount,
    ) <= 1;

  const breakdown = buildOrderBillBreakdown({
    subtotal: originalSubtotal,
    discountAmount: originalDiscountAmount,
    discountLabel: matchesPercentageDiscount
      ? `Discount (${order.discountValue}%)`
      : "Discount",
    previousDuesAdded: previousDuesOnBill,
    extraPaid: extraPaidOnBill,
    originalBillAmount,
    replacementUpgrade: replacementUpgradeTotal,
    replacementDowngrade: replacementDowngradeTotal,
    returnDeduction: returnEvents.length > 0 ? totalReturnRefundAmount : 0,
    totalCollected,
    netAmountPaid,
    totalRefunded,
    settledDuesTotal,
    retainedByShop,
    netBillAmount,
    dueAmount,
    isDue,
    isRefunded,
    isConverted,
  });

  const activeReplacementPickup = returnEvents
    .filter(
      (r) =>
        r.customerResolution === "replacement" &&
        Boolean(r.expectedPickupDate),
    )
    .map((r) => r.expectedPickupDate)
    .pop();

  const resolvedScheduledFor = order.scheduledFor
    ? new Date(order.scheduledFor).toISOString()
    : activeReplacementPickup
      ? new Date(activeReplacementPickup).toISOString()
      : null;

  return {
    salon: {
      name: tenant.name || "Salon",
      phone: tenant.phone || "",
      address: tenant.address || "",
      gstin: tenant.gstin || "",
      profileImageUrl: tenant.profileImageUrl || "",
      googleReviewUrl: tenant.googleReviewUrl || "",
    },
    order: {
      displayOrderNumber: formatDisplayNumber(order.orderNumber),
      rawOrderNumber: order.orderNumber,
      orderType: order.orderType || "service_booking",
      orderTypeLabel: mapOrderTypeLabel(order.orderType),
      effectiveStatus,
      placedAt: order.orderDate
        ? new Date(order.orderDate).toISOString()
        : new Date(order.createdAt).toISOString(),
      completedAt: order.completedAt
        ? new Date(order.completedAt).toISOString()
        : null,
      refundedAt: order.refundDetails?.refundedAt
        ? new Date(order.refundDetails.refundedAt).toISOString()
        : null,
      scheduledFor: resolvedScheduledFor,
      scheduledTime: order.scheduledTime || null,
      customer: {
        name: order.customerSnapshot?.name || "Walk-in Customer",
        phone: order.customerSnapshot?.phone || "",
        address: order.customerSnapshot?.address || "",
      },
      lineItems: resolvedItems.map((li) => ({
        name: li.name,
        itemType: li.itemType,
        unitPrice: li.unitPrice,
        quantity: li.quantity,
        finalPrice: li.finalPrice,
        fulfilled: Boolean(li.fulfilled),
        returnedQuantity: li.returnedQuantity || 0,
        replacedQuantity: li.replacedQuantity || 0,
        packageComponents: Array.isArray(li.packageDetails?.components)
          ? li.packageDetails.components
              .map((c: { name?: string }) => c.name?.trim())
              .filter((n: string | undefined): n is string => Boolean(n))
          : [],
      })),
      payments: publicPayments,
      returns: returnEvents.map((r) => ({
        productName: r.productName,
        quantity: r.quantity,
        refundAmount: r.refundAmount,
        customerResolution: r.customerResolution || "refund",
        replacementProductName: r.replacementProductName || undefined,
        expectedPickupDate: r.expectedPickupDate
          ? new Date(r.expectedPickupDate).toISOString()
          : undefined,
        priceDifference: r.priceDifference,
        returnedAt: r.returnedAt
          ? new Date(r.returnedAt).toISOString()
          : new Date(order.createdAt).toISOString(),
      })),
      clearedDues: clearedDuesList.map((cd) => ({
        orderNumber: formatDisplayNumber(cd.orderNumber),
        amount: cd.amount,
      })),
      refundDetails: order.refundDetails
        ? {
            refundAmount: order.refundDetails.refundAmount,
            refundMode: order.refundDetails.refundMode || "cash",
            refundedAt: order.refundDetails.refundedAt
              ? new Date(order.refundDetails.refundedAt).toISOString()
              : new Date(order.createdAt).toISOString(),
          }
        : null,
      conversionDetails: order.conversionDetails
        ? {
            transferredAmount: order.conversionDetails.transferredAmount || 0,
            convertedAt: order.conversionDetails.convertedAt
              ? new Date(order.conversionDetails.convertedAt).toISOString()
              : new Date(order.createdAt).toISOString(),
          }
        : null,
      totals: {
        netBillAmount,
        netAmountPaid,
        dueAmount,
        totalRefunded,
      },
      breakdown,
    },
    termsUrl: `${CANONICAL_LANDING_ORIGIN}/terms`,
  };
});
