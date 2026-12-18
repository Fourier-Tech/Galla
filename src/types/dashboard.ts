export type OrderStatus =
  | "completed"
  | "fulfilled"
  | "advance_paid"
  | "cancelled_refunded"
  | "cancelled_converted"
  | "created"
  | "replacement"
  | "replacement_pending"
  | "replacement_completed";

export type OrderType = "Product sale" | "Service booking" | "Package sale";

export type DashboardPaymentMode = "cash" | "upi" | "card" | "split";
export type DashboardRefundMode = "cash" | "upi" | "card";

export interface DashboardOrderLineItem {
  name: string;
  itemType: "product" | "service" | "package";
  itemId?: string;
  originalUnitPrice?: number;
  unitPrice: number;
  quantity: number;
  discount?: number;
  finalPrice: number;
  fulfilled?: boolean;
  staffName?: string;
  selectedUnits?: {
    productId: string;
    productName?: string;
    unitNumber: number;
    unitId?: string;
    staffName?: string;
    serviceId?: string;
    serviceName?: string;
  }[];
  packageDetails?: {
    isCustomized?: boolean;
    components?: {
      name: string;
      componentPrice: number;
      staffName?: string;
      serviceId?: string;
    }[];
  };
  returnedQuantity?: number;
  replacedQuantity?: number;
  returnCondition?: "restocked" | "defective_dealer_claim";
}

export interface DashboardOrderPayment {
  amount: number;
  mode: DashboardPaymentMode;
  recordedAt: string;
  recordedBy?: string;
  type?: "advance" | "settlement" | "full_payment" | "refund" | string;
  notes?: string;
}

export interface DashboardOrderReturn {
  returnNumber: string;
  lineItemId?: string;
  lineItemIndex: number;
  productId?: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  refundAmount: number;
  dueDeduction?: number;
  cashRefund?: number;
  returnCondition: "restocked" | "defective_dealer_claim";
  customerResolution: "refund" | "replacement";
  refundMode?: "cash" | "upi" | "card" | "reduce_due";
  supplierClaim?: {
    poId: string;
    purchaseOrderNumber?: string;
    supplierName?: string;
    refundMode: "reduce_due" | "replacement_pending";
  };
  customerReplacementId?: string;
  expectedPickupDate?: string;
  restockLocation?: "sellStock" | "useStock";
  isSameDayReturn?: boolean;
  replacementProductId?: string;
  replacementProductName?: string;
  replacementProductPrice?: number;
  priceDifference?: number;
  priceDifferencePaymentMode?: "cash" | "upi" | "card";
  notes?: string;
  recordedBy?: "owner" | "staff" | string;
  returnedAt: string;
}

export interface DashboardOrder {
  id: string;
  customer: string;
  type: OrderType;
  itemsSummary?: string;
  amount: number;
  paid: number;
  todayPaid?: number;
  status: OrderStatus;
  time: string;
  lastUpdatedTime?: string;
  isToday?: boolean;
  isLast24Hours?: boolean;
  createdAt?: string;
  completedAt?: string;
  refundedAt?: string;
  latestActivityAt?: string;
  refundAmount?: number;
  refundReason?: string;
  paymentMode?: DashboardPaymentMode;
  refundMode?: DashboardRefundMode;
  advanceAmount?: number;
  advancePaymentMode?: DashboardPaymentMode;
  scheduledFor?: string;
  scheduledTime?: string;
  customerPhone?: string;
  customerAddress?: string;
  orderDate?: string;
  subtotal?: number;
  discountType?: "flat" | "percentage";
  discountValue?: number;
  discountAmount?: number;
  notes?: string;
  lineItems?: DashboardOrderLineItem[];
  payments?: DashboardOrderPayment[];
  returns?: DashboardOrderReturn[];
  recordedBy?: "owner" | "staff";
  isDeleted?: boolean;
  canEditOrDelete?: boolean;
  billToken?: string;
  clearedDues?: {
    id: string;
    amount: number;
  }[];
}

export interface DashboardProductUnitRecord {
  id: string;
  unitNumber: number;
  status?: "open" | "closed" | "defective";
  openedAt: string;
  closedAt?: string;
  purchaseCost: number;
  customerCount: number;
  attributedRevenue?: number;
  attributedOneTimeCost?: number;
  notes?: string;
}

export type DashboardOpenUnit = DashboardProductUnitRecord;

export interface DashboardProduct {
  id: number | string;
  name: string;
  category?: string;
  stock?: number;
  inUse?: number;
  sell: number;
  use: number;
  openUnits?: DashboardOpenUnit[];
  defectiveStock: number;
  price: number;
  purchaseCost?: number;
  lowStockThreshold?: number;
  description?: string;
  barcode?: string;
  hsnCode?: string;
  expiryDate?: string;
  expiryNotifiedAt?: string;
  isActive?: boolean;
}

export interface DashboardCustomer {
  id?: string;
  phone: string;
  name: string;
  email?: string;
  gender?: "female" | "male" | "other";
  address?: string;
  notes?: string;
  visits: number;
  lastVisit: string;
  lastVisitRaw?: string;
  totalSpent?: number;
  outstandingDue?: number;
  isFavorite?: boolean;
  createdAt?: string;
}

export interface DashboardExpense {
  id?: string;
  expenseNumber?: string;
  desc: string;
  amount: number;
  category: "Inventory purchase" | "Day-to-day" | "Salary" | "Rent" | "Refund";
  time: string;
  isToday?: boolean;
  isSameDay?: boolean;
  notes?: string;
  createdAt?: string;
  paymentMode?: string;
  recipient?: string;
  recordedBy?: string;
  linkedPurchaseOrderId?: string;
  linkedOrderId?: string;
}

export interface DashboardSalonProfile {
  id: string;
  tenantCode?: string;
  name: string;
  slug: string;
  email: string;
  phone: string;
  address: string;
  gstin?: string;
  stateCode?: string;
  profileImageUrl?: string;
  profileImagePublicId?: string;
  googleReviewUrl?: string;
  status: string;
  currency: string;
  ownerName: string;
}

export interface DashboardServiceProductItem {
  productId: string;
  name: string;
  quantity: number;
  unitCost?: number;
  usageType?: "one_time" | "partial";
}

export interface DashboardService {
  id: string;
  name: string;
  category: string;
  price: number;
  description?: string;
  isActive: boolean;
  products?: DashboardServiceProductItem[];
}

export interface DashboardPackageServiceItem {
  serviceId: string;
  name: string;
  componentPrice: number;
}

export interface DashboardPackageProductItem {
  productId: string;
  name: string;
  quantity: number;
  componentPrice: number;
}

export interface DashboardPackage {
  id: string;
  name: string;
  description?: string;
  pricingType: "fixed" | "sum_of_items";
  packagePrice: number;
  services: DashboardPackageServiceItem[];
  products: DashboardPackageProductItem[];
  isActive: boolean;
}

export type TabId =
  | "overview"
  | "orders"
  | "services"
  | "inventory"
  | "suppliers"
  | "customers"
  | "expenses"
  | "analytics"
  | "profile";

export type UserRole = "owner" | "staff" | "admin";

export interface DashboardPurchaseOrderItem {
  productId: string;
  productName: string;
  hsnCode?: string;
  quantityForSell: number;
  quantityForUse: number;
  purchaseCost: number;
  basePurchaseCost?: number;
  gstPercent?: number;
  gstIncluded?: boolean;
  taxableAmount?: number;
  gstAmount?: number;
  cgstPercent?: number;
  cgstAmount?: number;
  sgstPercent?: number;
  sgstAmount?: number;
  igstPercent?: number;
  igstAmount?: number;
  gstTaxType?: "cgst_sgst" | "igst" | "none";
  expectedSellPrice: number;
  itemTotalCost: number;
  returnedQuantity?: number;
  replacedQuantity?: number;
  isReplacement?: boolean;
  originalPoId?: string;
}

export interface DashboardPurchaseOrderPayment {
  amount: number;
  paymentMode:
    | "cash"
    | "upi"
    | "card"
    | "bank_transfer"
    | "reduce_due"
    | "refund"
    | "replacement_pending"
    | "cash_refund"
    | "upi_refund"
    | string;
  notes?: string;
  recordedBy?: "owner" | "staff";
  type?: "initial" | "settlement" | "full_payment" | string;
  recordedAt?: string;
}

export interface DashboardPurchaseOrderReturn {
  returnNumber: string;
  productId: string;
  productName: string;
  quantity: number;
  stockType: "sell" | "use" | "defective" | "mixed";
  unitCost: number;
  totalRefundAmount: number;
  refundMode:
    | "reduce_due"
    | "replacement_pending"
    | "cash"
    | "upi"
    | "card"
    | "bank_transfer";
  amountDeductedFromDue: number;
  replacementStatus?: "pending" | "fulfilled";
  notes?: string;
  recordedBy?: "owner" | "staff";
  returnedAt?: string;
}

export interface DashboardCustomerReplacement {
  id: string;
  orderId: string;
  orderNumber: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  productId: string;
  productName: string;
  totalQuantity: number;
  handedQuantity: number;
  pendingQuantity: number;
  expectedDate: string;
  status: "pending_dealer" | "arrived_call_client" | "completed" | "cancelled";
  notes?: string;
  recordedBy?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardPurchaseOrderGstBreakdown {
  supplyType: "intra_state" | "inter_state";
  usesUtgst?: boolean;
  salonGstin?: string;
  salonStateCode?: string;
  salonStateName?: string;
  supplierGstin?: string;
  supplierStateCode?: string;
  supplierStateName?: string;
  determinationReason?: string;
  totalTaxableAmount: number;
  totalCgstAmount: number;
  totalSgstAmount: number;
  totalIgstAmount: number;
  totalGstAmount: number;
}

export interface DashboardPurchaseOrder {
  id: string;
  purchaseOrderNumber: string;
  supplierId: string;
  supplierName: string;
  supplierPhone?: string;
  supplierCompany?: string;
  supplierGstin?: string;
  itemsCount: number;
  items?: DashboardPurchaseOrderItem[];
  payments?: DashboardPurchaseOrderPayment[];
  returns?: DashboardPurchaseOrderReturn[];
  gstBreakdown?: DashboardPurchaseOrderGstBreakdown;
  totalAmount: number;
  amountPaid: number;
  ledgerAdjustment?: number;
  amountPending: number;
  paymentMode: "cash" | "upi" | "card" | "bank_transfer" | "credit";
  paymentStatus: "paid" | "partial" | "unpaid";
  invoiceDate: string;
  dueDate?: string;
  expectedDeliveryDate?: string;
  deliveryTime?: string;
  settlementMode?: "completed" | "pending" | "advance";
  stockAllocated?: boolean;
  dealerInvoiceNumber?: string;
  notes?: string;
  recordedBy?: "owner" | "staff" | string;
  createdAt: string;
  updatedAt?: string;
  lastUpdatedTime?: string;
}

export interface DashboardSupplier {
  id: string;
  name: string;
  companyName?: string;
  phone: string;
  email?: string;
  address?: string;
  gstin?: string;
  notes?: string;
  totalPurchases: number;
  totalPaid: number;
  totalPending: number;
  totalCredit?: number;
  isActive: boolean;
}

export interface DashboardWhatsappOffersConfig {
  featureEnabled: boolean;
  wabaConnected: boolean;
  displayPhoneNumber?: string;
  supportsImage?: boolean;
  supportsFestival?: boolean;
  supportsFestivalImage?: boolean;
}
