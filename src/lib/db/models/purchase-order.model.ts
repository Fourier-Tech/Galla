import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { formatPhoneNumber } from "@/lib/utils";

export interface IPurchaseOrderItem {
  productId: Types.ObjectId;
  productName: string;
  hsnCode?: string;
  quantity?: number;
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
}

export interface IPurchaseOrderPayment {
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
  recordedAt?: Date;
}

export interface IPurchaseOrder extends Document {
  tenantId: Types.ObjectId;
  purchaseOrderNumber: string;
  supplierId: Types.ObjectId;
  supplierSnapshot: {
    name: string;
    phone: string;
    companyName?: string;
    gstin?: string;
  };
  items: IPurchaseOrderItem[];
  payments?: IPurchaseOrderPayment[];
  returns?: IPurchaseOrderReturn[];
  gstBreakdown?: {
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
  };
  totalAmount: number;
  amountPaid: number;
  ledgerAdjustment?: number;
  amountPending: number;
  paymentMode: "cash" | "upi" | "card" | "bank_transfer" | "credit";
  paymentStatus: "paid" | "partial" | "unpaid";
  settlementMode?: "completed" | "pending" | "advance";
  stockAllocated?: boolean;
  dueDate?: Date;
  expectedDeliveryDate?: Date;
  deliveryTime?: string;
  invoiceDate: Date;
  dealerInvoiceNumber?: string;
  notes?: string;
  recordedBy: "owner" | "staff";
  createdAt: Date;
  updatedAt: Date;
}

const PurchaseOrderPaymentSchema = new Schema<IPurchaseOrderPayment>(
  {
    amount: { type: Number, required: true },
    paymentMode: {
      type: String,
      enum: [
        "cash",
        "upi",
        "card",
        "bank_transfer",
        "reduce_due",
        "refund",
        "replacement_pending",
        "cash_refund",
        "upi_refund",
        "credit",
      ],
      required: true,
    },
    notes: { type: String, trim: true },
    recordedBy: { type: String, enum: ["owner", "staff"], default: "owner" },
    type: { type: String, default: "settlement" },
    recordedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const PurchaseOrderItemSchema = new Schema<IPurchaseOrderItem>(
  {
    productId: {
      type: Schema.Types.ObjectId,
      ref: "Product",
      required: true,
    },
    productName: {
      type: String,
      required: true,
    },
    hsnCode: {
      type: String,
      trim: true,
      uppercase: true,
    },
    quantity: {
      type: Number,
      required: false,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "Quantity must be an integer piece count",
      },
    },
    quantityForSell: {
      type: Number,
      required: false,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "Sell quantity must be an integer piece count",
      },
    },
    quantityForUse: {
      type: Number,
      required: false,
      min: 0,
      default: 0,
      validate: {
        validator: Number.isInteger,
        message: "Internal use quantity must be an integer piece count",
      },
    },
    purchaseCost: {
      type: Number,
      required: true,
      min: 0,
    },
    basePurchaseCost: {
      type: Number,
      min: 0,
    },
    gstPercent: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    gstIncluded: {
      type: Boolean,
      default: false,
    },
    taxableAmount: {
      type: Number,
      min: 0,
    },
    gstAmount: {
      type: Number,
      min: 0,
    },
    cgstPercent: {
      type: Number,
      min: 0,
    },
    cgstAmount: {
      type: Number,
      min: 0,
    },
    sgstPercent: {
      type: Number,
      min: 0,
    },
    sgstAmount: {
      type: Number,
      min: 0,
    },
    igstPercent: {
      type: Number,
      min: 0,
    },
    igstAmount: {
      type: Number,
      min: 0,
    },
    gstTaxType: {
      type: String,
      enum: ["cgst_sgst", "igst", "none"],
    },
    expectedSellPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    itemTotalCost: {
      type: Number,
      required: true,
      min: 0,
    },
    returnedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
    replacedQuantity: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { _id: false },
);

export interface IPurchaseOrderReturn {
  returnNumber: string;
  productId: Types.ObjectId;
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
    | "bank_transfer"
    | "credit";
  amountDeductedFromDue: number;
  replacementStatus?: "pending" | "fulfilled";
  notes?: string;
  recordedBy: "owner" | "staff";
  returnedAt: Date;
}

const PurchaseOrderReturnSchema = new Schema<IPurchaseOrderReturn>(
  {
    returnNumber: { type: String, required: true },
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    productName: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    stockType: {
      type: String,
      enum: ["sell", "use", "defective", "mixed"],
      required: true,
    },
    unitCost: { type: Number, required: true, min: 0 },
    totalRefundAmount: { type: Number, required: true, min: 0 },
    refundMode: {
      type: String,
      enum: [
        "reduce_due",
        "replacement_pending",
        "cash",
        "upi",
        "card",
        "bank_transfer",
        "credit",
      ],
      required: true,
    },
    amountDeductedFromDue: { type: Number, default: 0 },
    replacementStatus: {
      type: String,
      enum: ["pending", "fulfilled"],
    },
    notes: { type: String, trim: true },
    recordedBy: { type: String, enum: ["owner", "staff"], default: "owner" },
    returnedAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

const PurchaseOrderSchema = new Schema<IPurchaseOrder>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: [true, "Tenant ID is strictly required"],
      index: true,
      immutable: true,
    },
    purchaseOrderNumber: {
      type: String,
      required: true,
      trim: true,
    },
    supplierId: {
      type: Schema.Types.ObjectId,
      ref: "Supplier",
      required: [true, "Supplier reference is required"],
      index: true,
    },
    supplierSnapshot: {
      name: { type: String, required: true },
      phone: {
        type: String,
        required: false,
        default: "",
        set: (val?: string) => (val?.trim() ? formatPhoneNumber(val) || val.trim() : ""),
      },
      companyName: { type: String },
      gstin: { type: String, trim: true },
    },
    items: {
      type: [PurchaseOrderItemSchema],
      required: true,
      validate: {
        validator: (v: IPurchaseOrderItem[]) => v.length > 0,
        message: "Purchase order must contain at least one product line item",
      },
    },
    payments: {
      type: [PurchaseOrderPaymentSchema],
      default: [],
    },
    returns: {
      type: [PurchaseOrderReturnSchema],
      default: [],
    },
    gstBreakdown: {
      supplyType: {
        type: String,
        enum: ["intra_state", "inter_state"],
      },
      usesUtgst: { type: Boolean },
      salonGstin: { type: String, trim: true },
      salonStateCode: { type: String, trim: true },
      salonStateName: { type: String, trim: true },
      supplierGstin: { type: String, trim: true },
      supplierStateCode: { type: String, trim: true },
      supplierStateName: { type: String, trim: true },
      determinationReason: { type: String, trim: true },
      totalTaxableAmount: { type: Number, min: 0 },
      totalCgstAmount: { type: Number, min: 0 },
      totalSgstAmount: { type: Number, min: 0 },
      totalIgstAmount: { type: Number, min: 0 },
      totalGstAmount: { type: Number, min: 0 },
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
    },
    amountPaid: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    ledgerAdjustment: {
      type: Number,
      default: 0,
    },
    amountPending: {
      type: Number,
      required: true,
      default: 0,
    },
    paymentMode: {
      type: String,
      enum: ["cash", "upi", "card", "bank_transfer", "credit"],
      default: "cash",
    },
    paymentStatus: {
      type: String,
      enum: ["paid", "partial", "unpaid"],
      default: "paid",
      index: true,
    },
    settlementMode: {
      type: String,
      enum: ["completed", "pending", "advance"],
      default: "completed",
    },
    stockAllocated: {
      type: Boolean,
      default: false,
    },
    dueDate: {
      type: Date,
    },
    expectedDeliveryDate: {
      type: Date,
    },
    deliveryTime: {
      type: String,
      trim: true,
    },
    invoiceDate: {
      type: Date,
      default: Date.now,
      index: true,
    },
    dealerInvoiceNumber: {
      type: String,
      trim: true,
    },
    notes: {
      type: String,
      trim: true,
    },
    recordedBy: {
      type: String,
      enum: ["owner", "staff"],
      default: "owner",
    },
  },
  {
    timestamps: true,
  },
);

PurchaseOrderSchema.index({ tenantId: 1, invoiceDate: -1 });
PurchaseOrderSchema.index({ tenantId: 1, createdAt: -1 });
PurchaseOrderSchema.index({ tenantId: 1, invoiceDate: -1, createdAt: -1 });
PurchaseOrderSchema.index({ tenantId: 1, paymentStatus: 1, invoiceDate: 1 });
PurchaseOrderSchema.index({ tenantId: 1, supplierId: 1 });
PurchaseOrderSchema.index({ tenantId: 1, supplierId: 1, invoiceDate: -1, createdAt: -1 });
PurchaseOrderSchema.index({ tenantId: 1, "payments.recordedAt": -1 });
PurchaseOrderSchema.index({ tenantId: 1, "items.productId": 1, createdAt: -1 });
PurchaseOrderSchema.index(
  { tenantId: 1, purchaseOrderNumber: 1 },
  { unique: true, partialFilterExpression: { purchaseOrderNumber: { $type: "string" } } }
);

if (process.env.NODE_ENV === "development") {
  delete mongoose.models.PurchaseOrder;
}

export const PurchaseOrder: Model<IPurchaseOrder> =
  mongoose.models.PurchaseOrder ||
  mongoose.model<IPurchaseOrder>("PurchaseOrder", PurchaseOrderSchema);

export default PurchaseOrder;
