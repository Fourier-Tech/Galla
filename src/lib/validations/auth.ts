import { z } from "zod";

// Tier 1: Shop Account Login (Email + Password)
export const loginCredentialsSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid shop email address"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters"),
});

export type LoginCredentialsInput = z.infer<typeof loginCredentialsSchema>;

// Tier 2: Role Code / PIN Verification
export const verifyRolePinSchema = z.object({
  pin: z
    .string()
    .transform((val) => val.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^\d{6}$/, "Role PIN must be exactly 6 digits")),
});

export type VerifyRolePinInput = z.infer<typeof verifyRolePinSchema>;

// Owner: Change Role PINs
export const changeRolePinsSchema = z
  .object({
    emailPassword: z
      .string()
      .min(1, "Shop email password is required for verification"),
    newOwnerPin: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "New Owner PIN must be exactly 6 digits"))
      .optional()
      .or(z.literal("")),
    newStaffPin: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "New Staff PIN must be exactly 6 digits"))
      .optional()
      .or(z.literal("")),
    newShopPassword: z
      .string()
      .min(6, "New master shop password must be at least 6 characters")
      .optional()
      .or(z.literal("")),
  })
  .refine(
    (data) => Boolean(data.newOwnerPin || data.newStaffPin || data.newShopPassword),
    { message: "Please specify a new password or at least one new PIN to update", path: ["newShopPassword"] }
  )
  .refine(
    (data) => !(data.newOwnerPin && data.newStaffPin && data.newOwnerPin === data.newStaffPin),
    { message: "Owner PIN and Staff PIN cannot be the same", path: ["newStaffPin"] }
  );

export type ChangeRolePinsInput = z.infer<typeof changeRolePinsSchema>;

// Owner: Forgot PIN OTP Reset
export const resetPinOtpSchema = z
  .object({
    otp: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "Verification code must be exactly 6 digits")),
    newOwnerPin: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "New Owner PIN must be exactly 6 digits"))
      .optional()
      .or(z.literal("")),
    newStaffPin: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "New Staff PIN must be exactly 6 digits"))
      .optional()
      .or(z.literal("")),
  })
  .refine(
    (data) => Boolean(data.newOwnerPin || data.newStaffPin),
    { message: "Please specify at least one new PIN to reset", path: ["newOwnerPin"] }
  )
  .refine(
    (data) => !(data.newOwnerPin && data.newStaffPin && data.newOwnerPin === data.newStaffPin),
    { message: "Owner PIN and Staff PIN cannot be the same", path: ["newStaffPin"] }
  );

export type ResetPinOtpInput = z.infer<typeof resetPinOtpSchema>;

// Backward-compatible for admin provisioning & legacy access codes
export const accessCodeSchema = z.object({
  code: z
    .string()
    .transform((val) => val.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^\d{4,8}$/, "Access code must be between 4 and 8 digits")),
});

export type AccessCodeInput = z.infer<typeof accessCodeSchema>;

// HQ: Salon Provisioning Input & Email OTP Verification
export const provisionTenantSchema = z
  .object({
    name: z.string().trim().min(2, "Salon name must be at least 2 characters"),
    ownerEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please enter a valid owner email address"),
    phone: z.string().trim().optional(),
    address: z.string().trim().optional(),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .max(15, "GSTIN cannot exceed 15 characters")
      .optional(),
    googleReviewUrl: z
      .string()
      .trim()
      .max(500, "Google review link must be under 500 characters")
      .refine(
        (val) => !val || /^https?:\/\/.+/i.test(val),
        "Enter a valid review link starting with https:// or http://",
      )
      .optional()
      .or(z.literal("")),
    referredByTenantId: z.string().trim().max(40).optional().nullable(),
    currency: z.string().trim().min(1).default("INR"),
    password: z
      .string()
      .trim()
      .min(6, "Default password must be at least 6 characters")
      .optional(),
    ownerPin: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Owner PIN must be exactly 6 digits")
      .optional(),
    staffPin: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "Staff PIN must be exactly 6 digits")
      .optional(),
    planType: z.enum(["trial", "active"]),
    planKey: z.string().trim().toLowerCase().max(40).optional(),
    selectedAddonKeys: z
      .array(z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,48}$/))
      .optional()
      .default([]),
    excludedAddonKeys: z
      .array(z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,48}$/))
      .optional()
      .default([]),
    trialDays: z.number().int().min(1).optional(),
    expiresAt: z.string().trim().optional(),
    amountPaid: z.number().min(0).max(10_000_000).optional(),
    paymentMode: z
      .enum(["upi", "bank_transfer", "cash", "card", "complimentary"])
      .optional(),
    paymentNote: z.string().trim().max(300).optional(),
    enabledModules: z
      .object({
        shop: z.boolean(),
        academy: z.boolean(),
      })
      .refine((m) => m.shop || m.academy, {
        message: "Select at least one module: Salon Shop or Academy",
      })
      .optional(),
  })
  .refine(
    (data) =>
      !(data.ownerPin && data.staffPin && data.ownerPin === data.staffPin),
    {
      message: "Owner PIN and Staff PIN cannot be the same",
      path: ["staffPin"],
    },
  )
  .refine(
    (data) =>
      Boolean(data.expiresAt) ||
      Boolean(data.trialDays && data.trialDays > 0),
    {
      message: "Please specify duration in days or an expiry date",
      path: ["expiresAt"],
    },
  )
  .refine(
    (data) =>
      !(data.paymentMode === "cash" && typeof data.amountPaid === "number" && data.amountPaid >= 200_000),
    {
      message:
        "Cash payments of ₹2,00,000 or more are not allowed (Section 269ST). Use UPI, Bank Transfer, or Card.",
      path: ["paymentMode"],
    },
  );

export type ProvisionTenantValidatedInput = z.infer<typeof provisionTenantSchema>;

export const verifyProvisionOtpSchema = z.object({
  verificationToken: z.string().min(1, "Verification session missing or expired"),
  otp: z
    .string()
    .transform((val) => val.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^\d{6}$/, "Verification code must be exactly 6 digits")),
  data: provisionTenantSchema,
});

export type VerifyProvisionOtpInput = z.infer<typeof verifyProvisionOtpSchema>;

// Main Shop Password Reset via Email OTP (Login & Manage Passwords modal)
export const requestMainPasswordResetOtpSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid shop email address"),
  mode: z.enum(["login", "manage"]).default("login"),
});

export const verifyMainPasswordResetOtpSchema = z.object({
  resetToken: z.string().min(1, "Verification session expired. Please request a new OTP."),
  otp: z
    .string()
    .transform((val) => val.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^\d{6}$/, "Verification code must be exactly 6 digits")),
});

export const completeMainPasswordResetSchema = z
  .object({
    verifiedResetToken: z
      .string()
      .min(1, "Password reset session expired. Please verify OTP again."),
    newPassword: z
      .string()
      .trim()
      .min(6, "New main password must be at least 6 characters"),
    confirmPassword: z.string().trim().min(1, "Please confirm your new password"),
    newOwnerPin: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "New Owner PIN must be exactly 6 digits"))
      .optional()
      .or(z.literal("")),
    newStaffPin: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "New Staff PIN must be exactly 6 digits"))
      .optional()
      .or(z.literal("")),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New password and confirm password do not match",
    path: ["confirmPassword"],
  })
  .refine(
    (data) =>
      !(data.newOwnerPin && data.newStaffPin && data.newOwnerPin === data.newStaffPin),
    {
      message: "Owner PIN and Staff PIN cannot be the same",
      path: ["newStaffPin"],
    },
  );

export type RequestMainPasswordResetOtpInput = z.infer<
  typeof requestMainPasswordResetOtpSchema
>;
export type VerifyMainPasswordResetOtpInput = z.infer<
  typeof verifyMainPasswordResetOtpSchema
>;
export type CompleteMainPasswordResetInput = z.infer<
  typeof completeMainPasswordResetSchema
>;

// HQ SuperAdmin: Change Password (in Settings)
export const hqPasswordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .trim()
      .min(8, "New password must be at least 8 characters"),
    confirmPassword: z.string().trim().optional(),
  })
  .refine(
    (data) =>
      data.confirmPassword === undefined ||
      data.newPassword === data.confirmPassword,
    {
      message: "New password and confirmation do not match",
      path: ["confirmPassword"],
    },
  );

// HQ SuperAdmin: Forgot Password via Email OTP
export const hqRequestResetOtpSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid admin email address"),
});

export const hqVerifyResetOtpSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid admin email address"),
  otp: z
    .string()
    .transform((val) => val.replace(/\s+/g, ""))
    .pipe(z.string().regex(/^\d{6}$/, "Verification code must be exactly 6 digits")),
});

export const hqCompleteResetSchema = z
  .object({
    verifiedResetToken: z
      .string()
      .min(1, "Reset session expired. Please verify the OTP again."),
    newPassword: z
      .string()
      .trim()
      .min(8, "New password must be at least 8 characters"),
    confirmPassword: z.string().trim().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New password and confirmation do not match",
    path: ["confirmPassword"],
  });

// HQ: Salon Management Mutations
export const hqUpdateTenantSchema = z
  .object({
    tenantId: z.string().trim().min(1, "Salon ID is required"),
    name: z.string().trim().min(2, "Salon name must be at least 2 characters").optional(),
    phone: z.string().trim().optional(),
    address: z.string().trim().optional(),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .max(15, "GSTIN cannot exceed 15 characters")
      .optional(),
    googleReviewUrl: z
      .string()
      .trim()
      .max(500, "Google review link must be under 500 characters")
      .refine(
        (val) => !val || /^https?:\/\/.+/i.test(val),
        "Enter a valid review link starting with https:// or http://",
      )
      .optional()
      .or(z.literal("")),
    ownerEmail: z
      .string()
      .trim()
      .toLowerCase()
      .email("Please enter a valid owner email address")
      .optional(),
    planType: z.enum(["trial", "active"]),
    status: z.enum(["active", "suspended", "trial"]),
    expiresAt: z.string().trim().nullable().optional(),
    durationDays: z.number().int().min(1).max(3650).optional(),
    amountPaid: z.number().min(0).max(10_000_000).nullable().optional(),
    paymentMode: z
      .enum(["upi", "bank_transfer", "cash", "card", "complimentary"])
      .nullable()
      .optional(),
    paymentNote: z.string().trim().max(300).nullable().optional(),
    resetPassword: z
      .string()
      .trim()
      .min(6, "New shop password must be at least 6 characters")
      .optional()
      .or(z.literal("")),
    resetOwnerPin: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "Owner PIN must be exactly 6 digits"))
      .optional()
      .or(z.literal("")),
    enabledModules: z
      .object({
        shop: z.boolean(),
        academy: z.boolean(),
      })
      .refine((m) => m.shop || m.academy, {
        message: "Select at least one module: Salon Shop or Academy",
      })
      .optional(),
    resetStaffPin: z
      .string()
      .transform((val) => val.replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "Staff PIN must be exactly 6 digits"))
      .optional()
      .or(z.literal("")),
  })
  .refine(
    (data) =>
      !(data.resetOwnerPin && data.resetStaffPin && data.resetOwnerPin === data.resetStaffPin),
    {
      message: "Owner PIN and Staff PIN cannot be the same",
      path: ["resetStaffPin"],
    },
  );

export const hqToggleStatusSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  targetStatus: z.enum(["active", "suspended"]),
  reason: z.string().trim().max(300).optional(),
});

export const hqImpersonateSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  reason: z
    .string()
    .trim()
    .min(3, "Please state the support reason (at least 3 characters)")
    .max(300, "Support reason must be under 300 characters"),
});

// HQ: Fast Salon Recharge / Renewal
export const hqRechargeTenantSchema = z
  .object({
    tenantId: z.string().trim().min(1, "Salon ID is required"),
    planKey: z.string().trim().toLowerCase().min(1, "Plan is required"),
    expiryMode: z.enum(["extend", "from_today", "custom"]).optional().default("extend"),
    durationDays: z.number().int().min(1).max(3650).nullable().optional(),
    customExpiresAt: z.string().trim().nullable().optional(),
    selectedAddonKeys: z
      .array(z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,48}$/))
      .optional(),
    excludedAddonKeys: z
      .array(z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,48}$/))
      .optional(),
    amountPaid: z.number().min(0).max(10_000_000),
    paymentMode: z.enum(["upi", "bank_transfer", "cash", "card", "complimentary"]),
    paymentNote: z.string().trim().max(300).nullable().optional(),
    enabledModules: z
      .object({
        shop: z.boolean(),
        academy: z.boolean(),
      })
      .refine((m) => m.shop || m.academy, "At least one workspace module must be enabled")
      .optional(),
    sendEmailNotice: z.boolean().optional().default(true),
  })
  .refine(
    (data) => !(data.paymentMode === "cash" && data.amountPaid >= 200_000),
    {
      message:
        "Cash payments of ₹2,00,000 or more are not allowed (Section 269ST). Use UPI, Bank Transfer, or Card.",
      path: ["paymentMode"],
    },
  );

// HQ: Per-Tenant Feature Toggle
export const hqToggleTenantFeatureSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  featureKey: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{1,48}$/, "Invalid feature key"),
  enabled: z.boolean(),
  source: z.enum(["plan", "addon", "promo", "manual"]).default("addon"),
  priceOverrideInr: z.number().min(0).max(1_000_000).nullable().optional(),
  expiresAt: z.string().trim().nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
  recordBillingAmount: z.number().min(0).max(1_000_000).nullable().optional(),
  paymentMode: z
    .enum(["upi", "bank_transfer", "cash", "card", "complimentary"])
    .nullable()
    .optional(),
});

// HQ: Upsert Plan Catalog Tier
export const hqUpsertPlanSchema = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{1,32}$/, "Plan key must be lowercase alphanumeric/underscores"),
  name: z.string().trim().min(2, "Plan name must be at least 2 characters").max(60),
  description: z.string().trim().max(200).optional().default(""),
  tenantPlanType: z.enum(["trial", "active"]),
  durationDays: z.number().int().min(1).max(3650),
  defaultPriceInr: z.number().min(0).max(10_000_000),
  bundledFeatures: z.array(z.string().trim().toLowerCase()).optional().default([]),
  enabledModules: z
    .object({
      shop: z.boolean(),
      academy: z.boolean(),
    })
    .refine((m) => m.shop || m.academy, "At least one workspace module must be enabled")
    .optional(),
  isActive: z.boolean().optional().default(true),
});

export const hqUpdateTenantModulesSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  enabledModules: z
    .object({
      shop: z.boolean(),
      academy: z.boolean(),
    })
    .refine((m) => m.shop || m.academy, "At least one workspace module must be enabled"),
});

// HQ: Upsert Feature Add-On Registry Item
export const hqUpsertFeatureSchema = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z][a-z0-9_]{1,48}$/, "Feature key must be lowercase snake_case"),
  name: z.string().trim().min(2, "Feature name must be at least 2 characters").max(80),
  description: z.string().trim().max(240).optional().default(""),
  category: z
    .enum(["operations", "analytics", "automation", "branding", "general"])
    .optional(),
  accessType: z.enum(["core_all", "plan_bundled", "paid_addon"]).optional(),
  defaultAddonPriceInr: z.number().min(0).max(1_000_000),
  billingCycle: z
    .enum(["monthly", "yearly", "one_time", "included"])
    .default("yearly"),
  rolloutStage: z.enum(["disabled", "beta", "live"]).default("live"),
});

export const hqHardDeleteTenantSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  confirmationText: z
    .string()
    .trim()
    .min(2, "Please type the salon name or code to confirm deletion"),
});

// HQ: Subscription Payment Refund (Strictly Restricted to Policy Exceptions)
export const hqRefundEventSchema = z
  .object({
    eventId: z.string().trim().min(1, "Transaction ID is required"),
    policyExceptionType: z.enum([
      "duplicate_payment",
      "over_collection",
      "unactivated_error",
    ]),
    refundAmount: z
      .number()
      .positive("Refund amount must be greater than ₹0")
      .max(10_000_000),
    paymentMode: z.enum(["upi", "bank_transfer", "cash", "card", "complimentary"]),
    reason: z
      .string()
      .trim()
      .min(3, "Please provide a refund reason (at least 3 characters)")
      .max(300),
    planAction: z
      .enum(["keep", "rollback_days", "suspend_salon", "disable_addon"])
      .default("keep"),
    sendEmailNotice: z.boolean().optional().default(true),
  })
  .refine(
    (data) => !(data.paymentMode === "cash" && data.refundAmount >= 200_000),
    {
      message:
        "Cash refunds of ₹2,00,000 or more are not allowed (Section 269ST). Use UPI, Bank Transfer, or Card.",
      path: ["paymentMode"],
    },
  );

// HQ: Provider Legal & Billing Firm Settings
export const hqLegalSettingsSchema = z.object({
  firmName: z.string().trim().min(2, "Firm name is required").max(120),
  legalForm: z.string().trim().min(2, "Legal entity form is required").max(160),
  udyamNumber: z.string().trim().min(3, "MSME Udyam number is required").max(60),
  registeredAddress: z.string().trim().min(5, "Registered office address is required").max(400),
  authorisedPartnerName: z.string().trim().min(2, "Authorised partner name is required").max(120),
  grievanceOfficerName: z.string().trim().min(2, "Grievance officer name is required").max(120),
  jurisdictionCity: z.string().trim().min(2, "Court jurisdiction city/state is required").max(120),
  contactEmail: z.string().trim().toLowerCase().email("Valid contact email is required"),
  isGstRegistered: z.boolean().default(false),
  gstin: z.string().trim().toUpperCase().max(20).optional().default(""),
});

export const hqGenerateDocumentAuditSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  docType: z.enum(["agreement", "receipt"]),
  docRef: z.string().trim().min(1, "Document reference is required").max(60),
  eventId: z.string().trim().nullable().optional(),
  amount: z.number().min(0).max(10_000_000).nullable().optional(),
});

export const hqSaveDocumentMetaSchema = z.object({
  eventId: z.string().trim().min(1, "Transaction ID is required"),
  agreementRef: z.string().trim().max(60).optional(),
  receiptRef: z.string().trim().max(60).optional(),
  addonKeys: z.array(z.string().trim().min(1)).optional(),
  documentMeta: z.object({
    ownerName: z.string().trim().max(120).optional().default(""),
    salonName: z.string().trim().max(120).optional().default(""),
    phone: z.string().trim().max(30).optional().default(""),
    branchAddress: z.string().trim().max(300).optional().default(""),
    salonGstin: z.string().trim().toUpperCase().max(20).optional().default(""),
    effectiveDate: z.string().trim().max(20).optional().default(""),
    planName: z.string().trim().max(120).optional().default(""),
    planIncludedSummary: z.string().trim().max(600).optional().default(""),
    addonsSummary: z.string().trim().max(400).optional().default(""),
    enabledModules: z
      .object({
        shop: z.boolean(),
        academy: z.boolean(),
      })
      .nullable()
      .optional(),
    periodStart: z.string().trim().max(20).optional().default(""),
    periodEnd: z.string().trim().max(20).optional().default(""),
    amountInr: z.number().min(0).max(10_000_000).nullable().optional(),
    paymentModeLabel: z.string().trim().max(40).optional().default(""),
    transactionRef: z.string().trim().max(120).optional().default(""),
    paymentDate: z.string().trim().max(20).optional().default(""),
  }),
});

// HQ: Salon Meta WhatsApp Business Config
export const hqSaveWhatsappConfigSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  enabled: z.boolean(),
  wabaId: z.string().trim().max(80, "WABA ID is too long").default(""),
  phoneNumberId: z.string().trim().max(80, "Phone Number ID is too long").default(""),
  displayPhoneNumber: z.string().trim().max(30, "Display phone number is too long").optional().default(""),
  accessToken: z.string().trim().max(1000, "Access token is too long").optional().default(""),
  textTemplateName: z
    .string()
    .trim()
    .max(100, "Template name is too long")
    .default("salon_offer_text"),
  imageTemplateName: z
    .string()
    .trim()
    .max(100, "Template name is too long")
    .default("salon_offer_image"),
  festivalTextTemplateName: z
    .string()
    .trim()
    .max(100, "Template name is too long")
    .optional()
    .default("salon_festival_greeting"),
  festivalImageTemplateName: z
    .string()
    .trim()
    .max(100, "Template name is too long")
    .optional()
    .default("salon_festival_poster"),
  academyRescheduleTemplateName: z
    .string()
    .trim()
    .max(100, "Template name is too long")
    .default("academy_batch_reschedule"),
  academyHolidayTemplateName: z
    .string()
    .trim()
    .max(100, "Template name is too long")
    .default("academy_holiday_notice"),
  templateLanguage: z.string().trim().min(2).max(20).optional().default("en"),
});

export const hqTestWhatsappConfigSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  testPhone: z.string().trim().min(10, "Enter a valid recipient phone number").max(20),
  phoneNumberId: z.string().trim().max(80).optional().default(""),
  accessToken: z.string().trim().max(1000).optional().default(""),
  templateName: z.string().trim().min(1, "Template name is required").max(100),
  templateLanguage: z.string().trim().min(2).max(20).optional().default("en"),
  bodyParams: z.array(z.string().trim().min(1).max(950)).max(10).optional(),
});

export const telegramAiProviderEnum = z.enum([
  "groq",
  "gemini",
  "cerebras",
  "mistral",
  "openrouter",
]);

export const hqSaveTelegramAiConfigSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  aiMode: z.enum(["trial_pool", "client_byok"]),
  aiDailyLimit: z.number().int().min(1).max(500).nullable().optional().default(null),
  slots: z
    .array(
      z.object({
        slotId: z.string().trim().min(1).max(60),
        provider: telegramAiProviderEnum,
        label: z.string().trim().max(60).optional().default(""),
        model: z.string().trim().max(120).optional().default(""),
        apiKey: z.string().trim().max(400).optional().default(""),
      }),
    )
    .max(4, "Up to 4 fallback API slots are allowed"),
});

export const hqTestTelegramAiSlotSchema = z.object({
  tenantId: z.string().trim().min(1, "Salon ID is required"),
  slotId: z.string().trim().max(60).optional().default(""),
  provider: telegramAiProviderEnum,
  model: z.string().trim().max(120).optional().default(""),
  apiKey: z.string().trim().max(400).optional().default(""),
});
