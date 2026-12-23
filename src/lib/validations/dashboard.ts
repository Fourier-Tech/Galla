import { z } from "zod";

const orderSelectedUnitSchema = z.object({
  productId: z.string(),
  productName: z.string().optional(),
  unitNumber: z.number(),
  unitId: z.string().optional(),
  staffName: z.string().optional(),
  serviceId: z.string().optional(),
  serviceName: z.string().optional(),
});

const orderLineItemInputSchema = z.object({
  itemId: z.string(),
  itemType: z.enum(["service", "package", "product"]),
  name: z.string(),
  originalUnitPrice: z.number().optional(),
  unitPrice: z.number(),
  quantity: z.number().default(1),
  discount: z.number().optional(),
  finalPrice: z.number(),
  staffName: z.string().optional(),
  packageDetails: z
    .object({
      templateId: z.string().optional(),
      isCustomized: z.boolean().optional(),
      components: z
        .array(
          z.object({
            serviceId: z.string().optional(),
            name: z.string(),
            componentPrice: z.number().optional(),
            staffName: z.string().optional(),
          })
        )
        .optional(),
    })
    .optional(),
  selectedUnits: z.array(orderSelectedUnitSchema).optional(),
});

export const createOrderSchema = z.object({
  customerName: z.string().min(1, "Customer name is required").trim(),
  customerPhone: z.string().optional(),
  customerAddress: z.string().optional(),
  orderDate: z.string().optional(),
  orderType: z.enum(["Product sale", "Service booking", "Package sale"]),
  totalAmount: z.number().min(0, "Total amount cannot be negative"),
  paidAmount: z.number().min(0, "Paid amount cannot be negative"),
  status: z.enum([
    "completed",
    "advance_paid",
    "cancelled_refunded",
    "cancelled_converted",
    "created",
  ]),
  subtotal: z.number().optional(),
  discountType: z.enum(["flat", "percentage"]).optional(),
  discountValue: z.number().optional(),
  discountAmount: z.number().optional(),
  paymentMode: z.enum(["cash", "upi", "card"]).default("cash"),
  bookingDate: z.string().optional(),
  bookingTime: z.string().optional(),
  lineItems: z.array(orderLineItemInputSchema).optional(),
  clearedDueOrderIds: z.array(z.string()).optional(),
  clearedDueAmount: z.number().optional(),
  allowSellStockUsage: z.boolean().optional(),
  allowUseStockUsage: z.boolean().optional(),
  notes: z.string().optional(),
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const completeOrderSchema = z.object({
  orderId: z.string().min(1, "Order ID is required"),
  remainingAmount: z.number().min(0, "Remaining amount cannot be negative").optional(),
  paymentMode: z.enum(["cash", "upi", "card"]).default("cash"),
  allowSellStockUsage: z.boolean().optional(),
  allowUseStockUsage: z.boolean().optional(),
  notes: z.string().optional(),
  settlementType: z.enum(["complete", "pending_due"]).optional(),
  dueDate: z.string().optional(),
  dueTime: z.string().optional(),
  completionDateTime: z.string().optional(),
  lineItemFulfillments: z
    .array(
      z.object({
        lineItemIndex: z.number().int().min(0),
        staffName: z.string().optional(),
        packageStaffAssignments: z.record(z.string(), z.string()).optional(),
        selectedUnits: z.array(orderSelectedUnitSchema).optional(),
      })
    )
    .optional(),
});

export type CompleteOrderInput = z.infer<typeof completeOrderSchema>;

export const rescheduleOrderSchema = z.object({
  orderId: z.string().min(1, "Order ID is required"),
  newDate: z.string().min(1, "New booking date is required"),
  newTime: z.string().optional(),
});

export type RescheduleOrderInput = z.infer<typeof rescheduleOrderSchema>;

export const refundOrderSchema = z.object({
  orderId: z.string().min(1, "Order ID is required"),
  refundAmount: z.number().positive("Refund amount must be greater than 0"),
  refundMode: z.enum(["cash", "upi", "card"]).default("cash"),
  refundDate: z.string().optional(),
  refundReason: z.string().optional(),
});

export type RefundOrderInput = z.infer<typeof refundOrderSchema>;

export const deleteOrderSchema = z.object({
  orderId: z.string().min(1, "Order ID is required"),
  reason: z.string().optional(),
});

export type DeleteOrderInput = z.infer<typeof deleteOrderSchema>;

export const editOrderSchema = z.object({
  orderId: z.string().min(1, "Order ID is required"),
  customerName: z.string().min(1, "Customer name is required").trim(),
  customerPhone: z.string().optional(),
  customerAddress: z.string().optional(),
  orderDate: z.string().optional(),
  totalAmount: z.number().min(0, "Total amount cannot be negative"),
  paidAmount: z.number().min(0, "Paid amount cannot be negative"),
  status: z.enum(["completed", "created", "advance_paid"]).optional(),
  paymentMode: z.enum(["cash", "upi", "card"]).default("cash"),
  subtotal: z.number().optional(),
  discountType: z.enum(["flat", "percentage"]).optional(),
  discountValue: z.number().optional(),
  discountAmount: z.number().optional(),
  bookingDate: z.string().optional(),
  bookingTime: z.string().optional(),
  notes: z.string().optional(),
  editReason: z.string().optional(),
  clearedDueOrderIds: z.array(z.string()).optional(),
  clearedDueAmount: z.number().optional(),
  allowSellStockUsage: z.boolean().optional(),
  lineItems: z
    .array(orderLineItemInputSchema)
    .min(1, "Order must have at least one line item"),
});

export type EditOrderInput = z.infer<typeof editOrderSchema>;

export const createExpenseSchema = z.object({
  desc: z.string().min(1, "Description is required").trim(),
  amount: z.number().positive("Amount must be greater than 0"),
  category: z.enum(["Day-to-day", "Salary", "Rent", "Inventory purchase", "Refund"]),
  paymentMode: z.enum(["cash", "upi", "card"]).default("cash"),
  notes: z.string().optional(),
});

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const transferStockSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  quantity: z.number().int("Quantity must be an integer").min(1, "Quantity must be at least 1").default(1),
  direction: z.enum(["sell_to_use", "use_to_sell"]).default("sell_to_use"),
});

export type TransferStockInput = z.infer<typeof transferStockSchema>;

export const consumeUseStockSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  quantity: z.number().int("Quantity must be an integer").min(1, "Quantity must be at least 1").default(1),
  reason: z.enum(["service", "finished", "damaged", "other"]).default("service"),
  notes: z.string().optional(),
});

export type ConsumeUseStockInput = z.infer<typeof consumeUseStockSchema>;

export const purchaseOrderItemInputSchema = z.object({
  productId: z.string().optional(),
  isNewProduct: z.boolean().optional(),
  productName: z.string().min(1, "Product name is required").trim(),
  category: z.string().optional(),
  hsnCode: z.string().trim().max(12, "HSN code cannot exceed 12 characters").optional(),
  quantity: z.number().int().min(0, "Quantity cannot be negative").default(0).optional(),
  quantityForSell: z.number().int().min(0, "Quantity for sell cannot be negative").default(0),
  quantityForUse: z.number().int().min(0, "Quantity for use cannot be negative").default(0),
  purchaseCost: z.number().min(0, "Purchase cost cannot be negative"),
  basePurchaseCost: z.number().min(0).optional(),
  gstPercent: z.number().min(0).max(100).default(0).optional(),
  gstIncluded: z.boolean().default(false).optional(),
  expectedSellPrice: z.number().min(0, "Sell price cannot be negative"),
  isReplacement: z.boolean().optional(),
  originalPoId: z.string().optional(),
});

export const createPurchaseOrderSchema = z.object({
  supplierId: z.string().optional(),
  supplierName: z.string().min(1, "Supplier name is required").trim(),
  supplierPhone: z.string().optional(),
  supplierCompany: z.string().optional(),
  supplierGstin: z.string().trim().optional(),
  items: z.array(purchaseOrderItemInputSchema).min(1, "At least one item is required in a purchase order"),
  paymentMode: z.enum(["cash", "upi", "card", "bank_transfer", "credit"]).default("cash"),
  amountPaid: z.number().min(0, "Paid amount cannot be negative").optional(),
  customTotalAmount: z.number().min(0, "Total amount cannot be negative").optional(),
  ledgerAdjustment: z.number().optional(),
  creditUsed: z.number().min(0).optional(),
  oldDuesPaid: z.number().min(0).optional(),
  settlementMode: z.enum(["completed", "pending", "advance"]).optional().default("completed"),
  dueDate: z.string().optional(),
  expectedDeliveryDate: z.string().optional(),
  deliveryTime: z.string().optional(),
  dealerInvoiceNumber: z.string().optional(),
  invoiceDate: z.string().optional(),
  notes: z.string().optional(),
});

export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;

export const completeAdvancePurchaseOrderSchema = createPurchaseOrderSchema.extend({
  purchaseOrderId: z.string().min(1, "Purchase order ID is required"),
  supplierName: z.string().trim().optional(),
  settlementMode: z.enum(["completed", "pending"]).default("completed"),
});

export type CompleteAdvancePurchaseOrderInput = z.infer<
  typeof completeAdvancePurchaseOrderSchema
>;

export const recordPurchaseOrderPaymentSchema = z.object({
  purchaseOrderId: z.string().min(1, "Purchase order ID is required"),
  amount: z.number().min(0, "Payment amount cannot be negative"),
  creditUsed: z.number().min(0).optional(),
  paymentMode: z.enum(["cash", "upi", "card", "bank_transfer"]).default("cash"),
  notes: z.string().optional(),
});

export type RecordPurchaseOrderPaymentInput = z.infer<typeof recordPurchaseOrderPaymentSchema>;

export const reschedulePurchaseOrderSchema = z.object({
  purchaseOrderId: z.string().min(1, "Purchase order ID is required"),
  expectedDeliveryDate: z.string().optional(),
  deliveryTime: z.string().optional(),
  dueDate: z.string().optional(),
});

export type ReschedulePurchaseOrderInput = z.infer<typeof reschedulePurchaseOrderSchema>;


export const createProductSchema = z.object({
  name: z.string().min(1, "Product name is required").trim(),
  category: z.string().min(1, "Category is required").trim().default("General"),
  price: z.number().min(0, "Retail sell price cannot be negative"),
  purchaseCost: z.number().min(0, "Purchase cost cannot be negative").default(0),
  stock: z.number().int("Stock must be an integer").min(0, "Stock cannot be negative").default(0).optional(),
  sellStock: z.number().int("Sell stock must be an integer").min(0, "Sell stock cannot be negative").default(0).optional(),
  useStock: z.number().int("Use stock must be an integer").min(0, "Use stock cannot be negative").default(0).optional(),
  lowStockThreshold: z.number().int().min(0).default(0),
  barcode: z.string().optional(),
  hsnCode: z.string().trim().max(12, "HSN code cannot exceed 12 characters").optional(),
  description: z.string().optional(),
  expiryDate: z.string().optional().nullable(),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = z.object({
  id: z.string().min(1, "Product ID is required"),
  name: z.string().min(1, "Product name is required").trim(),
  category: z.string().min(1, "Category is required").trim().default("General"),
  price: z.number().min(0, "Retail sell price cannot be negative"),
  purchaseCost: z.number().min(0, "Purchase cost cannot be negative").default(0),
  lowStockThreshold: z.number().int().min(0).default(0),
  barcode: z.string().optional(),
  hsnCode: z.string().trim().max(12, "HSN code cannot exceed 12 characters").optional(),
  description: z.string().optional(),
  expiryDate: z.string().optional().nullable(),
});

export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const deleteProductSchema = z.object({
  id: z.string().min(1, "Product ID is required"),
  reactivate: z.boolean().optional(),
});

export type DeleteProductInput = z.infer<typeof deleteProductSchema>;

export const updateSalonProfileSchema = z.object({
  name: z.string().min(1, "Salon name is required").trim(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  address: z.string().optional(),
  gstin: z.string().trim().max(15, "GSTIN cannot exceed 15 characters").optional(),
  stateCode: z.string().trim().max(2).optional(),
  profileImageUrl: z.string().optional(),
  ownerName: z.string().optional(),
});

export type UpdateSalonProfileInput = z.infer<typeof updateSalonProfileSchema>;

export const serviceProductItemSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  name: z.string().min(1, "Product name is required"),
  quantity: z.number().int().min(1, "Quantity must be at least 1").default(1),
  unitCost: z.number().min(0).optional(),
  usageType: z.enum(["one_time", "partial"]).default("one_time"),
});

export type ServiceProductItemInput = z.infer<typeof serviceProductItemSchema>;

export const createServiceSchema = z.object({
  name: z.string().min(1, "Service name is required").trim(),
  category: z.string().min(1, "Category is required").trim().default("General"),
  price: z.number().min(0, "Price cannot be negative"),
  description: z.string().optional(),
  products: z.array(serviceProductItemSchema).optional(),
});

export type CreateServiceInput = z.infer<typeof createServiceSchema>;

export const updateServiceSchema = z.object({
  id: z.string().min(1, "Service ID is required"),
  name: z.string().min(1, "Service name is required").trim(),
  category: z.string().min(1, "Category is required").trim().default("General"),
  price: z.number().min(0, "Price cannot be negative"),
  description: z.string().optional(),
  isActive: z.boolean().optional(),
  products: z.array(serviceProductItemSchema).optional(),
});

export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;

export const packageServiceItemSchema = z.object({
  serviceId: z.string().min(1, "Service ID is required"),
  name: z.string().min(1, "Service name is required"),
  componentPrice: z.number().min(0),
});

export const packageProductItemSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
  name: z.string().min(1, "Product name is required"),
  quantity: z.number().int().min(1, "Quantity must be at least 1").default(1),
  componentPrice: z.number().min(0),
});

export const createPackageSchema = z.object({
  name: z.string().min(1, "Package name is required").trim(),
  description: z.string().optional(),
  pricingType: z.enum(["fixed", "sum_of_items"]).default("fixed"),
  packagePrice: z.number().min(0, "Package price cannot be negative"),
  services: z.array(packageServiceItemSchema).default([]),
  products: z.array(packageProductItemSchema).default([]),
});

export type CreatePackageInput = z.infer<typeof createPackageSchema>;

export const updatePackageSchema = z.object({
  id: z.string().min(1, "Package ID is required"),
  name: z.string().min(1, "Package name is required").trim(),
  description: z.string().optional(),
  pricingType: z.enum(["fixed", "sum_of_items"]).default("fixed"),
  packagePrice: z.number().min(0, "Package price cannot be negative"),
  services: z.array(packageServiceItemSchema).default([]),
  products: z.array(packageProductItemSchema).default([]),
  isActive: z.boolean().optional(),
});

export type UpdatePackageInput = z.infer<typeof updatePackageSchema>;

export const createSupplierSchema = z.object({
  name: z.string().trim().min(1, "Supplier name is required"),
  companyName: z.string().optional(),
  phone: z.string().trim().min(1, "Phone number is required"),
  email: z.string().email("Invalid email address").optional().or(z.literal("")),
  address: z.string().optional(),
  gstin: z.string().optional(),
  notes: z.string().optional(),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;

export const updateSupplierSchema = z.object({
  id: z.string().min(1, "Supplier ID is required"),
  name: z.string().trim().min(1, "Supplier name is required"),
  companyName: z.string().optional(),
  phone: z.string().trim().min(1, "Phone number is required"),
  email: z.string().email("Invalid email address").optional().or(z.literal("")),
  address: z.string().optional(),
  gstin: z.string().optional(),
  notes: z.string().optional(),
  isActive: z.boolean().optional(),
});

export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;


export const createCustomerSchema = z.object({
  name: z.string().trim().min(1, "Customer name is required"),
  phone: z.string().trim().min(1, "Phone number is required"),
  email: z.string().email("Invalid email address").optional().or(z.literal("")),
  gender: z.enum(["female", "male", "other"]).optional(),
  address: z.string().optional(),
  notes: z.string().optional(),
  isFavorite: z.boolean().optional(),
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = createCustomerSchema.extend({
  id: z.string().optional(),
  originalPhone: z.string().optional(),
});

export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;

export const toggleCustomerFavoriteSchema = z
  .object({
    id: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    isFavorite: z.boolean(),
  })
  .refine((data) => Boolean(data.id || data.phone), {
    message: "Customer ID or phone number is required",
  });

export type ToggleCustomerFavoriteInput = z.infer<typeof toggleCustomerFavoriteSchema>;

const offerImageUrlSchema = z
  .string()
  .trim()
  .url("Poster URL must be valid")
  .refine((u) => u.startsWith("https://res.cloudinary.com/"), {
    message: "Poster URL must be hosted on Cloudinary",
  });

export const whatsappBroadcastSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("start"),
      campaignType: z.enum(["offer", "festival"]).optional().default("offer"),
      festivalGreeting: z
        .string()
        .trim()
        .max(120, "Festival greeting cannot exceed 120 characters")
        .optional()
        .default(""),
      offerText: z
        .string()
        .trim()
        .max(900, "Message cannot exceed 900 characters")
        .optional()
        .default(""),
      imageUrl: offerImageUrlSchema.nullable().optional(),
      imagePublicId: z.string().trim().max(200).nullable().optional(),
      targetCount: z.number().int().min(1).max(10_000),
    })
    .superRefine((d, ctx) => {
      if (d.campaignType === "festival") {
        if (d.festivalGreeting.trim().length < 2) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "Enter a festival greeting (e.g. Happy Diwali)",
            path: ["festivalGreeting"],
          });
        }
      } else if (d.offerText.trim().length < 3) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Message must be at least 3 characters",
          path: ["offerText"],
        });
      }
    }),
  z.object({
    action: z.literal("chunk"),
    campaignId: z.string().trim().min(1, "Campaign ID is required"),
    audienceType: z.enum(["customers", "students"]).optional().default("customers"),
    customerIds: z
      .array(z.string().trim().min(1))
      .min(1, "At least 1 customer is required")
      .max(50, "Each batch is capped at 50 customers"),
  }),
  z.object({
    action: z.literal("finish"),
    campaignId: z.string().trim().min(1, "Campaign ID is required"),
    halted: z.boolean().optional().default(false),
    haltReason: z.string().trim().max(300).nullable().optional(),
  }),
]);

export const openProductUnitSchema = z.object({
  productId: z.string().min(1, "Product ID is required"),
});

export type OpenProductUnitInput = z.infer<typeof openProductUnitSchema>;

export const markProductUnitEmptySchema = z.object({
  unitId: z.string().min(1, "Unit ID is required"),
});

export type MarkProductUnitEmptyInput = z.infer<typeof markProductUnitEmptySchema>;
