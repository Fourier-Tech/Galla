import mongoose, { Document, Model, Schema, Types } from "mongoose";
import { formatCustomerName, formatPhoneNumber } from "@/lib/utils";

export type OrderStatus =
  | "created"
  | "advance_paid"
  | "fulfilled"
  | "completed"
  | "cancelled_refunded"
  | "cancelled_converted"
  | "replacement"
  | "replacement_pending"
  | "replacement_completed";

export type OrderType = "product_sale" | "service_booking" | "package_sale" | "mixed";
export type PaymentMode = "cash" | "upi" | "card" | "split";

export interface IOrderPackageComponent {
  serviceId: Types.ObjectId;
  name: string;
  componentPrice: number;
  staffName?: string;
}

export interface IOrderSelectedUnit {
  productId: Types.ObjectId;
  productName?: string;
  unitNumber: number;
  unitId?: Types.ObjectId;
  staffName?: string;
  serviceId?: Types.ObjectId;
  serviceName?: string;
}

export interface IOrderLineItem {
  _id?: Types.ObjectId;
  itemType: "product" | "service" | "package";
  itemId: Types.ObjectId;
  name: string;
  unitPrice: number;
  quantity: number;
  discount: number;
  finalPrice: number;
  fulfilled: boolean;
  purchaseCost?: number;
  staffName?: string;
  packageDetails?: {
    templateId?: Types.ObjectId;
    isCustomized: boolean;
    components: IOrderPackageComponent[];
  };
  selectedUnits?: IOrderSelectedUnit[];
  returnedQuantity?: number;
  replacedQuantity?: number;
  returnCondition?: "restocked" | "defective_dealer_claim";
}

export interface IOrderPayment {
  amount: number;
  mode: "cash" | "upi" | "card";
  transactionRef?: string;
  recordedAt: Date;
  recordedBy: "owner" | "staff";
  type?: "advance" | "settlement" | "full_payment" | "refund" | "partial_payment" | string;
  notes?: string;
}

export interface IOrderRefund {
  refundAmount: number;
  refundMode: "cash" | "upi" | "card";
  refundReason?: string;
  refundedAt: Date;
  refundedBy: "owner" | "staff";
}

export interface IOrderConversion {
  convertedToOrderId?: Types.ObjectId;
  convertedFromOrderId?: Types.ObjectId;
  transferredAmount: number;
  conversionReason?: string;
  convertedAt: Date;
}

export interface IOrderItemReturn {
  returnNumber: string;
  lineItemId?: Types.ObjectId;
  lineItemIndex: number;
  productId?: Types.ObjectId;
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
  customerReplacementId?: Types.ObjectId;
  expectedPickupDate?: Date;
  restockLocation?: "sellStock" | "useStock";
  isSameDayReturn?: boolean;
  replacementProductId?: Types.ObjectId;
  replacementProductName?: string;
  replacementProductPrice?: number;
  priceDifference?: number;
  priceDifferencePaymentMode?: "cash" | "upi" | "card";
  notes?: string;
  recordedBy: "owner" | "staff";
  returnedAt: Date;
}

export interface IOrderEditHistory {
  editedAt: Date;
  editedBy: "owner" | "staff";
  reason?: string;
  previousSnapshot: {
    totalAmount: number;
    amountPaid: number;
    amountPending: number;
    subtotal: number;
    discountAmount: number;
    lineItemsCount: number;
    customerName?: string;
  };
}

export interface IOrder extends Document {
  tenantId: Types.ObjectId;
  orderNumber: string;
  customerId?: Types.ObjectId;
  customerSnapshot?: {
    name: string;
    phone: string;
    address?: string;
  };
  orderType: OrderType;
  status: OrderStatus;
  lineItems: IOrderLineItem[];
  subtotal: number;
  discountType: "flat" | "percentage";
  discountValue: number;
  discountAmount: number;
  totalAmount: number;
  amountPaid: number;
  amountPending: number;
  paymentMode: PaymentMode;
  payments: IOrderPayment[];
  returns?: IOrderItemReturn[];
  refundDetails?: IOrderRefund;
  clearedDues?: {
    orderId: Types.ObjectId;
    orderNumber: string;
    amount: number;
    previousStatus?: string;
  }[];
  conversionDetails?: IOrderConversion;
  notes?: string;
  orderDate?: Date;
  scheduledFor?: Date;
  scheduledTime?: string;
  recordedBy: "owner" | "staff";
  completedAt?: Date;
  isDeleted?: boolean;
  deletedAt?: Date;
  deletedBy?: "owner" | "staff";
  deleteReason?: string;
  editHistory?: IOrderEditHistory[];
  createdAt: Date;
  updatedAt: Date;
}

const OrderPackageComponentSchema = new Schema<IOrderPackageComponent>(
  {
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: "Service",
      required: true,
    },
    name: {
      type: String,
      required: true,
    },
    componentPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    staffName: {
      type: String,
      trim: true,
    },
  },
  { _id: false }
);

const OrderLineItemSchema = new Schema<IOrderLineItem>(
  {
    itemType: {
      type: String,
      enum: ["product", "service", "package"],
      required: true,
    },
    itemId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
      validate: {
        validator: Number.isInteger,
        message: "Quantity must be an integer",
      },
    },
    discount: {
      type: Number,
      min: 0,
      default: 0,
    },
    finalPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    fulfilled: {
      type: Boolean,
      default: true,
    },
    purchaseCost: {
      type: Number,
      min: 0,
      default: 0,
    },
    staffName: {
      type: String,
      trim: true,
    },
    packageDetails: {
      templateId: {
        type: Schema.Types.ObjectId,
        ref: "PackageTemplate",
      },
      isCustomized: {
        type: Boolean,
        default: false,
      },
      components: [OrderPackageComponentSchema],
    },
    selectedUnits: [
      {
        productId: {
          type: Schema.Types.ObjectId,
          ref: "Product",
          required: true,
        },
        productName: {
          type: String,
          trim: true,
        },
        unitNumber: {
          type: Number,
          required: true,
        },
        unitId: {
          type: Schema.Types.ObjectId,
          ref: "ProductUnit",
        },
        staffName: {
          type: String,
          trim: true,
        },
        serviceId: {
          type: Schema.Types.ObjectId,
          ref: "Service",
        },
        serviceName: {
          type: String,
          trim: true,
        },
        _id: false,
      },
    ],
    returnedQuantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    replacedQuantity: {
      type: Number,
      min: 0,
      default: 0,
    },
    returnCondition: {
      type: String,
      enum: ["restocked", "defective_dealer_claim"],
    },
  },
  { _id: true }
);

const OrderPaymentSchema = new Schema<IOrderPayment>(
  {
    amount: {
      type: Number,
      required: true,
    },
    mode: {
      type: String,
      enum: ["cash", "upi", "card"],
      required: true,
    },
    transactionRef: {
      type: String,
      trim: true,
    },
    recordedAt: {
      type: Date,
      default: Date.now,
    },
    recordedBy: {
      type: String,
      enum: ["owner", "staff"],
      required: true,
    },
    type: {
      type: String,
      enum: ["advance", "settlement", "full_payment", "refund", "partial_payment", "other"],
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  { _id: true }
);

const OrderItemReturnSchema = new Schema<IOrderItemReturn>(
  {
    returnNumber: { type: String, required: true },
    lineItemId: { type: Schema.Types.ObjectId },
    lineItemIndex: { type: Number, required: true },
    productId: { type: Schema.Types.ObjectId, ref: "Product" },
    productName: { type: String, required: true },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    refundAmount: { type: Number, required: true, min: 0 },
    dueDeduction: { type: Number, min: 0, default: 0 },
    cashRefund: { type: Number, min: 0, default: 0 },
    returnCondition: {
      type: String,
      enum: ["restocked", "defective_dealer_claim"],
      required: true,
    },
    customerResolution: {
      type: String,
      enum: ["refund", "replacement"],
      required: true,
    },
    refundMode: {
      type: String,
      enum: ["cash", "upi", "card", "reduce_due"],
    },
    supplierClaim: {
      _id: false,
      poId: { type: String },
      purchaseOrderNumber: { type: String },
      supplierName: { type: String },
      refundMode: {
        type: String,
        enum: ["reduce_due", "replacement_pending"],
      },
    },
    customerReplacementId: { type: Schema.Types.ObjectId, ref: "CustomerReplacement" },
    expectedPickupDate: { type: Date },
    restockLocation: { type: String, enum: ["sellStock", "useStock"] },
    isSameDayReturn: { type: Boolean },
    replacementProductId: { type: Schema.Types.ObjectId, ref: "Product" },
    replacementProductName: { type: String },
    replacementProductPrice: { type: Number },
    priceDifference: { type: Number, default: 0 },
    priceDifferencePaymentMode: { type: String, enum: ["cash", "upi", "card"] },
    notes: { type: String, trim: true },
    recordedBy: { type: String, enum: ["owner", "staff"], default: "staff" },
    returnedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const OrderSchema = new Schema<IOrder>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "Tenant",
      required: [true, "Tenant ID is strictly required"],
      index: true,
      immutable: true,
    },
    orderNumber: {
      type: String,
      required: true,
      trim: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      index: true,
    },
    customerSnapshot: {
      name: {
        type: String,
        trim: true,
        set: (val: string) => formatCustomerName(val),
      },
      phone: {
        type: String,
        trim: true,
        set: (val?: string) => (val?.trim() ? formatPhoneNumber(val) || val.trim() : ""),
      },
      address: { type: String, trim: true },
    },
    orderType: {
      type: String,
      enum: ["product_sale", "service_booking", "package_sale", "mixed"],
      default: "service_booking",
    },
    status: {
      type: String,
      enum: [
        "created",
        "advance_paid",
        "fulfilled",
        "completed",
        "cancelled_refunded",
        "cancelled_converted",
        "replacement",
        "replacement_pending",
        "replacement_completed",
      ],
      default: "created",
      index: true,
    },
    lineItems: {
      type: [OrderLineItemSchema],
      required: true,
      validate: {
        validator: (items: IOrderLineItem[]) => items.length > 0,
        message: "Order must contain at least one line item",
      },
    },
    subtotal: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    discountType: {
      type: String,
      enum: ["flat", "percentage"],
      default: "flat",
    },
    discountValue: {
      type: Number,
      min: 0,
      default: 0,
    },
    discountAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    totalAmount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    amountPaid: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    amountPending: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    paymentMode: {
      type: String,
      enum: ["cash", "upi", "card", "split"],
      default: "cash",
    },
    payments: {
      type: [OrderPaymentSchema],
      default: [],
    },
    returns: {
      type: [OrderItemReturnSchema],
      default: [],
    },
    refundDetails: {
      refundAmount: { type: Number, min: 0 },
      refundMode: { type: String, enum: ["cash", "upi", "card"] },
      refundReason: { type: String, trim: true },
      refundedAt: { type: Date },
      refundedBy: { type: String, enum: ["owner", "staff"] },
    },
    conversionDetails: {
      convertedToOrderId: { type: Schema.Types.ObjectId, ref: "Order" },
      convertedFromOrderId: { type: Schema.Types.ObjectId, ref: "Order" },
      transferredAmount: { type: Number, min: 0 },
      conversionReason: { type: String, trim: true },
      convertedAt: { type: Date },
    },
    notes: {
      type: String,
      trim: true,
    },
    orderDate: {
      type: Date,
      default: Date.now,
      index: true,
    },
    scheduledFor: {
      type: Date,
      index: true,
    },
    scheduledTime: {
      type: String,
      trim: true,
    },
    recordedBy: {
      type: String,
      enum: ["owner", "staff"],
      default: "staff",
    },
    completedAt: {
      type: Date,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedAt: {
      type: Date,
    },
    deletedBy: {
      type: String,
      enum: ["owner", "staff"],
    },
    deleteReason: {
      type: String,
      trim: true,
    },
    clearedDues: {
      type: [
        new Schema(
          {
            orderId: { type: Schema.Types.ObjectId, ref: "Order" },
            orderNumber: { type: String },
            amount: { type: Number },
            previousStatus: { type: String },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    editHistory: {
      type: [
        {
          editedAt: { type: Date, default: Date.now },
          editedBy: { type: String, enum: ["owner", "staff"] },
          reason: { type: String, trim: true },
          previousSnapshot: {
            totalAmount: { type: Number },
            amountPaid: { type: Number },
            amountPending: { type: Number },
            subtotal: { type: Number },
            discountAmount: { type: Number },
            lineItemsCount: { type: Number },
            customerName: { type: String },
          },
        },
      ],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

// Compound tenant indexes
OrderSchema.index({ tenantId: 1, orderNumber: 1 }, { unique: true });
OrderSchema.index({ tenantId: 1, isDeleted: 1, createdAt: -1 });
OrderSchema.index({ tenantId: 1, isDeleted: 1, updatedAt: -1, createdAt: -1 });
OrderSchema.index({ tenantId: 1, isDeleted: 1, status: 1 });
OrderSchema.index({ tenantId: 1, isDeleted: 1, status: 1, scheduledFor: 1, createdAt: -1 });
OrderSchema.index({ tenantId: 1, createdAt: -1 });
OrderSchema.index({ tenantId: 1, orderDate: -1 });
OrderSchema.index({ tenantId: 1, status: 1 });
OrderSchema.index({ tenantId: 1, customerId: 1 });
OrderSchema.index({ tenantId: 1, customerId: 1, orderDate: -1 });
OrderSchema.index({ tenantId: 1, "customerSnapshot.phone": 1 });
OrderSchema.index({ tenantId: 1, "lineItems.itemId": 1, status: 1 });
OrderSchema.index({ tenantId: 1, "payments.recordedAt": -1 });

// Bypass Next.js HMR cache for this model to apply schema updates immediately
if (process.env.NODE_ENV !== "production") {
  delete mongoose.models.Order;
}

export const Order: Model<IOrder> =
  mongoose.models.Order || mongoose.model<IOrder>("Order", OrderSchema);

export default Order;
