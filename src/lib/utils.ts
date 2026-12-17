import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatRupee(amount: number): string {
  const safe = typeof amount === "number" && !isNaN(amount) ? amount : 0;
  const floored = Math.floor(Math.abs(safe));
  if (safe < 0) {
    return "-₹" + floored.toLocaleString("en-IN");
  }
  return "₹" + floored.toLocaleString("en-IN");
}

export function getOrderEffectiveBilling(order: {
  amount?: number;
  paid?: number;
  returns?: { refundAmount?: number; cashRefund?: number; dueDeduction?: number; refundMode?: string; customerResolution?: string }[];
}) {
  const returnEvents = Array.isArray(order.returns) ? order.returns : [];
  const returnRefundTotal = returnEvents
    .filter((r) => r.customerResolution === "refund")
    .reduce((sum, r) => sum + (r.refundAmount || 0), 0);
  const cashRefundTotal = returnEvents.reduce((sum, r) => {
    if (typeof r.cashRefund === "number") return sum + r.cashRefund;
    return sum + (r.refundMode !== "reduce_due" && r.customerResolution === "refund" ? r.refundAmount || 0 : 0);
  }, 0);
  const effectiveOrderAmount = Math.max(0, (order.amount || 0) - returnRefundTotal);
  const effectivePaid = Math.max(0, (order.paid || 0) - cashRefundTotal);
  const effectiveDue = Math.max(0, effectiveOrderAmount - effectivePaid);

  return { effectiveOrderAmount, effectivePaid, effectiveDue };
}

export function getOrderPendingDue(order: {
  status?: string;
  amount?: number;
  paid?: number;
  returns?: { refundAmount?: number; cashRefund?: number; dueDeduction?: number; refundMode?: string; customerResolution?: string }[];
}): number {
  if (
    order.status === "completed" ||
    order.status === "replacement_completed" ||
    order.status === "cancelled_refunded" ||
    order.status === "cancelled_converted"
  ) {
    return 0;
  }
  return getOrderEffectiveBilling(order).effectiveDue;
}

export function calculatePendingAmount(
  orders: Parameters<typeof getOrderPendingDue>[0][]
): number {
  return orders.reduce((sum, o) => sum + getOrderPendingDue(o), 0);
}

export function getOrderEffectiveStatus(order: Parameters<typeof getOrderPendingDue>[0]): string {
  const returnEvents = Array.isArray(order.returns) ? order.returns : [];
  const returnRefundTotal = returnEvents
    .filter((r) => r.customerResolution === "refund")
    .reduce((sum, r) => sum + (r.refundAmount || 0), 0);
  const orderAmount = typeof order.amount === "number" ? order.amount : ((order as any).totalAmount ?? 0);

  // If order amount is 0 or all items returned as refund, mark as refunded
  if (
    returnRefundTotal > 0 &&
    orderAmount > 0 &&
    orderAmount - returnRefundTotal <= 0
  ) {
    return "cancelled_refunded";
  }

  if (order.status === "created" && getOrderPendingDue(order) <= 0) {
    return "completed";
  }
  return order.status || "created";
}

export function getPhoneDigits(phone?: string | null): string {
  if (!phone) return "";
  const cleaned = phone.trim();
  if (!cleaned) return "";

  let s = cleaned;
  if (s.startsWith("+91") || s.startsWith("+ 91")) {
    s = s.replace(/^\+\s*91[\s-]*/, "");
  }

  const digits = s.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2, 12);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1, 11);
  } else if (digits.length > 10) {
    return digits.slice(-10);
  }

  return digits.slice(0, 10);
}

/**
 * Normalizes and formats mobile numbers into standard format: +91 00000 00000
 * Handles raw 10 digits, +91 prefixes, leading zeros, dashes, and spaces.
 */
export function formatPhoneNumber(phone?: string | null): string {
  // ponytail: Standard Indian +91 10-digit mobile number format. Upgrade path: international dial code parser (e.g. libphonenumber-js) if supporting non-Indian phone numbers.
  const digits = getPhoneDigits(phone);
  if (!digits) return "";
  if (digits.length <= 5) return `+91 ${digits}`;
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/**
 * Formats a phone input string live as the user types or pastes into `+91 00000 00000`,
 * capping at 10 mobile digits and stripping leading +91 / 91 / 0 prefixes cleanly.
 */
export function formatPhoneInput(raw?: string | null): string {
  if (!raw || !raw.trim()) return "";
  let s = raw.trim();
  if (s.startsWith("+91") || s.startsWith("+ 91")) {
    s = s.replace(/^\+\s*91[\s-]*/, "");
  } else if (/^\+\s*9\s+/.test(s)) {
    s = s.replace(/^\+\s*9\s+/, "");
  }
  const rawDigits = s.replace(/\D/g, "");
  if (!rawDigits) return "";
  const digits =
    rawDigits.length === 12 && rawDigits.startsWith("91")
      ? rawDigits.slice(2, 12)
      : rawDigits.length === 11 && rawDigits.startsWith("0")
        ? rawDigits.slice(1, 11)
        : rawDigits.slice(0, 10);
  return formatPhoneNumber(digits);
}

/**
 * Formats a customer name in Title Case where the first letter of each word
 * is capitalized and all other letters are lowercase (e.g. "ANSh GaJera" -> "Ansh Gajera").
 */
export function formatCustomerName(name?: string | null): string {
  // ponytail: Simple whitespace title-casing. Upgrade path: add locale-aware capitalization rules or prefix handling (e.g. McDonald, von, van) if expanding internationally.
  if (!name) return "";
  const trimmed = name.trim();
  if (!trimmed) return "";

  return trimmed
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Returns the YYYY-MM-DD calendar key in IST (+05:30) for any Date/ISO string.
 */
export function getISTDateKey(date: Date | string | undefined | null): string | null {
  if (!date) return null;
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return null;
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Returns true if two dates fall on the same IST (+05:30) calendar day.
 */
export function isSameCalendarDayIST(
  a: Date | string | undefined | null,
  b: Date | string | undefined | null,
): boolean {
  const keyA = getISTDateKey(a);
  const keyB = getISTDateKey(b);
  return Boolean(keyA && keyB && keyA === keyB);
}

export function checkIsToday(date: Date | string | undefined): boolean {
  if (!date) return false;
  return isSameCalendarDayIST(date, new Date());
}

export function checkIsLast24Hours(date: Date | string | undefined): boolean {
  if (!date) return false;
  const d = new Date(date);
  if (isNaN(d.getTime())) return false;
  return Date.now() - d.getTime() <= 24 * 60 * 60 * 1000;
}

export function formatOrderTime(date: Date | string | undefined): string {
  if (!date) return "Today, Just now";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "Today, Just now";
  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  const timeStr = d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  if (isToday) return `Today, ${timeStr}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();

  if (isYesterday) return `Yesterday, ${timeStr}`;

  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${timeStr}`;
}

export function getLocalDateString(isoOrDate: string | Date = new Date()): string {
  if (!isoOrDate) return "";
  if (typeof isoOrDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    return isoOrDate;
  }
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (isNaN(d.getTime())) return "";
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getFirstDayOfCurrentMonth(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}-01`;
}

export function formatDisplayDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  if (!year || !month || !day) return dateStr;
  const d = new Date(year, month - 1, day);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export function formatBookingDate(date: Date | string | undefined): string {
  if (!date) return "";
  let d: Date;
  if (typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const [y, m, day] = date.split("-").map(Number);
    d = new Date(y, m - 1, day);
  } else {
    d = new Date(date);
  }
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export type BookingUrgencyTone = "today" | "tomorrow" | "in_2_days" | "future" | "overdue";

export interface BookingUrgency {
  daysAway: number;
  tone: BookingUrgencyTone;
  label: string;
}

export function getBookingUrgency(dateInput: Date | string | undefined): BookingUrgency | null {
  if (!dateInput) return null;
  let d: Date;
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [y, m, day] = dateInput.split("-").map(Number);
    d = new Date(y, m - 1, day);
  } else {
    d = new Date(dateInput);
  }
  if (isNaN(d.getTime())) return null;

  // ponytail: Midnight comparison uses local date. Upgrade path: pass tenant timezone offset if multi-country support is needed.
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((targetMidnight - todayMidnight) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return { daysAway: 0, tone: "today", label: "Today" };
  }
  if (diffDays === 1) {
    return { daysAway: 1, tone: "tomorrow", label: "Tomorrow" };
  }
  if (diffDays === 2) {
    return { daysAway: 2, tone: "in_2_days", label: "In 2 Days" };
  }
  if (diffDays < 0) {
    return { daysAway: diffDays, tone: "overdue", label: `${Math.abs(diffDays)}d ago` };
  }
  return { daysAway: diffDays, tone: "future", label: `In ${diffDays} days` };
}

export function formatAppointmentTime(timeStr?: string | null): string {
  if (!timeStr) return "";
  const trimmed = timeStr.trim();
  if (!trimmed) return "";

  if (/am|pm/i.test(trimmed)) return trimmed;

  const [hStr, mStr] = trimmed.split(":");
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(h) || isNaN(m)) return trimmed;

  const period = h >= 12 ? "PM" : "AM";
  const displayH = h % 12 || 12;
  const displayM = String(m).padStart(2, "0");
  return `${String(displayH).padStart(2, "0")}:${displayM} ${period}`;
}


/**
 * Normalizes Indian 10-digit / leading-0 11-digit / E.164 phone numbers and
 * builds an api.whatsapp.com URL (blank chat when `message` is omitted/empty).
 */
export function getWhatsAppUrl(
  phone?: string | null,
  message?: string | null,
): string | null {
  if (!phone) return null;
  const cleaned = phone.replace(/\D/g, "");
  if (cleaned.length < 7) return null;

  // ponytail: Assumes Indian 10-digit mobile numbers (+91). Upgrade path: Add country code support to tenant profile if expanding internationally.
  const standardNumber =
    cleaned.length === 10
      ? `91${cleaned}`
      : cleaned.startsWith("0") && cleaned.length === 11
        ? `91${cleaned.slice(1)}`
        : cleaned;

  const trimmed = message?.trim();
  if (!trimmed) {
    return `https://api.whatsapp.com/send/?phone=${standardNumber}`;
  }
  return `https://api.whatsapp.com/send/?phone=${standardNumber}&text=${encodeURIComponent(trimmed)}`;
}

export interface ProductOrderStockCheck {
  isInStock: boolean | undefined;
  shortageItems: { name: string; needed: number; available: number }[];
}

/**
 * Checks whether all unfulfilled retail product line items on an order
 * are currently available in sellStock (`product.sell` / `product.stock`).
 */
export function checkOrderProductStockAvailability(
  order?: {
    type?: string;
    lineItems?: {
      itemType?: string;
      itemId?: string;
      name?: string;
      quantity?: number;
      fulfilled?: boolean;
    }[];
  } | null,
  products?: {
    id: number | string;
    name?: string;
    sell?: number;
    stock?: number;
  }[],
): ProductOrderStockCheck {
  if (!order || !products || products.length === 0) {
    return { isInStock: undefined, shortageItems: [] };
  }
  const unfulfilledProducts = (order.lineItems || []).filter(
    (li) => li.itemType === "product" && !li.fulfilled,
  );
  if (unfulfilledProducts.length === 0) {
    return { isInStock: undefined, shortageItems: [] };
  }

  const byId = new Map<string, (typeof products)[number]>();
  const byName = new Map<string, (typeof products)[number]>();
  for (const p of products) {
    byId.set(String(p.id), p);
    if (p.name) byName.set(p.name.trim().toLowerCase(), p);
  }

  const requiredByKey = new Map<
    string,
    { name: string; needed: number; prod: (typeof products)[number] | undefined }
  >();

  for (const li of unfulfilledProducts) {
    const matchedProd =
      (li.itemId ? byId.get(String(li.itemId)) : undefined) ||
      (li.name ? byName.get(li.name.trim().toLowerCase()) : undefined);
    const key = matchedProd
      ? `id:${matchedProd.id}`
      : li.itemId
        ? `raw:${li.itemId}`
        : `name:${(li.name || "Product").trim().toLowerCase()}`;
    const existing = requiredByKey.get(key);
    const qty = Math.max(1, li.quantity || 1);
    if (existing) {
      existing.needed += qty;
    } else {
      requiredByKey.set(key, {
        name: matchedProd?.name || li.name || "Product",
        needed: qty,
        prod: matchedProd,
      });
    }
  }

  const shortageItems: { name: string; needed: number; available: number }[] = [];
  for (const entry of requiredByKey.values()) {
    const available = entry.prod
      ? typeof entry.prod.sell === "number"
        ? entry.prod.sell
        : typeof entry.prod.stock === "number"
          ? entry.prod.stock
          : 0
      : 0;
    if (available < entry.needed) {
      shortageItems.push({
        name: entry.name,
        needed: entry.needed,
        available,
      });
    }
  }

  return {
    isInStock: shortageItems.length === 0,
    shortageItems,
  };
}

export function getWhatsAppReminderUrl(options: {
  phone?: string;
  customerName: string;
  salonName?: string;
  bookingDate?: Date | string;
  bookingTime?: string;
  orderType?: "Product sale" | "Service booking" | "Package sale" | string;
  productName?: string;
  orderId?: string;
  pendingAmount?: number;
  isPaymentDue?: boolean;
  isReplacement?: boolean;
  isProductInStock?: boolean;
  isTomorrow?: boolean;
  isToday?: boolean;
  isOverdue?: boolean;
}): string | null {
  const salon = options.salonName?.trim() || "our salon";
  const customerName = options.customerName?.trim() || "Customer";
  const displayId = options.orderId ? formatDisplayNumber(options.orderId) : "";
  const orderRef = displayId ? ` (#${displayId})` : "";
  const formattedDate = formatBookingDate(options.bookingDate);
  const formattedTime = formatAppointmentTime(options.bookingTime);
  const timeStr = formattedTime ? ` at *${formattedTime}*` : "";

  const urgency = options.bookingDate ? getBookingUrgency(options.bookingDate) : null;
  const isToday = options.isToday ?? urgency?.tone === "today";
  const isTomorrow = options.isTomorrow ?? urgency?.tone === "tomorrow";
  const isOverdue = options.isOverdue ?? urgency?.tone === "overdue";

  // Replacement order pickup / delivery notification
  if (options.isReplacement) {
    const productInfo = options.productName ? ` for *${options.productName}*` : "";
    const balanceLine =
      options.pendingAmount && options.pendingAmount > 0
        ? `\n\nRemaining balance payable at pickup: *${formatRupee(options.pendingAmount)}*.`
        : "";

    if (isToday || isOverdue || !formattedDate) {
      const message =
        `Hello ${customerName}! 👋\n\n` +
        `Great news from *${salon}*! Your replacement product${orderRef}${productInfo} has arrived at our store and is ready for pickup! 🛍️${balanceLine}\n\n` +
        `Please visit us at your convenience to collect your replacement. Let us know if you need any assistance!\n\n` +
        `Thank you!`;
      return getWhatsAppUrl(options.phone, message);
    }

    if (isTomorrow) {
      const message =
        `Hello ${customerName}! 👋\n\n` +
        `This is an update from *${salon}* regarding your replacement product${orderRef}${productInfo}.\n\n` +
        `Your replacement delivery is scheduled for *tomorrow (${formattedDate})*${timeStr}. We will notify you as soon as it arrives at our store for pickup!\n\n` +
        `Please let us know if you have any questions or wish to reschedule.\n\n` +
        `Thank you!`;
      return getWhatsAppUrl(options.phone, message);
    }

    const message =
      `Hello ${customerName}! 👋\n\n` +
      `This is an update from *${salon}* regarding your replacement product${orderRef}${productInfo}.\n\n` +
      `Your expected replacement pickup date is *${formattedDate}*${timeStr}. We will notify you once it is ready for pickup.\n\n` +
      `Thank you!`;
    return getWhatsAppUrl(options.phone, message);
  }

  // Payment Due reminder
  if (options.isPaymentDue) {
    const dueAmountStr =
      options.pendingAmount && options.pendingAmount > 0
        ? ` of *${formatRupee(options.pendingAmount)}*`
        : "";
    const orderContext = displayId
      ? ` for Order *#${displayId}*${options.productName ? ` (${options.productName})` : ""}`
      : options.productName
        ? ` for *${options.productName}*`
        : "";

    let dueTiming = "";
    if (isOverdue && formattedDate) {
      dueTiming = ` which was due on *${formattedDate}*`;
    } else if (isToday) {
      dueTiming = ` which is due *today*${formattedDate ? ` (${formattedDate})` : ""}`;
    } else if (isTomorrow && formattedDate) {
      dueTiming = ` due *tomorrow (${formattedDate})*`;
    } else if (formattedDate) {
      dueTiming = ` due on *${formattedDate}*`;
    }

    const message =
      `Hello ${customerName}! 👋\n\n` +
      `This is a friendly reminder from *${salon}* regarding your pending balance${dueAmountStr}${orderContext}${dueTiming}.\n\n` +
      `Please let us know when you would like to clear the payment, or visit us at your convenience.\n\n` +
      `Thank you!`;

    return getWhatsAppUrl(options.phone, message);
  }

  // Product pickup message format
  if (options.orderType === "Product sale") {
    const productInfo = options.productName ? ` for *${options.productName}*` : "";
    const balanceLine =
      options.pendingAmount && options.pendingAmount > 0
        ? `\n\nRemaining balance payable at pickup: *${formatRupee(options.pendingAmount)}*.`
        : "";

    if (isToday || isOverdue || !formattedDate) {
      if (options.isProductInStock === false) {
        const dateContext = formattedDate
          ? isToday
            ? ` (scheduled for pickup *today, ${formattedDate}*)`
            : ` (scheduled for pickup on *${formattedDate}*)`
          : "";
        const message =
          `Hello ${customerName}! 👋\n\n` +
          `We are very sorry for the inconvenience regarding your product order${orderRef}${productInfo} from *${salon}*${dateContext}.\n\n` +
          `Unfortunately, your ordered item is currently out of stock and has not arrived yet. Please *do not visit the store yet* to avoid an unnecessary trip — we will notify you as soon as your product arrives and is ready for pickup!\n\n` +
          `Thank you for your patience and understanding. 🙏`;
        return getWhatsAppUrl(options.phone, message);
      }

      const message =
        `Hello ${customerName}! 👋\n\n` +
        `Great news! Your product order${orderRef}${productInfo} is available at *${salon}* and ready for pickup! 🛍️${balanceLine}\n\n` +
        `Please visit us at your convenience to collect your order. Let us know if you need any assistance!\n\n` +
        `Thank you!`;
      return getWhatsAppUrl(options.phone, message);
    }

    if (isTomorrow) {
      if (options.isProductInStock === false) {
        const message =
          `Hello ${customerName}! 👋\n\n` +
          `We are sorry for the delay regarding your product order${orderRef}${productInfo} from *${salon}* (scheduled for *tomorrow, ${formattedDate}*${timeStr}).\n\n` +
          `Your ordered item has not arrived in stock yet, so please *wait for our confirmation before visiting* — we will notify you as soon as it is ready for pickup!\n\n` +
          `Thank you for your patience. 🙏`;
        return getWhatsAppUrl(options.phone, message);
      }

      const message =
        `Hello ${customerName}! 👋\n\n` +
        `This is an update from *${salon}* regarding your product order${orderRef}${productInfo}.\n\n` +
        `Your order pickup is scheduled for *tomorrow (${formattedDate})*${timeStr}.${balanceLine}\n\n` +
        `Please let us know if you have any questions or wish to reschedule.\n\n` +
        `Thank you!`;
      return getWhatsAppUrl(options.phone, message);
    }

    const message =
      `Hello ${customerName}! 👋\n\n` +
      `This is an update from *${salon}* regarding your product order${orderRef}${productInfo}.\n\n` +
      `Your scheduled pickup date is *${formattedDate}*${timeStr}.${balanceLine}\n\n` +
      `Please let us know if you have any questions or wish to reschedule.\n\n` +
      `Thank you!`;
    return getWhatsAppUrl(options.phone, message);
  }

  // Service or Package appointment reminder / overdue follow-up
  const serviceInfo = options.productName ? ` for *${options.productName}*` : "";

  if (isOverdue && formattedDate) {
    const message =
      `Hello ${customerName}! 👋\n\n` +
      `This is a follow-up from *${salon}* regarding your appointment${serviceInfo}${orderRef} scheduled for *${formattedDate}*${timeStr}.\n\n` +
      `Please let us know if you would like to visit us today or reschedule to another convenient time.\n\n` +
      `Thank you!`;
    return getWhatsAppUrl(options.phone, message);
  }

  let timingPhrase = "";
  if (isToday) {
    timingPhrase = formattedDate
      ? ` *today (${formattedDate}${formattedTime ? ` at ${formattedTime}` : ""})*`
      : ` *today*${timeStr}`;
  } else if (isTomorrow) {
    timingPhrase = formattedDate
      ? ` *tomorrow (${formattedDate}${formattedTime ? ` at ${formattedTime}` : ""})*`
      : ` *tomorrow*${timeStr}`;
  } else if (formattedDate) {
    timingPhrase = ` on *${formattedDate}*${timeStr}`;
  } else if (timeStr) {
    timingPhrase = timeStr;
  }

  const message =
    `Hello ${customerName}! 👋\n\n` +
    `This is a friendly reminder from *${salon}* for your appointment${timingPhrase}${serviceInfo}${orderRef}.\n\n` +
    `Please let us know if you need to reschedule or adjust your time.\n\n` +
    `We look forward to welcoming you!\n\n` +
    `Thank you!`;

  return getWhatsAppUrl(options.phone, message);
}

export function getWhatsAppRescheduleUrl(options: {
  phone?: string;
  customerName: string;
  salonName?: string;
  orderNumber?: string;
  newDate: Date | string | undefined;
  newTime?: string;
  orderType?: "Product sale" | "Service booking" | "Package sale" | string;
  isReplacement?: boolean;
  isPaymentDue?: boolean;
  isProductInStock?: boolean;
  pendingAmount?: number;
  productName?: string;
}): string | null {
  const formattedDate = formatBookingDate(options.newDate);
  if (!formattedDate) return null;

  const formattedTime = formatAppointmentTime(options.newTime);
  const timeStr = formattedTime ? ` at *${formattedTime}*` : "";
  const salon = options.salonName?.trim() || "our salon";
  const customerName = options.customerName?.trim() || "Customer";
  const displayId = options.orderNumber ? formatDisplayNumber(options.orderNumber) : "";
  const orderStr = displayId ? ` (#${displayId})` : "";
  const itemStr = options.productName ? ` for *${options.productName}*` : "";
  const newUrgency = getBookingUrgency(options.newDate);

  if (options.isReplacement) {
    const isScheduledToday = newUrgency?.tone === "today";
    const closingLine =
      isScheduledToday && options.isProductInStock !== false
        ? `Please let us know when you would like to visit us today to collect your replacement!`
        : `We will notify you as soon as your item arrives and is ready for pickup!`;
    const message =
      `Hello ${customerName}! 👋\n\n` +
      `This is an update from *${salon}* regarding your replacement${itemStr}${orderStr}.\n\n` +
      `Your expected replacement pickup date has been updated to *${formattedDate}*${timeStr}.\n\n` +
      `${closingLine}\n\n` +
      `Thank you!`;
    return getWhatsAppUrl(options.phone, message);
  }

  if (options.isPaymentDue) {
    const dueStr =
      options.pendingAmount && options.pendingAmount > 0
        ? ` of *${formatRupee(options.pendingAmount)}*`
        : "";
    const message =
      `Hello ${customerName}! 👋\n\n` +
      `This is an update from *${salon}* regarding your pending balance${dueStr}${orderStr}.\n\n` +
      `Your payment due date has been updated to *${formattedDate}*.\n\n` +
      `Thank you!`;
    return getWhatsAppUrl(options.phone, message);
  }

  if (options.orderType === "Product sale") {
    if (options.isProductInStock === false) {
      const message =
        `Hello ${customerName}! 👋\n\n` +
        `We are sorry for the delay regarding your product order${itemStr}${orderStr} from *${salon}*.\n\n` +
        `Since your item is currently out of stock, your expected pickup date has been rescheduled to *${formattedDate}*${timeStr}. Please *wait for our confirmation message before visiting* — we will notify you as soon as your product arrives and is ready for pickup!\n\n` +
        `Thank you for your patience! 🙏`;
      return getWhatsAppUrl(options.phone, message);
    }

    const message =
      `Hello ${customerName}! 👋\n\n` +
      `This is an update from *${salon}* regarding your product order${itemStr}${orderStr}.\n\n` +
      `Your scheduled pickup date has been updated to *${formattedDate}*${timeStr}. Please let us know if you have any questions or need to adjust your timing.\n\n` +
      `Thank you!`;
    return getWhatsAppUrl(options.phone, message);
  }

  const message =
    `Hello ${customerName}! 👋\n\n` +
    `This is an update from *${salon}* regarding your appointment${itemStr}${orderStr}.\n\n` +
    `Your scheduled booking has been updated to *${formattedDate}*${timeStr}.\n\n` +
    `Please let us know if you need to make any further adjustments.\n\n` +
    `Thank you!`;
  return getWhatsAppUrl(options.phone, message);
}

export const GOOGLE_REVIEW_PREFIX =
  "https://search.google.com/local/writereview?placeid=";

/**
 * Extracts a bare Google Place ID when pasted as a full writereview URL,
 * or preserves custom review URLs / plain Place IDs cleanly.
 */
export function extractGooglePlaceIdOrUrl(value?: string | null): string {
  const trimmed = value?.trim() || "";
  if (!trimmed) return "";
  if (trimmed.toLowerCase().startsWith(GOOGLE_REVIEW_PREFIX)) {
    return trimmed.slice(GOOGLE_REVIEW_PREFIX.length);
  }
  try {
    const parsed = new URL(trimmed);
    const pid = parsed.searchParams.get("placeid");
    if (pid) return pid;
  } catch {
    // plain Place ID string
  }
  return trimmed;
}

/**
 * Normalizes a Place ID (e.g. ChIJ...) or full URL into a canonical review URL.
 */
export function buildGoogleReviewUrl(value?: string | null): string {
  const trimmed = value?.trim() || "";
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${GOOGLE_REVIEW_PREFIX}${trimmed}`;
}

function formatReviewItemsLabel(options: {
  lineItems?: { name?: string; quantity?: number; returnedQuantity?: number }[];
  itemsSummary?: string;
}): string {
  const seen = new Set<string>();
  const names: string[] = [];

  for (const li of options.lineItems || []) {
    const qty = typeof li.quantity === "number" ? li.quantity : 1;
    const returned = typeof li.returnedQuantity === "number" ? li.returnedQuantity : 0;
    if (qty <= returned) continue;
    const name = li.name?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      names.push(name);
    }
  }

  if (names.length === 0 && options.itemsSummary?.trim()) {
    return `*${options.itemsSummary.trim()}*`;
  }
  if (names.length === 0) return "recent visit";
  if (names.length === 1) return `*${names[0]}*`;
  if (names.length === 2) return `*${names[0]}* & *${names[1]}*`;
  if (names.length === 3) return `*${names[0]}*, *${names[1]}* & *${names[2]}*`;
  return `*${names[0]}*, *${names[1]}*, *${names[2]}* & more`;
}

/**
 * Generates a WhatsApp deep link asking a customer to review the specific
 * items/services from a completed order (never mentions star ratings).
 */
export function getWhatsAppReviewUrl(options: {
  phone?: string | null;
  customerName?: string;
  salonName?: string;
  lineItems?: { name?: string; quantity?: number; returnedQuantity?: number }[];
  itemsSummary?: string;
  googleReviewUrl?: string | null;
}): string | null {
  const cleanName = options.customerName?.trim() || "there";
  const salon = options.salonName?.trim() || "our salon";
  const itemsText = formatReviewItemsLabel(options);
  const reviewLink = options.googleReviewUrl?.trim();

  const message = reviewLink
    ? `Hi ${cleanName},\n\nThank you for visiting *${salon}*! We hope you loved your ${itemsText}.\n\nIf you have a moment, we'd really appreciate a quick review sharing your experience with ${itemsText} on Google:\n${reviewLink}`
    : `Hi ${cleanName},\n\nThank you for visiting *${salon}*! We hope you loved your ${itemsText}.\n\nWe'd love to hear how your experience was — feel free to share a quick review right here!`;

  return getWhatsAppUrl(options.phone, message);
}

function formatOrderBriefBlock(options: {
  lineItems?: {
    name?: string;
    quantity?: number;
    unitPrice?: number;
    finalPrice?: number;
    returnedQuantity?: number;
  }[];
  itemsSummary?: string;
  includeReturned?: boolean;
}): string {
  const bullets: string[] = [];
  const items = Array.isArray(options.lineItems) ? options.lineItems : [];

  for (const li of items) {
    const rawQty = typeof li.quantity === "number" ? li.quantity : 1;
    const returned = typeof li.returnedQuantity === "number" ? li.returnedQuantity : 0;
    const activeQty = options.includeReturned ? rawQty : rawQty - returned;
    if (activeQty <= 0) continue;
    const name = li.name?.trim();
    if (!name) continue;
    const lineAmount =
      typeof li.finalPrice === "number" && activeQty === rawQty
        ? li.finalPrice
        : typeof li.unitPrice === "number"
          ? li.unitPrice * activeQty
          : undefined;
    const amtSuffix =
      typeof lineAmount === "number" ? ` — ${formatRupee(lineAmount)}` : "";
    bullets.push(`• ${name} × ${activeQty}${amtSuffix}`);
  }

  if (bullets.length > 0) {
    if (bullets.length <= 6) {
      return bullets.join("\n");
    }
    const extraCount = bullets.length - 6;
    return `${bullets.slice(0, 6).join("\n")}\n• ...and ${extraCount} more item${extraCount === 1 ? "" : "s"}`;
  }

  if (options.itemsSummary?.trim()) {
    return `• ${options.itemsSummary.trim()}`;
  }
  return "";
}

/**
 * Generates a WhatsApp deep link sharing the customer's live digital receipt/bill link,
 * always including a concise order brief before the bill link and (when completed)
 * a review request right below the bill link.
 */
export function getWhatsAppBillUrl(options: {
  phone?: string | null;
  customerName?: string;
  salonName?: string;
  orderId?: string;
  status?: string;
  lineItems?: {
    name?: string;
    quantity?: number;
    unitPrice?: number;
    finalPrice?: number;
    returnedQuantity?: number;
  }[];
  itemsSummary?: string;
  totalAmount?: number;
  paidAmount?: number;
  dueAmount?: number;
  refundAmount?: number;
  scheduledFor?: string;
  scheduledTime?: string;
  billUrl?: string | null;
  googleReviewUrl?: string | null;
}): string | null {
  const link = options.billUrl?.trim();
  if (!link) return null;

  const cleanName = options.customerName?.trim() || "there";
  const salon = options.salonName?.trim() || "our salon";
  const orderHeader = options.orderId
    ? `*Order #${formatDisplayNumber(options.orderId)}*`
    : "*Order Summary*";
  const status = options.status || "";
  const isRefundedOrder = status === "cancelled_refunded";
  const paid = typeof options.paidAmount === "number" ? options.paidAmount : 0;
  const total = typeof options.totalAmount === "number" ? options.totalAmount : 0;
  const due =
    typeof options.dueAmount === "number"
      ? Math.max(0, options.dueAmount)
      : Math.max(0, total - paid);

  const briefLines = formatOrderBriefBlock({
    lineItems: options.lineItems,
    itemsSummary: options.itemsSummary,
    includeReturned: isRefundedOrder,
  });

  let intro: string;
  let summaryLine: string;

  if (status === "advance_paid") {
    const slotDate = options.scheduledFor
      ? formatBookingDate(options.scheduledFor)
      : "";
    const slotTime = options.scheduledTime
      ? ` at ${formatAppointmentTime(options.scheduledTime)}`
      : "";
    const slotPart = slotDate ? `\nScheduled: *${slotDate}*${slotTime}` : "";
    const balancePart =
      due > 0
        ? ` | Balance Payable: *${formatRupee(due)}*`
        : " | Status: *Paid in full*";
    intro = `Thank you for booking with *${salon}*! Here are your order details & advance receipt:`;
    summaryLine = `Total: *${formatRupee(total)}* | Advance Paid: *${formatRupee(paid)}*${balancePart}${slotPart}`;
  } else if (isRefundedOrder) {
    intro = `Here is your order summary & refund receipt from *${salon}*:`;
    summaryLine =
      typeof options.refundAmount === "number" && options.refundAmount > 0
        ? `Refund Amount: *${formatRupee(options.refundAmount)}*`
        : "Status: *Cancelled & Refunded*";
  } else if (status === "cancelled_converted") {
    intro = `Here is your adjusted booking summary & receipt from *${salon}*:`;
    summaryLine = "Status: *Converted / Adjusted Booking*";
  } else if (status === "replacement" || status === "replacement_pending") {
    const slotDate = options.scheduledFor
      ? formatBookingDate(options.scheduledFor)
      : "";
    intro = `Here is your replacement order summary & receipt from *${salon}*:`;
    summaryLine = slotDate
      ? `Status: *Replacement Pending* (Expected: *${slotDate}*)`
      : "Status: *Replacement Pending*";
  } else if (due > 0) {
    intro = `Thank you for visiting *${salon}*! Here is your order summary & bill:`;
    summaryLine = `Bill Total: *${formatRupee(total)}* | Paid: *${formatRupee(paid)}* | Balance Due: *${formatRupee(due)}*`;
  } else {
    intro = `Thank you for visiting *${salon}*! Here is your order summary & payment receipt:`;
    summaryLine = `Total Paid: *${formatRupee(total)}* (Paid in full)`;
  }

  const briefSection = briefLines
    ? `${orderHeader}\n${briefLines}\n${summaryLine}`
    : `${orderHeader}\n${summaryLine}`;

  let message = `Hi ${cleanName},\n\n${intro}\n\n${briefSection}\n\nView / download your bill:\n${link}`;

  const isCompletedOrder =
    status === "completed" || status === "replacement_completed";
  if (isCompletedOrder) {
    const itemsText = formatReviewItemsLabel({
      lineItems: options.lineItems,
      itemsSummary: options.itemsSummary,
    });
    const reviewLink = options.googleReviewUrl?.trim();
    if (reviewLink) {
      message += `\n\nWe'd love to hear how your ${itemsText} was! Share a quick review on Google:\n${reviewLink}`;
    } else {
      message += `\n\nWe'd love to hear how your ${itemsText} was — feel free to share a quick review right here!`;
    }
  }

  return getWhatsAppUrl(options.phone, message);
}

/**
 * Strips tenant sequence prefixes from standard Galla sequence numbers
 * for in-app display (e.g. "0001-S-2609-0014" -> "S-2609-0014", "0001-PO-2609-0004" -> "PO-2609-0004", "0001-EXP-2609-0032" -> "EXP-2609-0032").
 * Leaves legacy or non-matching numbers (e.g. "#1042", "PO-2026-0001") unchanged.
 */
export function formatDisplayNumber(num?: string | null): string {
  if (!num) return "";
  const clean = num.startsWith("#") ? num.slice(1) : num;
  const retPrefix = clean.startsWith("RET-") ? "RET-" : "";
  const toMatch = retPrefix ? clean.slice(4) : clean;
  const match = toMatch.match(/^\d{3,6}-([A-Za-z]+-\d{4}-\d{4}(?:-\d+)?)$/);
  if (match) {
    return retPrefix + match[1];
  }
  return clean;
}

/**
 * Strips tenant sequence prefixes from order/expense/PO IDs found anywhere inside free-form notes, memos, or text
 * (e.g. "Replacement order for 1x ... (Original Order #0001-P-2610-0006)." -> "... #P-2610-0006).")
 */
export function formatNoteDisplay(text?: string | null): string {
  if (!text) return "";
  const cleaned = text.replace(/\b\d{3,6}-([A-Za-z]+-\d{4}-\d{4}(?:-\d+)?)\b/g, "$1");
  return cleaned.replace(/([^\n])\s*(\[[A-Z][^\]]+\])/g, "$1\n$2");
}


export function getSupplierWhatsAppReminderUrl(options: {
  phone?: string;
  supplierName: string;
  salonName?: string;
  poNumber: string;
  dealerInvoiceNumber?: string;
  deliveryDate?: Date | string;
  deliveryTime?: string;
  dueDate?: Date | string;
  totalAmount: number;
  amountPaid: number;
  amountPending: number;
  itemsSummary?: string;
  items?: {
    productName: string;
    quantityForSell?: number;
    quantityForUse?: number;
    itemTotalCost?: number;
  }[];
  mode?: "delivery" | "payment_due" | "advance";
  isAdvance?: boolean;
}): string | null {
  if (!options.phone) return null;

  const salonDisplayName = options.salonName?.trim() || "our salon";
  const supplierName = options.supplierName?.trim() || "Supplier";
  const dealerInv = options.dealerInvoiceNumber?.trim();
  const hasDealerInvoice = Boolean(dealerInv);

  // User rule: "don't show our bill no. show their bill no."
  const billReference = hasDealerInvoice
    ? `your Bill / Invoice *#${dealerInv}*`
    : `our stock purchase`;

  // Format products list
  let itemsFormatted = "";
  if (options.items && options.items.length > 0) {
    itemsFormatted = options.items
      .map((it: any) => {
        const name = it.productName || it.name || "Product";
        const qty =
          (it.quantityForSell || 0) + (it.quantityForUse || 0) ||
          it.quantity ||
          0;
        const qtyStr = qty > 0 ? ` (${qty} pcs)` : "";
        const cost = it.itemTotalCost ?? it.totalCost ?? (it.unitPrice && qty ? it.unitPrice * qty : undefined);
        const costStr = cost ? ` - ${formatRupee(cost)}` : "";
        return `• ${name}${qtyStr}${costStr}`;
      })
      .join("\n");
  } else if (options.itemsSummary) {
    itemsFormatted = options.itemsSummary
      .split(",")
      .map((s) => `• ${s.trim()}`)
      .filter(Boolean)
      .join("\n");
  }

  const formattedDeliveryDate = options.deliveryDate ? formatBookingDate(options.deliveryDate) : "";
  const formattedDeliveryTime = options.deliveryTime ? formatAppointmentTime(options.deliveryTime) : "";
  const deliveryUrgency = options.deliveryDate ? getBookingUrgency(options.deliveryDate) : null;
  const deliveryBaseStr = formattedDeliveryDate
    ? `${formattedDeliveryDate}${formattedDeliveryTime ? ` at ${formattedDeliveryTime}` : ""}`
    : "";
  const deliveryLine = deliveryBaseStr
    ? deliveryUrgency?.tone === "overdue"
      ? `📅 *Expected Delivery:* ${deliveryBaseStr} _(overdue)_\n`
      : deliveryUrgency?.tone === "today"
        ? `📅 *Expected Delivery:* Today (${deliveryBaseStr})\n`
        : `📅 *Expected Delivery:* ${deliveryBaseStr}\n`
    : "";

  const formattedDueDate = options.dueDate ? formatBookingDate(options.dueDate) : "";
  const dueUrgency = options.dueDate ? getBookingUrgency(options.dueDate) : null;
  const dueLine = formattedDueDate
    ? dueUrgency?.tone === "overdue"
      ? `📅 *Due Date:* ${formattedDueDate} _(overdue)_\n`
      : dueUrgency?.tone === "today"
        ? `📅 *Due Date:* Today (${formattedDueDate})\n`
        : `📅 *Due Date:* ${formattedDueDate}\n`
    : "";

  // Case 1: Advance Delivery Inquiry (with remaining balance)
  if ((options.mode === "advance" || (options.mode !== "payment_due" && options.isAdvance)) && options.amountPending > 0) {
    const message =
      `Hello ${supplierName}! 👋\n\n` +
      `This is an update from *${salonDisplayName}* regarding our advance order for ${billReference}.\n\n` +
      (itemsFormatted ? `📦 *Products Ordered:*\n${itemsFormatted}\n\n` : "") +
      `💰 *Total Amount:* ${formatRupee(options.totalAmount)}\n` +
      `✅ *Advance Paid:* ${formatRupee(options.amountPaid)}\n` +
      `⏳ *Balance Remaining:* ${formatRupee(options.amountPending)}\n` +
      deliveryLine +
      `\nCould you please share the current dispatch / delivery status of this order?\n\n` +
      `Thank you!`;

    return getWhatsAppUrl(options.phone, message);
  }

  // Case 2: Pending Payment Message (Salon owes supplier)
  if ((options.mode === "payment_due" || (options.mode !== "delivery" && options.amountPending > 0)) && options.amountPending > 0) {
    const message =
      `Hello ${supplierName}! 👋\n\n` +
      `This is a payment update from *${salonDisplayName}* regarding ${billReference}.\n\n` +
      (itemsFormatted ? `📦 *Products / Stock:*\n${itemsFormatted}\n\n` : "") +
      `💰 *Total Bill:* ${formatRupee(options.totalAmount)}\n` +
      `✅ *Paid So Far:* ${formatRupee(options.amountPaid)}\n` +
      `⏳ *Pending Balance Due:* ${formatRupee(options.amountPending)}\n` +
      (dueLine || "") +
      `\nPlease share your preferred payment details (UPI / Bank Transfer / Cash) or confirm collection so we can settle *${formatRupee(options.amountPending)}*.\n\n` +
      `Thank you!`;

    return getWhatsAppUrl(options.phone, message);
  }

  // Case 3: Delivery Inquiry (only when explicitly inquiring about undelivered stock)
  if (options.mode === "delivery" || options.isAdvance) {
    const message =
      `Hello ${supplierName}! 👋\n\n` +
      `This is an inquiry from *${salonDisplayName}* regarding ${billReference}.\n\n` +
      (itemsFormatted ? `📦 *Products:*\n${itemsFormatted}\n\n` : "") +
      deliveryLine +
      `💰 *Total Bill:* ${formatRupee(options.totalAmount)}\n` +
      `✨ *Payment Status:* ${options.amountPending > 0 ? `Balance ${formatRupee(options.amountPending)} pending` : "Fully Paid"}\n\n` +
      `Could you please share the current delivery / dispatch status of this shipment?\n\n` +
      `Thank you!`;

    return getWhatsAppUrl(options.phone, message);
  }

  // Fallback: no specific pending delivery or payment reason -> blank chat
  return getWhatsAppUrl(options.phone);
}

export function getSupplierWhatsAppRescheduleUrl(options: {
  phone?: string;
  supplierName: string;
  salonName?: string;
  dealerInvoiceNumber?: string;
  newDate: Date | string | undefined;
  newTime?: string;
  isDueMode?: boolean;
  amountPending?: number;
}): string | null {
  const formattedDate = formatBookingDate(options.newDate);
  if (!formattedDate) return null;

  const salon = options.salonName?.trim() || "our salon";
  const supplierName = options.supplierName?.trim() || "Supplier";
  const dealerInv = options.dealerInvoiceNumber?.trim();
  const billReference = dealerInv
    ? `your Bill / Invoice *#${dealerInv}*`
    : `our stock purchase`;
  const formattedTime = formatAppointmentTime(options.newTime);
  const timeStr = formattedTime ? ` at *${formattedTime}*` : "";

  if (options.isDueMode) {
    const dueStr =
      options.amountPending && options.amountPending > 0
        ? ` (Pending Balance: *${formatRupee(options.amountPending)}*)`
        : "";
    const message =
      `Hello ${supplierName}! 👋\n\n` +
      `This is an update from *${salon}* regarding ${billReference}${dueStr}.\n\n` +
      `Our payment due date has been updated to *${formattedDate}*.\n\n` +
      `Thank you!`;
    return getWhatsAppUrl(options.phone, message);
  }

  const message =
    `Hello ${supplierName}! 👋\n\n` +
    `This is an update from *${salon}* regarding ${billReference}.\n\n` +
    `Our expected delivery schedule has been updated to *${formattedDate}*${timeStr}.\n\n` +
    `Please let us know if there are any changes from your side.\n\n` +
    `Thank you!`;
  return getWhatsAppUrl(options.phone, message);
}

export type BillStatusKey = "advance" | "completed" | "pending";

export function getBillStatus(po: {
  amountPending: number;
  amountPaid: number;
  totalAmount: number;
  paymentStatus?: "paid" | "partial" | "unpaid";
  settlementMode?: "advance" | "pending" | "completed";
  stockAllocated?: boolean;
  expectedDeliveryDate?: Date | string;
  notes?: string;
  paymentMode?: string;
}): {
  statusKey: BillStatusKey;
  pillStatus: "advance_paid" | "completed" | "created";
  label: string;
} {
  const isCleared = po.paymentStatus === "paid" || po.amountPending <= 0;

  // 1. If explicitly marked completed, it is Completed
  if (po.settlementMode === "completed" || (isCleared && po.stockAllocated === true)) {
    return { statusKey: "completed", pillStatus: "completed", label: "Completed" };
  }

  // 2. If stock is not yet allocated, goods are awaiting delivery (advance / pre-order)
  if (po.stockAllocated === false) {
    return {
      statusKey: "advance",
      pillStatus: "advance_paid",
      label: "Advance",
    };
  }

  // 3. If fully cleared and stock is allocated -> Completed
  if (isCleared) {
    return { statusKey: "completed", pillStatus: "completed", label: "Completed" };
  }

  // 3. For legacy POs where stockAllocated is undefined:
  if (po.stockAllocated === undefined) {
    const isLegacyAdvance =
      po.settlementMode === "advance" ||
      Boolean(po.expectedDeliveryDate) ||
      Boolean(po.notes && /advance/i.test(po.notes));
    if (isLegacyAdvance && !isCleared) {
      return { statusKey: "advance", pillStatus: "advance_paid", label: "Advance" };
    }
  }

  // 4. Otherwise (stock is received, but payment is still pending) -> Pending / Pay Later
  return { statusKey: "pending", pillStatus: "created", label: "Pending" };
}

export function getOrderSettledDuesAmount(order: {
  clearedDues?: { id?: string; amount?: number }[];
  notes?: string;
}): number {
  if (Array.isArray(order.clearedDues) && order.clearedDues.length > 0) {
    return order.clearedDues.reduce((sum, cd) => sum + (cd.amount || 0), 0);
  }
  if (!order.notes) return 0;
  const match = order.notes.match(/Includes previous dues:\s*([^|]+)/i);
  if (!match) return 0;
  return match[1].split(",").reduce((sum, part) => {
    const amtMatch = part.match(/\(₹?\s*([0-9]+(?:\.[0-9]+)?)\)/);
    return sum + (amtMatch ? Number(amtMatch[1]) || 0 : 0);
  }, 0);
}

export function getOrderRefundBreakdown(order: {
  status: string;
  paid?: number;
  refundAmount?: number;
  notes?: string;
  clearedDues?: Array<{ id?: string; amount?: number }>;
  payments?: Array<{ amount: number; type?: string }>;
  returns?: Array<{ cashRefund?: number; refundMode?: string; customerResolution?: string; refundAmount?: number }>;
}): {
  isRefunded: boolean;
  isPartialRefund: boolean;
  totalCollected: number;
  totalRefunded: number;
  retainedAmount: number;
  settledDuesAmount: number;
} {
  const effectiveStatus = getOrderEffectiveStatus(order);
  const settledDuesAmount = getOrderSettledDuesAmount(order);
  const isRefunded = order.status === "cancelled_refunded" || effectiveStatus === "cancelled_refunded";
  if (!isRefunded) {
    return {
      isRefunded: false,
      isPartialRefund: false,
      totalCollected: order.paid || 0,
      totalRefunded: 0,
      retainedAmount: 0,
      settledDuesAmount,
    };
  }

  const returnEvents = Array.isArray(order.returns) ? order.returns : [];
  const cashRefundTotal = returnEvents.reduce((sum, r) => {
    if (typeof r.cashRefund === "number") return sum + r.cashRefund;
    return sum + (r.refundMode !== "reduce_due" && r.customerResolution === "refund" ? r.refundAmount || 0 : 0);
  }, 0);

  const positivePayments = (order.payments || [])
    .filter((p) => p.amount > 0 && p.type !== "refund")
    .reduce((sum, p) => sum + p.amount, 0);

  const totalCollected = positivePayments > 0 ? positivePayments : (order.paid || 0) + cashRefundTotal;
  const totalRefunded =
    typeof order.refundAmount === "number" && order.refundAmount > 0
      ? order.refundAmount
      : cashRefundTotal > 0
      ? cashRefundTotal
      : (order.paid || 0);
  const retainedAmount = Math.max(0, totalCollected - totalRefunded - settledDuesAmount);
  const isPartialRefund = retainedAmount > 0;

  return {
    isRefunded,
    isPartialRefund,
    totalCollected,
    totalRefunded,
    retainedAmount,
    settledDuesAmount,
  };
}

export function getBillLastUpdatedTime(po: {
  updatedAt?: Date | string;
  createdAt?: Date | string;
  invoiceDate?: Date | string;
  lastUpdatedTime?: string;
  payments?: Array<{ recordedAt?: Date | string; type?: string }>;
}): string | undefined {
  if (po.lastUpdatedTime) return po.lastUpdatedTime;

  const candidateTimestamps = [
    po.updatedAt ? new Date(po.updatedAt).getTime() : 0,
    ...(po.payments || []).map((p) => (p.recordedAt ? new Date(p.recordedAt).getTime() : 0)),
  ].filter((t): t is number => Boolean(t) && !isNaN(t));

  if (candidateTimestamps.length === 0) return undefined;

  const latestTime = Math.max(...candidateTimestamps);
  const createdTime = po.createdAt
    ? new Date(po.createdAt).getTime()
    : po.invoiceDate
    ? new Date(po.invoiceDate).getTime()
    : 0;

  const isMeaningfullyUpdated = Boolean(
    (createdTime > 0 && latestTime - createdTime > 5000) ||
    (po.payments && po.payments.length > 1) ||
    po.payments?.some((p) => p.type === "settlement")
  );

  if (isMeaningfullyUpdated && latestTime) {
    return formatOrderTime(new Date(latestTime));
  }

  return undefined;
}

export function resolveOrderLineItems(
  lineItems: any[],
  returns?: any[],
  packageTemplates?: any[],
  productsList?: any[],
  servicesList?: any[]
) {
  // ponytail: In-memory O(N) catalog lookup for templates and products per line item. Upgrade path: pass pre-indexed Maps if single orders bundle dozens of packages.
  if (!Array.isArray(lineItems)) return [];
  return lineItems.map((li: any, idx: number) => {
    const itemReturns = Array.isArray(returns)
      ? returns.filter(
          (r: any) =>
            (r.lineItemId && li._id && r.lineItemId.toString() === li._id.toString()) ||
            (typeof r.lineItemIndex === "number" && r.lineItemIndex === idx) ||
            (r.productId && li.itemId && r.productId.toString() === li.itemId.toString()) ||
            (r.productName && li.name && r.productName.trim().toLowerCase() === li.name.trim().toLowerCase())
        )
      : [];

    let returnedQuantity = typeof li.returnedQuantity === "number" ? li.returnedQuantity : 0;
    let replacedQuantity = typeof li.replacedQuantity === "number" ? li.replacedQuantity : 0;

    if (itemReturns.length > 0) {
      returnedQuantity = itemReturns
        .filter((r: any) => r.customerResolution === "refund" || !r.customerResolution)
        .reduce((sum: number, r: any) => sum + (r.quantity || 0), 0);
      replacedQuantity = itemReturns
        .filter((r: any) => r.customerResolution === "replacement")
        .reduce((sum: number, r: any) => sum + (r.quantity || 0), 0);
    }

    return {
      name: li.name,
      itemType: li.itemType,
      itemId: li.itemId ? li.itemId.toString() : undefined,
      unitPrice: typeof li.unitPrice === "number" ? li.unitPrice : 0,
      quantity: typeof li.quantity === "number" ? li.quantity : 1,
      discount: li.discount,
      finalPrice:
        typeof li.finalPrice === "number"
          ? li.finalPrice
          : (li.unitPrice || 0) * (li.quantity || 1),
      fulfilled: li.fulfilled,
      returnedQuantity,
      replacedQuantity,
      returnCondition: li.returnCondition,
      staffName: li.staffName,
      selectedUnits: Array.isArray(li.selectedUnits)
        ? li.selectedUnits.map((u: any) => {
            const pIdStr = u.productId?.toString?.() || u.productId;
            let pName = u.productName;
            if (!pName || /^unit\s*#\d+/i.test(pName)) {
              if (Array.isArray(productsList) && pIdStr) {
                const prod = productsList.find(
                  (p: any) =>
                    (p._id && p._id.toString() === pIdStr) ||
                    (p.id && p.id.toString() === pIdStr)
                );
                if (prod?.name) pName = prod.name;
              }
            }

            let sId = u.serviceId?.toString?.() || u.serviceId;
            let sName = u.serviceName;
            if ((!sId || !sName) && Array.isArray(servicesList) && pIdStr) {
              const matchedService = servicesList.find((s: any) =>
                Array.isArray(s.products) &&
                s.products.some(
                  (sp: any) =>
                    sp.productId &&
                    sp.productId.toString() === pIdStr &&
                    sp.usageType === "partial"
                )
              );
              if (matchedService) {
                if (!sId) sId = (matchedService._id || matchedService.id)?.toString?.();
                if (!sName) sName = matchedService.name;
              }
            }

            return {
              productId: pIdStr,
              productName: pName,
              unitNumber: u.unitNumber,
              unitId: u.unitId?.toString?.() || u.unitId,
              staffName: u.staffName,
              serviceId: sId,
              serviceName: sName,
            };
          })
        : undefined,
      packageDetails: (() => {
        const pkgDetails = li.packageDetails;
        if (li.itemType === "package") {
          let comps = Array.isArray(pkgDetails?.components) ? pkgDetails.components : [];
          if (comps.length === 0 && Array.isArray(packageTemplates)) {
            const matchedTmpl = packageTemplates.find(
              (t: any) =>
                (t._id && li.itemId && t._id.toString() === li.itemId.toString()) ||
                (t.id && li.itemId && t.id.toString() === li.itemId.toString()) ||
                (t.name && li.name && t.name.trim().toLowerCase() === li.name.trim().toLowerCase())
            );
            if (matchedTmpl && Array.isArray(matchedTmpl.services)) {
              const staffParts = typeof li.staffName === "string" && li.staffName.includes(",")
                ? li.staffName.split(",").map((s: string) => s.trim()).filter(Boolean)
                : [];
              comps = matchedTmpl.services.map((s: any, sIdx: number) => {
                const sIdStr = (s.serviceId?._id || s.serviceId)?.toString();
                const unitMatch = Array.isArray(li.selectedUnits)
                  ? li.selectedUnits.find(
                      (u: any) =>
                        (u.serviceId && sIdStr && u.serviceId.toString() === sIdStr) ||
                        (u.serviceName && s.name && u.serviceName.trim().toLowerCase() === s.name.trim().toLowerCase())
                    )
                  : undefined;
                return {
                  serviceId: sIdStr,
                  name: s.name,
                  componentPrice: typeof s.componentPrice === "number" ? s.componentPrice : 0,
                  staffName:
                    unitMatch?.staffName ||
                    (staffParts.length > 0 ? staffParts[sIdx] : li.staffName),
                };
              });
            }
          }

          const liStaffParts = typeof li.staffName === "string" && li.staffName.includes(",")
            ? li.staffName.split(",").map((s: string) => s.trim()).filter(Boolean)
            : [];

          return {
            isCustomized: Boolean(pkgDetails?.isCustomized),
            components: comps.map((c: any, cIdx: number) => {
              let compStaff = c.staffName;
              if (compStaff && compStaff.includes(",")) {
                const parts = compStaff.split(",").map((s: string) => s.trim()).filter(Boolean);
                compStaff = parts[cIdx] || parts[0];
              } else if (!compStaff && liStaffParts.length > 0) {
                compStaff = liStaffParts[cIdx];
              }
              return {
                serviceId: (c.serviceId?._id || c.serviceId)?.toString(),
                name: c.name,
                componentPrice: typeof c.componentPrice === "number" ? c.componentPrice : 0,
                staffName: compStaff,
              };
            }),
          };
        }
        return pkgDetails
          ? {
              isCustomized: pkgDetails.isCustomized,
              components: Array.isArray(pkgDetails.components)
                ? pkgDetails.components.map((c: any) => ({
                    serviceId: (c.serviceId?._id || c.serviceId)?.toString(),
                    name: c.name,
                    componentPrice: c.componentPrice,
                    staffName: c.staffName,
                  }))
                : [],
            }
          : undefined;
      })(),
    };
  });
}

export function resolvePurchaseOrderItems(items: any[], returns?: any[]) {
  if (!Array.isArray(items)) return [];
  return items.map((it: any) => {
    const itemReturns = Array.isArray(returns)
      ? returns.filter(
          (r: any) =>
            (r.productId && it.productId && r.productId.toString() === it.productId.toString()) ||
            (r.productName && it.productName && r.productName.trim().toLowerCase() === it.productName.trim().toLowerCase())
        )
      : [];

    let returnedQuantity = typeof it.returnedQuantity === "number" ? it.returnedQuantity : 0;
    let replacedQuantity = typeof it.replacedQuantity === "number" ? it.replacedQuantity : 0;

    if (itemReturns.length > 0) {
      const isReplacement = (r: any) =>
        r.refundMode === "replacement_pending" ||
        r.refundMode === "replacement" ||
        Boolean(r.replacementStatus && r.refundMode !== "reduce_due" && !["cash", "upi", "card", "bank_transfer", "credit"].includes(r.refundMode));

      replacedQuantity = itemReturns
        .filter((r: any) => isReplacement(r))
        .reduce((sum: number, r: any) => sum + (r.quantity || 0), 0);

      returnedQuantity = itemReturns
        .filter((r: any) => !isReplacement(r))
        .reduce((sum: number, r: any) => sum + (r.quantity || 0), 0);
    }

    return {
      productId: it.productId ? it.productId.toString() : "",
      productName: it.productName || "Product",
      hsnCode: it.hsnCode || undefined,
      quantityForSell: it.quantityForSell || 0,
      quantityForUse: it.quantityForUse || 0,
      purchaseCost: it.purchaseCost || 0,
      basePurchaseCost: it.basePurchaseCost,
      gstPercent: it.gstPercent,
      gstIncluded: it.gstIncluded,
      taxableAmount: it.taxableAmount,
      gstAmount: it.gstAmount,
      cgstPercent: it.cgstPercent,
      cgstAmount: it.cgstAmount,
      sgstPercent: it.sgstPercent,
      sgstAmount: it.sgstAmount,
      igstPercent: it.igstPercent,
      igstAmount: it.igstAmount,
      gstTaxType: it.gstTaxType,
      expectedSellPrice: it.expectedSellPrice || 0,
      itemTotalCost: it.itemTotalCost || 0,
      returnedQuantity,
      replacedQuantity,
    };
  });
}

export function resolvePurchaseOrderGstBreakdown(gstBreakdown: any) {
  if (!gstBreakdown || !gstBreakdown.supplyType) return undefined;
  return {
    supplyType: gstBreakdown.supplyType as "intra_state" | "inter_state",
    usesUtgst: gstBreakdown.usesUtgst,
    salonGstin: gstBreakdown.salonGstin,
    salonStateCode: gstBreakdown.salonStateCode,
    salonStateName: gstBreakdown.salonStateName,
    supplierGstin: gstBreakdown.supplierGstin,
    supplierStateCode: gstBreakdown.supplierStateCode,
    supplierStateName: gstBreakdown.supplierStateName,
    determinationReason: gstBreakdown.determinationReason,
    totalTaxableAmount: gstBreakdown.totalTaxableAmount ?? 0,
    totalCgstAmount: gstBreakdown.totalCgstAmount ?? 0,
    totalSgstAmount: gstBreakdown.totalSgstAmount ?? 0,
    totalIgstAmount: gstBreakdown.totalIgstAmount ?? 0,
    totalGstAmount: gstBreakdown.totalGstAmount ?? 0,
  };
}

/**
 * Normalizes unit purchase cost with optional GST %.
 * - `gstIncluded === true`: `enteredCost` equals `100% + gstPercent%` (e.g. ₹600 at 5% -> base ₹571.43, gst ₹28.57, effective ₹600).
 * - `gstIncluded === false`: `enteredCost` is pre-GST base (e.g. ₹571.43 at 5% -> gst ₹28.57, effective ₹600).
 * Both yield identical normalized `baseUnitCost` + `gstPercent` + `effectivePurchaseCost`.
 */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function computeGstPurchasePricing(
  enteredCost: number,
  gstPercent: number = 0,
  gstIncluded: boolean = false,
): {
  baseUnitCost: number;
  gstPercent: number;
  gstAmountPerUnit: number;
  effectivePurchaseCost: number;
} {
  const cleanCost = Math.max(0, isNaN(enteredCost) ? 0 : enteredCost);
  const cleanRate = Math.max(0, Math.min(100, isNaN(gstPercent) ? 0 : gstPercent));

  if (cleanRate <= 0) {
    const rounded = round2(cleanCost);
    return {
      baseUnitCost: rounded,
      gstPercent: 0,
      gstAmountPerUnit: 0,
      effectivePurchaseCost: rounded,
    };
  }

  if (gstIncluded) {
    const effective = round2(cleanCost);
    const base = round2(cleanCost / (1 + cleanRate / 100));
    return {
      baseUnitCost: base,
      gstPercent: round2(cleanRate),
      gstAmountPerUnit: round2(effective - base),
      effectivePurchaseCost: effective,
    };
  }

  const base = round2(cleanCost);
  const effective = round2(cleanCost * (1 + cleanRate / 100));
  return {
    baseUnitCost: base,
    gstPercent: round2(cleanRate),
    gstAmountPerUnit: round2(effective - base),
    effectivePurchaseCost: effective,
  };
}

export interface IndianGstStateInfo {
  code: string;
  name: string;
  isUtWithoutLegislature?: boolean;
}

export const INDIAN_GST_STATES: readonly IndianGstStateInfo[] = [
  { code: "01", name: "Jammu & Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh", isUtWithoutLegislature: true },
  { code: "05", name: "Uttarakhand" },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra & Nagar Haveli and Daman & Diu", isUtWithoutLegislature: true },
  { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshadweep", isUtWithoutLegislature: true },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu" },
  { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman & Nicobar Islands", isUtWithoutLegislature: true },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh", isUtWithoutLegislature: true },
  { code: "97", name: "Other Territory", isUtWithoutLegislature: true },
] as const;

const LEGACY_GST_STATE_ALIASES: Record<string, IndianGstStateInfo> = {
  "25": { code: "25", name: "Daman & Diu", isUtWithoutLegislature: true },
  "28": { code: "28", name: "Andhra Pradesh (Undivided)" },
};

export function getGstStateInfo(stateCode?: string | null): IndianGstStateInfo | null {
  const normalized = stateCode?.trim();
  if (!normalized) return null;
  return (
    INDIAN_GST_STATES.find((s) => s.code === normalized) ||
    LEGACY_GST_STATE_ALIASES[normalized] ||
    null
  );
}

export function extractGstStateCode(gstin?: string | null): string | null {
  const cleaned = gstin?.trim().toUpperCase();
  if (!cleaned || cleaned.length < 2) return null;
  const prefix = cleaned.slice(0, 2);
  return getGstStateInfo(prefix) ? prefix : null;
}

export interface ResolvedGstSupplyContext {
  supplyType: "intra_state" | "inter_state";
  usesUtgst: boolean;
  salonGstin?: string;
  salonStateCode?: string;
  salonStateName?: string;
  supplierGstin?: string;
  supplierStateCode?: string;
  supplierStateName?: string;
  determinationReason: string;
}

/**
 * Determines Intra-state (CGST + SGST/UTGST) vs Inter-state (IGST) supply context.
 * Missing GSTIN/state ("no data") defaults to Intra-state (same state) per shop accounting rule.
 */
export function resolveGstSupplyContext({
  supplierGstin,
  salonGstin,
  salonStateCode,
}: {
  supplierGstin?: string | null;
  salonGstin?: string | null;
  salonStateCode?: string | null;
}): ResolvedGstSupplyContext {
  const cleanSupplierGstin = supplierGstin?.trim().toUpperCase() || undefined;
  const cleanSalonGstin = salonGstin?.trim().toUpperCase() || undefined;

  const supplierCode = extractGstStateCode(cleanSupplierGstin);
  const salonCode =
    extractGstStateCode(cleanSalonGstin) ||
    getGstStateInfo(salonStateCode)?.code ||
    null;

  const supplierState = getGstStateInfo(supplierCode);
  const salonState = getGstStateInfo(salonCode);

  if (supplierState && salonState) {
    if (supplierState.code !== salonState.code) {
      return {
        supplyType: "inter_state",
        usesUtgst: false,
        salonGstin: cleanSalonGstin,
        salonStateCode: salonState.code,
        salonStateName: salonState.name,
        supplierGstin: cleanSupplierGstin,
        supplierStateCode: supplierState.code,
        supplierStateName: supplierState.name,
        determinationReason: `Inter-state (${supplierState.name} ${supplierState.code} → ${salonState.name} ${salonState.code}): 100% IGST`,
      };
    }

    const usesUtgst = Boolean(salonState.isUtWithoutLegislature);
    const localTaxLabel = usesUtgst ? "UTGST" : "SGST";
    return {
      supplyType: "intra_state",
      usesUtgst,
      salonGstin: cleanSalonGstin,
      salonStateCode: salonState.code,
      salonStateName: salonState.name,
      supplierGstin: cleanSupplierGstin,
      supplierStateCode: supplierState.code,
      supplierStateName: supplierState.name,
      determinationReason: `Same state (${salonState.name} ${salonState.code}): split 50/50 into CGST + ${localTaxLabel}`,
    };
  }

  const effectiveFallbackState = salonState || supplierState;
  const usesUtgst = Boolean(effectiveFallbackState?.isUtWithoutLegislature);
  const localTaxLabel = usesUtgst ? "UTGST" : "SGST";

  let determinationReason = `No state/GSTIN data — treated as same state (50/50 CGST + ${localTaxLabel})`;
  if (!supplierState && salonState) {
    determinationReason = `No supplier GSTIN — treated as same state (${salonState.name}: CGST + ${localTaxLabel})`;
  } else if (supplierState && !salonState) {
    determinationReason = `Salon state/GSTIN not set — treated as same state (${supplierState.name}: CGST + ${localTaxLabel})`;
  }

  return {
    supplyType: "intra_state",
    usesUtgst,
    salonGstin: cleanSalonGstin,
    salonStateCode: salonState?.code,
    salonStateName: salonState?.name,
    supplierGstin: cleanSupplierGstin,
    supplierStateCode: supplierState?.code,
    supplierStateName: supplierState?.name,
    determinationReason,
  };
}

export interface GstItemBreakdownResult {
  taxableAmount: number;
  gstAmount: number;
  cgstPercent: number;
  cgstAmount: number;
  sgstPercent: number;
  sgstAmount: number;
  igstPercent: number;
  igstAmount: number;
  gstTaxType: "cgst_sgst" | "igst" | "none";
}

/**
 * Splits a single line item's GST into CGST+SGST (intra-state) or IGST (inter-state).
 * Free/₹0 lines or 0% GST rates always yield ₹0 across all tax components.
 */
export function computeGstItemBreakdown({
  baseUnitCost,
  gstPercent,
  effectivePurchaseCost,
  quantity,
  supplyType,
}: {
  baseUnitCost: number;
  gstPercent: number;
  effectivePurchaseCost: number;
  quantity: number;
  supplyType: "intra_state" | "inter_state";
}): GstItemBreakdownResult {
  const cleanQty = Math.max(0, quantity || 0);
  const cleanRate = Math.max(0, Math.min(100, gstPercent || 0));
  const lineTotal = round2(Math.max(0, effectivePurchaseCost || 0) * cleanQty);
  const taxableAmount = round2(Math.max(0, baseUnitCost || 0) * cleanQty);

  if (cleanQty <= 0 || lineTotal <= 0 || cleanRate <= 0) {
    return {
      taxableAmount,
      gstAmount: 0,
      cgstPercent: 0,
      cgstAmount: 0,
      sgstPercent: 0,
      sgstAmount: 0,
      igstPercent: 0,
      igstAmount: 0,
      gstTaxType: "none",
    };
  }

  const gstAmount = round2(Math.max(0, lineTotal - taxableAmount));

  if (supplyType === "inter_state") {
    return {
      taxableAmount,
      gstAmount,
      cgstPercent: 0,
      cgstAmount: 0,
      sgstPercent: 0,
      sgstAmount: 0,
      igstPercent: round2(cleanRate),
      igstAmount: gstAmount,
      gstTaxType: "igst",
    };
  }

  const halfRate = round2(cleanRate / 2);
  const cgstAmount = round2(gstAmount / 2);
  const sgstAmount = round2(gstAmount - cgstAmount);

  return {
    taxableAmount,
    gstAmount,
    cgstPercent: halfRate,
    cgstAmount,
    sgstPercent: round2(cleanRate - halfRate),
    sgstAmount,
    igstPercent: 0,
    igstAmount: 0,
    gstTaxType: "cgst_sgst",
  };
}

export function canOrderBeRefunded(order: {
  status?: string;
  paid?: number;
  amount?: number;
  refundAmount?: number;
  lineItems?: Array<{
    itemType?: string;
    quantity?: number;
    returnedQuantity?: number;
    replacedQuantity?: number;
    itemId?: string;
    name?: string;
  }>;
  returns?: Array<{
    quantity?: number;
    customerResolution?: string;
    lineItemId?: string;
    lineItemIndex?: number;
    productId?: string;
    productName?: string;
  }>;
}): boolean {
  const effectiveStatus = getOrderEffectiveStatus(order);
  if (
    effectiveStatus === "cancelled_refunded" ||
    effectiveStatus === "cancelled_converted"
  ) {
    return false;
  }
  const isCompleted =
    effectiveStatus === "completed" || effectiveStatus === "replacement_completed";
  if (!isCompleted) return false;

  const lineItems = order.lineItems || [];
  const hasProducts = lineItems.some((i) => i.itemType === "product");
  const hasServicesOrPackages = lineItems.some(
    (i) => i.itemType === "service" || i.itemType === "package"
  );

  // If order contains services or packages, it is refundable if paid > 0
  if (hasServicesOrPackages) {
    return (order.paid || 0) > 0;
  }

  // If order is purely products:
  if (hasProducts) {
    const hasRemainingProducts = lineItems.some((item, idx) => {
      if (item.itemType !== "product") return false;
      const itemReturns = (order.returns || []).filter(
        (r) =>
          (r.lineItemId && item.itemId && String(r.lineItemId) === String(item.itemId)) ||
          (typeof r.lineItemIndex === "number" && r.lineItemIndex === idx) ||
          (r.productId && item.itemId && String(r.productId) === String(item.itemId)) ||
          (r.productName && item.name && r.productName.trim().toLowerCase() === item.name.trim().toLowerCase())
      );
      const totalHandled = itemReturns.length > 0
        ? itemReturns.reduce((sum, r) => sum + (r.quantity || 0), 0)
        : (item.returnedQuantity || 0) + (item.replacedQuantity || 0);

      return (item.quantity || 1) > totalHandled;
    });

    return hasRemainingProducts;
  }

  return (order.paid || 0) > 0;
}

const LOCKED_MODIFY_STATUSES = new Set([
  "cancelled_refunded",
  "cancelled_converted",
  "replacement",
  "replacement_pending",
  "replacement_completed",
]);

/**
 * Checks whether an order is eligible for 24-hour clerical edit or void/delete.
 * Disallows modification after 24h from DB creation, or after refunds/conversions/returns/replacements.
 */
export function canOrderBeModified24h(
  order: {
    createdAt?: Date | string;
    isDeleted?: boolean;
    status?: string;
    returns?: unknown[];
    lineItems?: Array<{ returnedQuantity?: number; replacedQuantity?: number }>;
  },
  nowMs: number = Date.now(),
): { allowed: boolean; reason?: string } {
  if (order.isDeleted) {
    return { allowed: false, reason: "Order has already been deleted." };
  }
  const createdTime = order.createdAt ? new Date(order.createdAt).getTime() : 0;
  if (!createdTime || nowMs - createdTime > 24 * 60 * 60 * 1000) {
    return { allowed: false, reason: "The 24-hour modification window has expired." };
  }
  if (order.status && LOCKED_MODIFY_STATUSES.has(order.status)) {
    return {
      allowed: false,
      reason: "Refunded, converted, or replacement orders cannot be edited.",
    };
  }
  const hasReturns =
    (Array.isArray(order.returns) && order.returns.length > 0) ||
    (Array.isArray(order.lineItems) &&
      order.lineItems.some((li) => (li.returnedQuantity || 0) > 0 || (li.replacedQuantity || 0) > 0));
  if (hasReturns) {
    return {
      allowed: false,
      reason: "Orders with returned or replaced items cannot be edited.",
    };
  }
  return { allowed: true };
}

/**
 * Checks whether an order is eligible for permanent deletion within 24 hours of creation.
 * Strictly gated by the 24h window — includes refunded, returned, and replacement orders
 * so clerical mistakes can be cleanly wiped within 24h (while edits stay locked).
 */
export function canOrderBeDeleted24h(
  order: {
    createdAt?: Date | string;
    isDeleted?: boolean;
  },
  nowMs: number = Date.now(),
): { allowed: boolean; reason?: string } {
  if (order.isDeleted) {
    return { allowed: false, reason: "Order has already been deleted." };
  }
  const createdTime = order.createdAt ? new Date(order.createdAt).getTime() : 0;
  if (!createdTime || nowMs - createdTime > 24 * 60 * 60 * 1000) {
    return { allowed: false, reason: "The 24-hour delete window has expired." };
  }
  return { allowed: true };
}

/**
 * Formats a Date/ISO string as local YYYY-MM-DDTHH:mm for <input type="datetime-local"> without UTC drift.
 */
export function toLocalDateTimeInputString(dateInput: Date | string = new Date()): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return "";
  const tzOffsetMs = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffsetMs).toISOString().slice(0, 16);
}

/**
 * Returns true if the given date/datetime string resolves strictly after the current time (+ optional skew tolerance).
 */
export function isFutureTimestamp(
  dateInput: Date | string | undefined | null,
  toleranceMs: number = 0,
): boolean {
  if (!dateInput) return false;
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return false;
  return d.getTime() > Date.now() + toleranceMs;
}

export type BillRowTone = "default" | "muted" | "emerald" | "amber" | "rose";

export interface BillBreakdownRow {
  label: string;
  value: string;
  tone: BillRowTone;
  bold?: boolean;
  dividerBefore?: boolean;
  badge?: string;
}

export interface BillBreakdownResult {
  rows: BillBreakdownRow[];
  highlight: {
    label: string;
    value: string;
    tone: BillRowTone;
    boxed?: boolean;
  };
  statusNote?: {
    text: string;
    tone: "emerald" | "muted" | "amber" | "rose";
  };
}

export interface BillBreakdownInput {
  subtotal: number;
  discountAmount: number;
  discountLabel?: string;
  previousDuesAdded: number;
  extraPaid: number;
  originalBillAmount: number;
  replacementUpgrade: number;
  replacementDowngrade: number;
  returnDeduction: number;
  totalCollected: number;
  netAmountPaid: number;
  totalRefunded: number;
  settledDuesTotal: number;
  retainedByShop: number;
  netBillAmount: number;
  dueAmount: number;
  isDue: boolean;
  isRefunded: boolean;
  isConverted: boolean;
}

/**
 * Builds deduplicated accounting rows and a single primary highlighted outcome
 * for the OrderDetailsModal Bill & Settlement sidebar across all order states.
 */
export function buildOrderBillBreakdown(input: BillBreakdownInput): BillBreakdownResult {
  const {
    subtotal,
    discountAmount,
    discountLabel = "Discount",
    previousDuesAdded,
    extraPaid,
    originalBillAmount,
    replacementUpgrade,
    replacementDowngrade,
    returnDeduction,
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
  } = input;

  const rows: BillBreakdownRow[] = [];
  const baseBill = Math.max(0, originalBillAmount - replacementUpgrade);
  const hasBaseAdjustments = discountAmount > 0 || previousDuesAdded > 0 || extraPaid > 0;
  const hasPostAdjustments =
    replacementUpgrade > 0 || replacementDowngrade > 0 || returnDeduction > 0;

  const pushBaseRows = (includeBaseBill: boolean) => {
    if (hasBaseAdjustments) {
      rows.push({ label: "Items Subtotal", value: formatRupee(subtotal), tone: "muted" });
      if (discountAmount > 0) {
        rows.push({ label: discountLabel, value: `- ${formatRupee(discountAmount)}`, tone: "emerald" });
      }
      if (previousDuesAdded > 0) {
        rows.push({ label: "Previous Dues Added", value: `+${formatRupee(previousDuesAdded)}`, tone: "amber" });
      }
      if (extraPaid > 0) {
        rows.push({ label: "Extra Paid", value: `+${formatRupee(extraPaid)}`, tone: "amber" });
      }
      if (includeBaseBill) {
        rows.push({
          label: "Total Bill",
          value: formatRupee(baseBill),
          tone: "default",
          bold: true,
          dividerBefore: true,
        });
      }
    } else if (includeBaseBill) {
      rows.push({
        label: hasPostAdjustments ? "Original Bill" : "Total Bill",
        value: formatRupee(baseBill),
        tone: "muted",
      });
    }
  };

  const pushPostAdjustmentRows = () => {
    if (replacementUpgrade > 0) {
      rows.push({ label: "Replacement Upgrade", value: `+${formatRupee(replacementUpgrade)}`, tone: "default" });
    }
    if (returnDeduction > 0) {
      rows.push({ label: "Returned Items", value: `- ${formatRupee(returnDeduction)}`, tone: "rose" });
    }
    if (replacementDowngrade > 0) {
      rows.push({
        label: "Replacement Downgrade",
        value: `- ${formatRupee(replacementDowngrade)}`,
        tone: "rose",
      });
    }
  };

  if (isRefunded) {
    pushBaseRows(true);
    if (totalCollected !== baseBill) {
      rows.push({ label: "Amount Collected", value: formatRupee(totalCollected), tone: "muted" });
    }
    if (replacementUpgrade > 0) {
      rows.push({ label: "Replacement Upgrade", value: `+${formatRupee(replacementUpgrade)}`, tone: "default" });
    }
    if (returnDeduction > 0 && Math.abs(totalRefunded - returnDeduction) < 0.01) {
      rows.push({ label: "Returned & Refunded", value: `- ${formatRupee(totalRefunded)}`, tone: "rose" });
    } else {
      if (returnDeduction > 0) {
        rows.push({ label: "Returned Items", value: `- ${formatRupee(returnDeduction)}`, tone: "rose" });
      }
      if (totalRefunded > 0) {
        rows.push({ label: "Refund Issued", value: `- ${formatRupee(totalRefunded)}`, tone: "rose" });
      }
    }

    if (settledDuesTotal > 0 && retainedByShop > 0) {
      rows.push({ label: "Applied to Previous Dues", value: formatRupee(settledDuesTotal), tone: "amber" });
      return {
        rows,
        highlight: {
          label: "Retained Charge / Fee",
          value: `+${formatRupee(retainedByShop)}`,
          tone: "emerald",
          boxed: true,
        },
      };
    }
    if (settledDuesTotal > 0) {
      return {
        rows,
        highlight: {
          label: "Settled on Previous Dues",
          value: formatRupee(settledDuesTotal),
          tone: "amber",
          boxed: true,
        },
      };
    }
    if (retainedByShop > 0) {
      return {
        rows,
        highlight: {
          label: "Retained Charge / Fee",
          value: `+${formatRupee(retainedByShop)}`,
          tone: "emerald",
          boxed: true,
        },
      };
    }
    return {
      rows,
      highlight: { label: "Net Retained", value: formatRupee(0), tone: "rose" },
      statusNote: {
        text: totalRefunded > 0 ? "Refunded in full" : "Cancelled • ₹0 collected",
        tone: "muted",
      },
    };
  }

  if (isConverted) {
    if (hasBaseAdjustments || originalBillAmount !== netAmountPaid) {
      pushBaseRows(true);
    }
    return {
      rows,
      highlight: {
        label: "Converted Amount",
        value: formatRupee(netAmountPaid),
        tone: "default",
      },
      statusNote: { text: "Order cancelled & converted", tone: "muted" },
    };
  }

  if (isDue) {
    const hasPaymentDeduction = netAmountPaid > 0;
    pushBaseRows(hasPostAdjustments || hasPaymentDeduction);
    pushPostAdjustmentRows();
    if (hasPostAdjustments && hasPaymentDeduction) {
      rows.push({
        label: "Net Bill",
        value: formatRupee(netBillAmount),
        tone: "default",
        bold: true,
        dividerBefore: true,
      });
    }
    if (hasPaymentDeduction) {
      rows.push({ label: "Amount Paid", value: `- ${formatRupee(netAmountPaid)}`, tone: "emerald" });
    }
    return {
      rows,
      highlight: {
        label: "Balance Due",
        value: formatRupee(dueAmount),
        tone: "rose",
      },
      statusNote: hasPaymentDeduction ? undefined : { text: "No payment recorded yet", tone: "muted" },
    };
  }

  // Fully settled (completed / advance_paid with 0 due / replacement)
  pushBaseRows(hasPostAdjustments);
  pushPostAdjustmentRows();
  if (netAmountPaid > 0 && Math.abs(netAmountPaid - netBillAmount) >= 1) {
    rows.push({ label: "Amount Paid", value: formatRupee(netAmountPaid), tone: "emerald" });
  }
  return {
    rows,
    highlight: {
      label: hasPostAdjustments ? "Net Bill" : "Total Bill",
      value: formatRupee(netBillAmount),
      tone: "default",
    },
    statusNote: { text: "Settled in full", tone: "emerald" },
  };
}

export interface PurchaseBillBreakdownInput {
  itemsTotalCost: number;
  totalAmount: number;
  initialAmountPaid: number;
  initialPaymentMode?: string;
  settlementPayments: Array<{ amount: number; paymentMode?: string }>;
  creditApplied: number;
  oldDuesPaid: number;
  dueDeductions: number;
  dueAmount: number;
  isAdvancePendingDelivery: boolean;
  amountPaidTotal: number;
}

/**
 * Builds deduplicated accounting rows and a single primary highlighted outcome
 * for PurchaseBillDetailsModal, mirroring buildOrderBillBreakdown.
 */
export function buildPurchaseBillBreakdown(
  input: PurchaseBillBreakdownInput,
): BillBreakdownResult {
  const {
    itemsTotalCost,
    totalAmount,
    initialAmountPaid,
    initialPaymentMode,
    settlementPayments,
    creditApplied,
    oldDuesPaid,
    dueDeductions,
    dueAmount,
    isAdvancePendingDelivery,
    amountPaidTotal,
  } = input;

  const rows: BillBreakdownRow[] = [];
  const netBillAmount = Math.max(0, round2(totalAmount - dueDeductions));
  const priceDiff = round2(totalAmount - itemsTotalCost);
  const discountAmount = priceDiff < -0.009 ? Math.abs(priceDiff) : 0;
  const extraChargeAmount = priceDiff > 0.009 ? priceDiff : 0;
  const hasBaseAdjustments = discountAmount > 0 || extraChargeAmount > 0;
  const hasPostAdjustments = dueDeductions > 0;

  const pushBaseRows = (includeTotalBill: boolean) => {
    if (hasBaseAdjustments) {
      rows.push({
        label: "Products Subtotal",
        value: formatRupee(itemsTotalCost),
        tone: "muted",
      });
      if (discountAmount > 0) {
        rows.push({
          label: "Discount",
          value: `- ${formatRupee(discountAmount)}`,
          tone: "emerald",
        });
      }
      if (extraChargeAmount > 0) {
        rows.push({
          label: "Extra Charge",
          value: `+${formatRupee(extraChargeAmount)}`,
          tone: "amber",
        });
      }
      if (includeTotalBill) {
        rows.push({
          label: hasPostAdjustments ? "Original Bill" : "Total Bill",
          value: formatRupee(totalAmount),
          tone: "default",
          bold: true,
          dividerBefore: true,
        });
      }
    } else if (includeTotalBill) {
      rows.push({
        label: hasPostAdjustments ? "Original Bill" : "Total Bill",
        value: formatRupee(totalAmount),
        tone: "muted",
      });
    }
  };

  const pushPostDeductions = () => {
    if (dueDeductions > 0) {
      rows.push({
        label: "Returns (Due Deducted)",
        value: `- ${formatRupee(dueDeductions)}`,
        tone: "rose",
      });
    }
  };

  const cleanModeBadge = (mode?: string) =>
    mode && mode !== "credit" && mode !== "reduce_due"
      ? mode.toUpperCase()
      : undefined;

  if (isAdvancePendingDelivery) {
    if (totalAmount <= 0) {
      if (amountPaidTotal > 0) {
        rows.push({
          label: "Advance Paid",
          value: formatRupee(amountPaidTotal),
          badge: cleanModeBadge(initialPaymentMode),
          tone: "emerald",
        });
      }
      if (creditApplied > 0) {
        rows.push({
          label: "Supplier Credit Applied",
          value: formatRupee(creditApplied),
          tone: "emerald",
        });
      }
      return {
        rows,
        highlight: {
          label: "Order Total",
          value: "Price TBD",
          tone: "amber",
        },
        statusNote: {
          text: "Awaiting delivery — final pricing entered on arrival",
          tone: "muted",
        },
      };
    }

    pushBaseRows(true);
    if (initialAmountPaid > 0) {
      rows.push({
        label: "Advance Paid",
        value: `- ${formatRupee(initialAmountPaid)}`,
        badge: cleanModeBadge(initialPaymentMode),
        tone: "emerald",
      });
    }
    if (creditApplied > 0) {
      rows.push({
        label: "Supplier Credit Applied",
        value: `- ${formatRupee(creditApplied)}`,
        tone: "emerald",
      });
    }
    return {
      rows,
      highlight: {
        label: "Balance on Delivery",
        value: formatRupee(dueAmount),
        tone: dueAmount > 0 ? "amber" : "emerald",
      },
      statusNote: {
        text:
          dueAmount <= 0
            ? "Advance covers estimate — finalize on delivery"
            : "Awaiting stock delivery",
        tone: "muted",
      },
    };
  }

  if (dueAmount > 0) {
    const hasPaymentDeduction =
      initialAmountPaid > 0 || creditApplied > 0 || settlementPayments.length > 0;
    pushBaseRows(hasPostAdjustments || hasPaymentDeduction);
    pushPostDeductions();
    if (hasPostAdjustments && hasPaymentDeduction) {
      rows.push({
        label: "Net Bill",
        value: formatRupee(netBillAmount),
        tone: "default",
        bold: true,
        dividerBefore: true,
      });
    }
    if (initialAmountPaid > 0) {
      rows.push({
        label:
          settlementPayments.length > 0 ? "Advance / Initial Paid" : "Amount Paid",
        value: `- ${formatRupee(initialAmountPaid)}`,
        badge: cleanModeBadge(initialPaymentMode),
        tone: "emerald",
      });
    }
    if (creditApplied > 0) {
      rows.push({
        label: "Supplier Credit Applied",
        value: `- ${formatRupee(creditApplied)}`,
        tone: "emerald",
      });
    }
    for (const sp of settlementPayments) {
      rows.push({
        label: "Settlement Paid",
        value: `- ${formatRupee(sp.amount)}`,
        badge: cleanModeBadge(sp.paymentMode),
        tone: "emerald",
      });
    }
    return {
      rows,
      highlight: {
        label: "Balance Due",
        value: formatRupee(dueAmount),
        tone: "rose",
      },
      statusNote: hasPaymentDeduction
        ? undefined
        : { text: "No payment recorded yet", tone: "muted" },
    };
  }

  // Fully settled
  pushBaseRows(hasPostAdjustments);
  pushPostDeductions();

  const hasSplitSettlement = settlementPayments.length > 0 || creditApplied > 0;
  if (hasSplitSettlement) {
    if (initialAmountPaid > 0) {
      rows.push({
        label:
          settlementPayments.length > 0 ? "Advance / Initial Paid" : "Amount Paid",
        value: formatRupee(initialAmountPaid),
        badge: cleanModeBadge(initialPaymentMode),
        tone: "emerald",
      });
    }
    if (creditApplied > 0) {
      rows.push({
        label: "Supplier Credit Applied",
        value: formatRupee(creditApplied),
        tone: "emerald",
      });
    }
    for (const sp of settlementPayments) {
      rows.push({
        label: "Settlement Paid",
        value: formatRupee(sp.amount),
        badge: cleanModeBadge(sp.paymentMode),
        tone: "emerald",
      });
    }
  }

  const overpaidCredit = Math.max(
    0,
    round2(amountPaidTotal + creditApplied - netBillAmount),
  );
  if (overpaidCredit >= 0.01) {
    rows.push({
      label: "Excess Advance -> Supplier Credit",
      value: `+${formatRupee(overpaidCredit)}`,
      tone: "emerald",
    });
  }
  if (oldDuesPaid > 0) {
    rows.push({
      label: "Past Dues Paid Alongside",
      value: `+${formatRupee(oldDuesPaid)}`,
      tone: "amber",
    });
  }

  const singleMode =
    !hasSplitSettlement ? cleanModeBadge(initialPaymentMode) : undefined;

  return {
    rows,
    highlight: {
      label: hasPostAdjustments ? "Net Bill" : "Total Bill",
      value: formatRupee(netBillAmount),
      tone: "default",
    },
    statusNote: {
      text: singleMode ? `Settled in full (${singleMode})` : "Settled in full",
      tone: "emerald",
    },
  };
}

/**
 * Identifies synthetic settlement entries written onto a previous due order when
 * it was settled via another order's bill (revenue is already recorded on the settling order).
 */
export function isCrossOrderSettlementPayment(p?: { notes?: string } | null): boolean {
  return Boolean(p?.notes && /^Cleared via Order\b/i.test(p.notes));
}

export function serializeClearedDues(
  clearedDues?: Array<{ orderNumber?: string; id?: string; amount?: number }> | null,
): Array<{ id: string; amount: number }> | undefined {
  if (!Array.isArray(clearedDues) || clearedDues.length === 0) return undefined;
  return clearedDues.map((cd) => ({ id: cd.orderNumber || cd.id || "", amount: cd.amount || 0 }));
}

/**
 * Computes optimistic updated `paid` & `status` for a prior due order when cleared or reverted.
 */
export function applyClearedDueOrderUpdate<
  T extends { amount?: number; paid?: number; status: any; advanceAmount?: number; scheduledFor?: string; latestActivityAt?: string },
>(
  o: T,
  opts: { settleAmount?: number; revertAmount?: number },
): T {
  const total = o.amount || 0;
  if (opts.settleAmount !== undefined) {
    const nextPaid = Math.min(total, (o.paid || 0) + opts.settleAmount);
    return {
      ...o,
      paid: nextPaid,
      status: nextPaid >= total ? "completed" : o.status,
      latestActivityAt: new Date().toISOString(),
    };
  }
  const restoredPaid = Math.max(0, (o.paid || 0) - (opts.revertAmount || 0));
  return {
    ...o,
    paid: restoredPaid,
    status:
      restoredPaid >= total
        ? "completed"
        : o.advanceAmount || o.scheduledFor
          ? "advance_paid"
          : "created",
  };
}

/**
 * Computes net cash/digital collection recorded today for an order doc,
 * subtracting ONLY same-day refunds (where purchase day and refund day are both today).
 * Cross-day refunds leave purchase-day income untouched and log an expense on the refund day instead.
 */
export function computeOrderTodayPaid(o: {
  createdAt?: Date | string;
  orderDate?: Date | string;
  amountPaid?: number;
  status?: string;
  payments?: Array<{ amount?: number; type?: string; recordedAt?: Date | string; notes?: string }>;
  refundDetails?: { refundAmount?: number; refundedAt?: Date | string };
  returns?: Array<{
    cashRefund?: number;
    refundMode?: string;
    customerResolution?: string;
    refundAmount?: number;
    isSameDayReturn?: boolean;
    returnedAt?: Date | string;
  }>;
}): number {
  const effectiveOrderDate = o.orderDate || o.createdAt;
  const todayKey = getISTDateKey(new Date());
  const purchaseDayKey = getISTDateKey(effectiveOrderDate);
  const isPurchasedToday = Boolean(todayKey && purchaseDayKey && todayKey === purchaseDayKey);

  let rawTodayPaid = 0;
  if (o.payments && Array.isArray(o.payments) && o.payments.length > 0) {
    rawTodayPaid = o.payments
      .filter((p) => {
        if (!p.recordedAt || !checkIsToday(p.recordedAt)) return false;
        if (isCrossOrderSettlementPayment(p)) return false;
        return p.type !== "refund" && (p.amount || 0) > 0;
      })
      .reduce((sum, p) => sum + (typeof p.amount === "number" && !isNaN(p.amount) ? p.amount : 0), 0);
  } else {
    rawTodayPaid =
      isPurchasedToday && typeof o.amountPaid === "number" && !isNaN(o.amountPaid)
        ? o.amountPaid
        : 0;
  }

  // Only deduct refunds occurring today when purchase day is ALSO today (same-day rule).
  if (!isPurchasedToday) {
    return Math.max(0, rawTodayPaid);
  }

  const refundPayments =
    o.payments && Array.isArray(o.payments)
      ? o.payments.filter((p) => p.type === "refund" && (p.amount || 0) < 0)
      : [];

  let todaySameDayRefunds = 0;
  if (refundPayments.length > 0) {
    todaySameDayRefunds = refundPayments
      .filter((p) => p.recordedAt && getISTDateKey(p.recordedAt) === todayKey)
      .reduce((sum, p) => sum + Math.abs(p.amount || 0), 0);
  } else if (o.status === "cancelled_refunded" && o.refundDetails?.refundedAt && getISTDateKey(o.refundDetails.refundedAt) === todayKey) {
    todaySameDayRefunds = o.refundDetails.refundAmount ?? o.amountPaid ?? 0;
  } else if (o.returns && Array.isArray(o.returns)) {
    todaySameDayRefunds = o.returns
      .filter((r) => r.returnedAt && getISTDateKey(r.returnedAt) === todayKey)
      .reduce(
        (sum, r) =>
          sum +
          (r.cashRefund ??
            (r.refundMode !== "reduce_due" && r.customerResolution === "refund" ? r.refundAmount || 0 : 0)),
        0,
      );
  }

  return Math.max(0, rawTodayPaid - todaySameDayRefunds);
}

/**
 * Resolves unified product stock and in-use unit count from either a lean MongoDB document
 * (where Mongoose virtuals like sellStock/useStock are absent) or a hydrated document/legacy shape.
 */
export function resolveProductStock(p: any): { stock: number; inUse: number } {
  if (!p) return { stock: 0, inUse: 0 };
  const rawStock = p.stock;
  const legacyTotal = (p.sellStock || 0) + (p.useStock || 0);
  const stock =
    typeof rawStock === "number" && rawStock > 0
      ? rawStock
      : legacyTotal > 0
        ? legacyTotal
        : typeof rawStock === "number"
          ? rawStock
          : 0;
  const inUse =
    typeof p.inUseUnitsCount === "number"
      ? p.inUseUnitsCount
      : p.useStock || 0;
  return { stock, inUse };
}

export interface InventoryValuationSummary {
  activeSkuCount: number;
  totalSealedUnits: number;
  totalPurchaseValue: number;
  totalRetailValue: number;
  potentialMarginValue: number;
}

/**
 * Computes live inventory valuation using each product's effective landed purchaseCost
 * across sealed stock (working capital tied up in owned products).
 */
export function computeInventoryValuation(products: any[]): InventoryValuationSummary {
  let activeSkuCount = 0;
  let totalSealedUnits = 0;
  let purchaseSum = 0;
  let retailSum = 0;

  for (const p of products || []) {
    if (!p || p.isActive === false) continue;
    activeSkuCount += 1;

    const sealed =
      typeof p.stock === "number"
        ? p.stock
        : typeof p.sell === "number"
          ? p.sell
          : resolveProductStock(p).stock;
    const cleanSealed = Math.max(0, Number(sealed) || 0);
    const purchaseCost = Math.max(0, Number(p.purchaseCost) || 0);
    const sellPrice = Math.max(0, Number(p.expectedSellPrice ?? p.price) || 0);

    totalSealedUnits += cleanSealed;
    purchaseSum += cleanSealed * purchaseCost;
    retailSum += cleanSealed * sellPrice;
  }

  const totalPurchaseValue = round2(purchaseSum);
  const totalRetailValue = round2(retailSum);

  return {
    activeSkuCount,
    totalSealedUnits,
    totalPurchaseValue,
    totalRetailValue,
    potentialMarginValue: round2(Math.max(0, totalRetailValue - totalPurchaseValue)),
  };
}

/**
 * Formats remaining rate-limit cooldown seconds (e.g., "14m 59s" or "45s").
 */
export function formatCooldownTimer(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins <= 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

/**
 * Executes a clean shop logout by clearing local role state and navigating directly
 * to the server logout endpoint so /dashboard never re-renders unauthenticated.
 */
export function performShopSignOut(): void {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem("galla_role_session");
  try {
    const bc = new BroadcastChannel("galla_role_channel");
    bc.postMessage({ type: "ROLE_LOGOUT" });
    bc.close();
  } catch {}
  window.location.assign("/api/auth/logout");
}

export function forceRedirectToLogin(reason: "password_changed=1" | "suspended=1"): void {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem("galla_role_session");
  window.location.assign(`/login?${reason}`);
}

/**
 * Escapes special RegExp characters in user-supplied search strings (prevents ReDoS).
 */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Formats a Date/ISO timestamp cleanly in IST for user-facing time-range messages.
 */
export function formatISTDateTimeLabel(dateInput: Date | string | undefined | null): string {
  if (!dateInput) return "";
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

/**
 * Validates that a selected refund/return timestamp falls within [purchaseDate, now].
 * Compares full epoch time (date + hour + minute) so same-day times before purchase
 * and times past current time are rejected.
 */
export function validateBoundedRefundTimestamp(
  chosenInput: Date | string | undefined | null,
  purchaseInput: Date | string | undefined | null,
  options?: { futureToleranceMs?: number; nowMs?: number }
): { valid: boolean; reason?: string; clampedDate?: Date } {
  if (!chosenInput) {
    return { valid: false, reason: "Please select a valid date & time." };
  }
  const chosen = typeof chosenInput === "string" ? new Date(chosenInput) : chosenInput;
  if (isNaN(chosen.getTime())) {
    return { valid: false, reason: "Invalid date & time." };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const futureTol = options?.futureToleranceMs ?? 0;
  if (chosen.getTime() > nowMs + futureTol) {
    return {
      valid: false,
      reason: "Refund date & time cannot be after current date & time.",
    };
  }

  if (purchaseInput) {
    const purchase = typeof purchaseInput === "string" ? new Date(purchaseInput) : purchaseInput;
    if (!isNaN(purchase.getTime())) {
      const purchaseMs = purchase.getTime();
      const purchaseMinuteFloor = Math.floor(purchaseMs / 60_000) * 60_000;
      if (chosen.getTime() < purchaseMinuteFloor) {
        return {
          valid: false,
          reason: `Refund date & time must be after purchase time (${formatISTDateTimeLabel(purchase)}).`,
        };
      }
      // If user selected the exact purchase minute (e.g. 14:30 when purchase was 14:30:25),
      // clamp to purchaseMs..nowMs so DB refund timestamp is never earlier than purchaseDate.
      const clampedMs = Math.min(nowMs, Math.max(chosen.getTime(), purchaseMs));
      return { valid: true, clampedDate: new Date(clampedMs) };
    }
  }

  return { valid: true, clampedDate: chosen };
}

/**
 * Handles 401 responses from role-gated API routes by notifying DashboardClient
 * to prompt for PIN unlock (or re-login) instead of surfacing console errors.
 */
export async function handleUnauthorizedResponse(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  let errorMsg = "";
  try {
    const errJson = await res.clone().json();
    errorMsg = typeof errJson?.error === "string" ? errJson.error : "";
  } catch {}
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("galla:role-unauthorized", { detail: { error: errorMsg } })
    );
  }
  return true;
}

/**
 * Computes exact IST (+05:30) start and end Date bounds for the current day.
 */
export function getTodayISTBounds(): { start: Date; end: Date } {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(Date.now() + istOffsetMs);
  const yyyy = nowIst.getUTCFullYear();
  const mm = String(nowIst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(nowIst.getUTCDate()).padStart(2, "0");
  return {
    start: new Date(`${yyyy}-${mm}-${dd}T00:00:00.000+05:30`),
    end: new Date(`${yyyy}-${mm}-${dd}T23:59:59.999+05:30`),
  };
}

