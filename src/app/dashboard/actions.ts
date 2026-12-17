"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { ClientSession, Types } from "mongoose";
import { z } from "zod";
import { auth } from "@/auth";
import { getRoleSession, requireRoleSession } from "@/lib/auth/role-session";
import { connectToDatabase } from "@/lib/db/mongodb";
import { Tenant } from "@/lib/db/models/tenant.model";
import { User } from "@/lib/db/models/user.model";
import { Order, type IOrderLineItem } from "@/lib/db/models/order.model";
import { Product, type IProduct } from "@/lib/db/models/product.model";
import { ProductUnit } from "@/lib/db/models/product-unit.model";
import { PurchaseOrder } from "@/lib/db/models/purchase-order.model";
import { Supplier } from "@/lib/db/models/supplier.model";
import { Counter } from "@/lib/db/models/counter.model";
import { Expense } from "@/lib/db/models/expense.model";
import { Customer } from "@/lib/db/models/customer.model";
import { Service, type IService } from "@/lib/db/models/service.model";
import {
  PackageTemplate,
  type IPackageTemplate,
} from "@/lib/db/models/package-template.model";
import { CustomerReplacement } from "@/lib/db/models/customer-replacement.model";
import { withTransaction } from "@/lib/db/transaction";
import { triggerLiveRollupSync } from "@/lib/analytics/rollup-service";
import { signOrderBillToken } from "@/lib/security/bill-token";
import { hasTenantFeature } from "@/lib/features/feature-gate";
import { DIGITAL_BILLS_REVIEWS_FEATURE_KEY } from "@/lib/features/feature-registry";
import {
  createOrderSchema,
  completeOrderSchema,
  rescheduleOrderSchema,
  refundOrderSchema,
  deleteOrderSchema,
  editOrderSchema,
  createExpenseSchema,
  transferStockSchema,
  consumeUseStockSchema,
  createPurchaseOrderSchema,
  completeAdvancePurchaseOrderSchema,
  recordPurchaseOrderPaymentSchema,
  reschedulePurchaseOrderSchema,
  createProductSchema,
  updateProductSchema,
  deleteProductSchema,
  updateSalonProfileSchema,
  createServiceSchema,
  updateServiceSchema,
  createPackageSchema,
  updatePackageSchema,
  createSupplierSchema,
  updateSupplierSchema,
  createCustomerSchema,
  updateCustomerSchema,
  toggleCustomerFavoriteSchema,
  openProductUnitSchema,
  markProductUnitEmptySchema,
} from "@/lib/validations/dashboard";
import {
  DashboardOrder,
  DashboardExpense,
  DashboardProduct,
  DashboardSalonProfile,
  DashboardService,
  DashboardPackage,
  DashboardPurchaseOrder,
  DashboardPurchaseOrderPayment,
  DashboardPurchaseOrderReturn,
  DashboardSupplier,
  DashboardCustomer,
  DashboardProductUnitRecord,
  OrderType,
  DashboardPaymentMode,
} from "@/types/dashboard";
import { triggerTenantEvent } from "@/lib/realtime/pusher-server";
import {
  formatPhoneNumber,
  formatCustomerName,
  checkIsToday,
  checkIsLast24Hours,
  formatOrderTime,
  formatDisplayNumber,
  formatNoteDisplay,
  getBillLastUpdatedTime,
  resolveOrderLineItems,
  resolvePurchaseOrderItems,
  resolvePurchaseOrderGstBreakdown,
  canOrderBeModified24h,
  canOrderBeDeleted24h,
  computeOrderTodayPaid,
  serializeClearedDues,
  resolveProductStock,
  computeGstPurchasePricing,
  extractGstStateCode,
  getGstStateInfo,
  resolveGstSupplyContext,
  computeGstItemBreakdown,
  isFutureTimestamp,
  isSameCalendarDayIST,
  validateBoundedRefundTimestamp,
  round2,
} from "@/lib/utils";

// ponytail: 60s server grace prevents valid local "now" submissions from failing on minor device clock skew.
const FUTURE_DATE_CLOCK_SKEW_MS = 60_000;

function validatePastOrPresentDate(
  raw: string | undefined,
  label: string,
): { date?: Date; error?: string } {
  if (!raw) return {};
  const parsed = new Date(raw);
  if (isNaN(parsed.getTime())) return { error: `Invalid ${label}.` };
  if (isFutureTimestamp(parsed, FUTURE_DATE_CLOCK_SKEW_MS)) {
    return { error: `${label} cannot be in the future.` };
  }
  return { date: parsed };
}

interface SessionLike {
  user?: {
    id?: string;
    tenantId?: string;
    email?: string | null;
    role?: string;
  };
}

const objectIdStrSchema = z
  .string()
  .trim()
  .refine((v) => Types.ObjectId.isValid(v), "Invalid ID format");

const defectiveSealedSchema = z.object({
  productId: objectIdStrSchema,
  quantity: z.number().int().positive("Please enter a valid whole quantity"),
  reason: z.string().trim().max(300).optional(),
});

const defectiveUnitSchema = z.object({
  unitId: objectIdStrSchema,
  reason: z.string().trim().max(300).optional(),
});

const replacementDateUpdateSchema = z.object({
  replacementId: objectIdStrSchema,
  newExpectedDate: z.string().trim().min(1).refine((v) => !isNaN(Date.parse(v)), "Invalid expected date"),
  notes: z.string().trim().max(500).optional(),
});

async function broadcastUpdate(
  tenantId: Types.ObjectId | string,
  actionType: string,
) {
  try {
    await triggerTenantEvent({
      tenantId: tenantId.toString(),
      event: "data_updated",
      data: { action: actionType, timestamp: Date.now() },
    });
  } catch (err) {
    console.warn("[Realtime] broadcastUpdate warning:", err);
  }
}

async function resolveOrderBillTokenIfEnabled(
  tenantId: Types.ObjectId | string,
  orderNumber: string,
): Promise<string | undefined> {
  const enabled = await hasTenantFeature(
    tenantId.toString(),
    DIGITAL_BILLS_REVIEWS_FEATURE_KEY,
  );
  if (!enabled) return undefined;
  return signOrderBillToken(tenantId, orderNumber) || undefined;
}

async function resolveTenantId(
  session: SessionLike,
  existingRoleSession?: Awaited<ReturnType<typeof getRoleSession>> | null,
): Promise<Types.ObjectId | null> {
  // Enforce Tier-2 Role PIN lock across all dashboard server actions without duplicate auth() calls
  const roleSession =
    existingRoleSession !== undefined
      ? existingRoleSession
      : await getRoleSession(session as any).catch(() => null);
  if (!roleSession?.role || roleSession.evicted) {
    return null;
  }

  let resolvedId: Types.ObjectId | null = null;
  const tenantIdStr = session?.user?.tenantId;
  if (tenantIdStr && Types.ObjectId.isValid(tenantIdStr)) {
    resolvedId = new Types.ObjectId(tenantIdStr);
  }

  if (!resolvedId && session?.user?.id && Types.ObjectId.isValid(session.user.id)) {
    const dbUser = await User.findById(new Types.ObjectId(session.user.id)).select("tenantId").lean();
    if (dbUser && dbUser.tenantId) {
      resolvedId = dbUser.tenantId;
    }
  }

  if (!resolvedId) return null;

  // Ensure role token tenant matches resolved tenant when present on roleSession
  if (roleSession.tenantId && roleSession.tenantId !== resolvedId.toString()) {
    return null;
  }

  // Block all counter operations if salon account is suspended (HQ Admin impersonation is exempt)
  const tenant = await Tenant.findById(resolvedId).select("status").lean();
  if (!tenant) return null;

  if (tenant.status === "suspended" && roleSession.role !== "admin") {
    console.warn(`[Actions] Operation rejected: Tenant ${resolvedId} is suspended.`);
    return null;
  }

  return resolvedId;
}

/**
 * Resolves all product batches belonging to a product family (by ID or name),
 * sorted by profit margin ascending (i.e. the lower margin batch is prioritized first for salon usage).
 */
async function getProductBatchesForInternalUse(
  tenantId: Types.ObjectId | string,
  productId?: Types.ObjectId | string | null,
  productName?: string,
  session?: ClientSession,
): Promise<IProduct[]> {
  let primary: IProduct | null = null;
  if (productId && Types.ObjectId.isValid(productId)) {
    primary = await Product.findOne({ _id: productId, tenantId }).session(
      session || null,
    );
  }

  let baseName = "";
  if (primary) {
    baseName = primary.name
      .replace(/\s*\((?:old|new)(?:\s+batch)?\)$/i, "")
      .replace(/\s*\(batch[^\)]*\)$/i, "")
      .trim();
  } else if (productName) {
    baseName = productName
      .replace(/\s*\((?:old|new)(?:\s+batch)?\)$/i, "")
      .replace(/\s*\(batch[^\)]*\)$/i, "")
      .trim();
  }

  if (!baseName) return [];

  const escapedBase = baseName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let candidates = await Product.find({
    tenantId,
    isActive: true,
    name: new RegExp(`^${escapedBase}(\\s*\\((?:old|new|batch[^\)]*).*\\))?$`, "i"),
  }).session(session || null);

  if (candidates.length === 0) {
    candidates = await Product.find({
      tenantId,
      isActive: true,
      name: new RegExp(escapedBase, "i"),
    }).session(session || null);
  }

  if (candidates.length === 0) {
    // ponytail: Keyword-based regex fallback matches products when package template references slightly differ (e.g. "Argan Secrets Serum" vs "Argan Secrets Hair Serum") or IDs are re-seeded. Upgrade path: relational product catalog foreign key constraint.
    const keywords = baseName.split(/\s+/).filter((w) => w.length > 3 && !w.startsWith("("));
    if (keywords.length > 0) {
      const regexStr = keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*");
      candidates = await Product.find({
        tenantId,
        isActive: true,
        name: new RegExp(regexStr, "i"),
      }).session(session || null);
    }
  }

  // Sort ascending by absolute profit: (Sell - Cost) — use lowest-profit batch for internal use first
  return candidates.sort((a, b) => {
    const profitA = Math.max(0, (a.expectedSellPrice || 0) - (a.purchaseCost || 0));
    const profitB = Math.max(0, (b.expectedSellPrice || 0) - (b.purchaseCost || 0));
    return profitA - profitB;
  });
}

/**
 * Checks if all required products for a service are available in stock.
 * Checks internal useStock first; includes sellStock (retail shelf) only if allowSellStockUsage is enabled.
 * Returns { available: boolean; needsSellStock: boolean; missing: ... }
 */
async function checkServiceProductsAvailability(
  tenantId: Types.ObjectId | string,
  serviceId: Types.ObjectId | string,
  serviceQuantity: number,
  session?: ClientSession,
  allowSellStockUsage: boolean = false,
): Promise<{
  available: boolean;
  needsSellStock: boolean;
  missing: {
    name: string;
    needed: number;
    available: number;
    useAvailable: number;
    sellAvailable: number;
  }[];
}> {
  const service = await Service.findOne({
    _id: serviceId,
    tenantId,
  }).session(session || null);
  if (!service || !service.products || service.products.length === 0) {
    return { available: true, needsSellStock: false, missing: [] };
  }

  const missing: {
    name: string;
    needed: number;
    available: number;
    useAvailable: number;
    sellAvailable: number;
  }[] = [];
  let needsSellStock = false;

  for (const pItem of service.products) {
    if (pItem.usageType === "partial") {
      // Partial products check open units in salon use
      const openUnitCount = await ProductUnit.countDocuments({
        tenantId,
        productId: pItem.productId,
        status: "open",
      }).session(session || null);
      if (openUnitCount <= 0) {
        // If no units currently open, check if sealed stock exists to open one
        const sealedBatches = await getProductBatchesForInternalUse(
          tenantId,
          pItem.productId,
          pItem.name,
          session,
        );
        const sealedTotal = sealedBatches.reduce(
          (sum, b) => sum + Math.max(0, typeof b.stock === "number" ? b.stock : (b.sellStock || 0)),
          0,
        );
        if (sealedTotal > 0) {
          needsSellStock = true;
        } else {
          missing.push({
            name: pItem.name,
            needed: 1,
            available: 0,
            useAvailable: 0,
            sellAvailable: 0,
          });
        }
      }
      continue;
    }

    const needed = serviceQuantity * pItem.quantity;
    const batches = await getProductBatchesForInternalUse(
      tenantId,
      pItem.productId,
      pItem.name,
      session,
    );
    const stockTotal = batches.reduce(
      (sum, b) => sum + Math.max(0, typeof b.stock === "number" ? b.stock : ((b as any).sellStock || 0)),
      0,
    );

    if (stockTotal < needed) {
      missing.push({
        name: pItem.name,
        needed,
        available: stockTotal,
        useAvailable: stockTotal,
        sellAvailable: stockTotal,
      });
    }
  }

  return {
    available: missing.length === 0,
    needsSellStock,
    missing,
  };
}

/**
 * Deducts one-time service product requirements from inventory stock when a service is fulfilled.
 */
async function deductServiceProductsFromStock(
  tenantId: Types.ObjectId | string,
  serviceId: Types.ObjectId | string,
  serviceQuantity: number,
  session?: ClientSession,
  orderId?: Types.ObjectId,
  orderNumber?: string,
  allowSellStockUsage: boolean = false,
): Promise<string[]> {
  const service = await Service.findOne({
    _id: serviceId,
    tenantId,
  }).session(session || null);
  if (!service || !service.products || service.products.length === 0) return [];

  const affectedNames: string[] = [];
  for (const pItem of service.products) {
    affectedNames.push(pItem.name);
    if (pItem.usageType === "partial") continue; // Partial products track open units; sealed stock is deducted when unit is opened
    let remaining = serviceQuantity * pItem.quantity;
    const batches = await getProductBatchesForInternalUse(
      tenantId,
      pItem.productId,
      pItem.name,
      session,
    );

    for (const batch of batches) {
      if (remaining <= 0) break;
      let takeUnits = 0;

      const batchStock = typeof batch.stock === "number" ? batch.stock : ((batch as any).sellStock || 0);
      if (batchStock > 0) {
        const take = Math.min(batchStock, remaining);
        batch.stock = batchStock - take;
        remaining -= take;
        takeUnits += take;
      }

      if (takeUnits > 0) {
        await batch.save(session ? { session } : undefined);
      }
    }

    if (batches.length > 0) {
      await cleanupProductBatchNames(tenantId, batches[0].name, session);
    }
  }
  return affectedNames;
}

/**
 * Attributes customer count, revenue share, and one-time product costs to open product units.
 * Multi-unit services split revenue & one-time costs equally; each unit increments by customer count.
 */
async function applyServiceProductUnitsDelta(
  lineItems: any[],
  subtotal: number,
  discountAmount: number,
  tenantId: Types.ObjectId | string,
  direction: 1 | -1,
  session?: ClientSession
): Promise<void> {
  for (const item of lineItems) {
    if ((item.itemType === "service" || item.itemType === "package") && item.selectedUnits && item.selectedUnits.length > 0) {
      const lineTotal = (item.unitPrice || 0) * (item.quantity || 1);
      const discountShare = subtotal > 0 ? (lineTotal / subtotal) * discountAmount : 0;
      const netRevenue = Math.max(0, lineTotal - discountShare);

      let serviceOneTimeCost = 0;
      if (item.itemType === "service" && Types.ObjectId.isValid(item.itemId)) {
        const srv = await Service.findOne({ _id: item.itemId, tenantId }).session(session || null);
        if (srv && srv.products) {
          for (const sp of srv.products) {
            if (sp.usageType !== "partial") {
              serviceOneTimeCost += (sp.unitCost || 0) * (sp.quantity || 1);
            }
          }
        }
      }
      const totalOneTimeCost = serviceOneTimeCost * (item.quantity || 1);

      const unitMap = new Map<string, { unitId?: any; productId?: any; unitNumber?: number; count: number }>();
      for (const u of item.selectedUnits) {
        const key = u.unitId ? String(u.unitId) : `${u.productId}-${u.unitNumber}`;
        if (!unitMap.has(key)) {
          unitMap.set(key, {
            unitId: u.unitId,
            productId: u.productId,
            unitNumber: u.unitNumber,
            count: 0,
          });
        }
        unitMap.get(key)!.count += 1;
      }

      const numDistinctUnits = unitMap.size;
      if (numDistinctUnits === 0) continue;

      const revPerUnit = Math.round((netRevenue / numDistinctUnits) * 100) / 100;
      const oneTimeCostPerUnit = Math.round((totalOneTimeCost / numDistinctUnits) * 100) / 100;

      for (const [, unitInfo] of unitMap) {
        let filter: any = null;
        if (unitInfo.unitId && Types.ObjectId.isValid(unitInfo.unitId)) {
          filter = { _id: new Types.ObjectId(unitInfo.unitId), tenantId: new Types.ObjectId(tenantId) };
        } else if (unitInfo.productId && unitInfo.unitNumber !== undefined) {
          filter = {
            tenantId: new Types.ObjectId(tenantId),
            productId: new Types.ObjectId(unitInfo.productId),
            unitNumber: unitInfo.unitNumber,
          };
        }

        if (filter) {
          const unitDoc = await ProductUnit.findOne(filter).session(session || null);
          if (unitDoc) {
            unitDoc.customerCount = Math.max(0, (unitDoc.customerCount || 0) + direction * unitInfo.count);
            unitDoc.attributedRevenue = Math.max(
              0,
              Math.round(((unitDoc.attributedRevenue || 0) + direction * revPerUnit) * 100) / 100
            );
            unitDoc.attributedOneTimeCost = Math.max(
              0,
              Math.round(((unitDoc.attributedOneTimeCost || 0) + direction * oneTimeCostPerUnit) * 100) / 100
            );
            await unitDoc.save(session ? { session } : undefined);
          }
        }
      }
    }
  }
}

/**
 * Attributes customer count, revenue share, and one-time product costs to open product units.
 * Multi-unit services/packages split revenue & one-time costs equally; each unit increments by customer count.
 */
async function attributeServiceProductUnits(
  lineItems: any[],
  subtotal: number,
  discountAmount: number,
  tenantId: Types.ObjectId | string,
  session?: ClientSession
): Promise<void> {
  return applyServiceProductUnitsDelta(lineItems, subtotal, discountAmount, tenantId, 1, session);
}

/**
 * Reverts customer count, revenue share, and one-time costs when an order is voided, edited, or refunded.
 */
async function revertServiceProductUnits(
  lineItems: any[],
  subtotal: number,
  discountAmount: number,
  tenantId: Types.ObjectId | string,
  session?: ClientSession
): Promise<void> {
  return applyServiceProductUnitsDelta(lineItems, subtotal, discountAmount, tenantId, -1, session);
}

/**
 * Resolves all product requirements for a package template,
 * combining direct package products and products consumed by bundled services.
 */
async function getPackageConsolidatedProducts(
  tenantId: Types.ObjectId | string,
  templateId: Types.ObjectId | string,
  packageQuantity: number,
  session?: ClientSession,
): Promise<{ productId?: Types.ObjectId; name: string; quantity: number }[]> {
  const template = await PackageTemplate.findOne({
    _id: templateId,
    tenantId,
  }).session(session || null);
  if (!template) return [];

  const map = new Map<string, { productId?: Types.ObjectId; name: string; quantity: number }>();

  // 1. Direct products in template
  if (template.products && template.products.length > 0) {
    for (const pItem of template.products) {
      const key = (pItem.productId?.toString() || pItem.name).trim().toLowerCase();
      const needed = packageQuantity * (pItem.quantity || 1);
      const existing = map.get(key);
      if (existing) {
        existing.quantity += needed;
      } else {
        map.set(key, {
          productId: pItem.productId,
          name: pItem.name,
          quantity: needed,
        });
      }
    }
  }

  // 2. Products used inside bundled services
  if (template.services && template.services.length > 0) {
    for (const sItem of template.services) {
      const srv = await Service.findOne({
        _id: sItem.serviceId,
        tenantId,
      }).session(session || null);
      if (srv && srv.products && srv.products.length > 0) {
        for (const spItem of srv.products) {
          const key = (spItem.productId?.toString() || spItem.name).trim().toLowerCase();
          const needed = packageQuantity * (spItem.quantity || 1);
          const existing = map.get(key);
          if (existing) {
            existing.quantity += needed;
            if (spItem.usageType === "partial") {
              (existing as any).usageType = "partial";
            }
          } else {
            map.set(key, {
              productId: spItem.productId,
              name: spItem.name,
              quantity: needed,
              usageType: spItem.usageType || "one_time",
            } as any);
          }
        }
      }
    }
  }

  return Array.from(map.values());
}

/**
 * Checks if all required products for a package template (both direct and via bundled services)
 * are available in stock.
 * Checks in-use stock first; checks sell stock if allowSellStockUsage is enabled.
 */
async function checkPackageProductsAvailability(
  tenantId: Types.ObjectId | string,
  templateId: Types.ObjectId | string,
  packageQuantity: number,
  session?: ClientSession,
  allowSellStockUsage: boolean = false,
): Promise<{
  available: boolean;
  needsSellStock: boolean;
  missing: {
    name: string;
    needed: number;
    available: number;
    useAvailable: number;
    sellAvailable: number;
  }[];
}> {
  const consolidated = await getPackageConsolidatedProducts(
    tenantId,
    templateId,
    packageQuantity,
    session,
  );
  if (consolidated.length === 0) {
    return { available: true, needsSellStock: false, missing: [] };
  }

  const missing: {
    name: string;
    needed: number;
    available: number;
    useAvailable: number;
    sellAvailable: number;
  }[] = [];
  let needsSellStock = false;

  for (const pItem of consolidated) {
    if ((pItem as any).usageType === "partial") {
      const openUnitCount = await ProductUnit.countDocuments({
        tenantId,
        productId: pItem.productId,
        status: "open",
      }).session(session || null);
      if (openUnitCount <= 0) {
        const sealedBatches = await getProductBatchesForInternalUse(
          tenantId,
          pItem.productId,
          pItem.name,
          session,
        );
        const sealedTotal = sealedBatches.reduce(
          (sum, b) => sum + Math.max(0, typeof b.stock === "number" ? b.stock : (b.sellStock || 0)),
          0,
        );
        if (sealedTotal > 0) {
          needsSellStock = true;
        } else {
          missing.push({
            name: pItem.name,
            needed: 1,
            available: 0,
            useAvailable: 0,
            sellAvailable: 0,
          });
        }
      }
      continue;
    }

    const needed = pItem.quantity;
    const batches = await getProductBatchesForInternalUse(
      tenantId,
      pItem.productId,
      pItem.name,
      session,
    );
    const stockTotal = batches.reduce(
      (sum, b) => sum + Math.max(0, typeof b.stock === "number" ? b.stock : ((b as any).sellStock || 0)),
      0,
    );

    if (stockTotal < needed) {
      missing.push({
        name: pItem.name,
        needed,
        available: stockTotal,
        useAvailable: stockTotal,
        sellAvailable: stockTotal,
      });
    }
  }

  return {
    available: missing.length === 0,
    needsSellStock,
    missing,
  };
}

/**
 * Deducts all one-time product requirements for a package (both direct and via bundled services) from inventory stock.
 */
async function deductPackageProductsFromStock(
  tenantId: Types.ObjectId | string,
  templateId: Types.ObjectId | string,
  packageQuantity: number,
  session?: ClientSession,
  orderId?: Types.ObjectId,
  orderNumber?: string,
  allowSellStockUsage: boolean = false,
): Promise<string[]> {
  const consolidated = await getPackageConsolidatedProducts(
    tenantId,
    templateId,
    packageQuantity,
    session,
  );
  if (consolidated.length === 0) return [];

  const affectedNames: string[] = [];
  for (const pItem of consolidated) {
    affectedNames.push(pItem.name);
    if ((pItem as any).usageType === "partial") continue; // Partial products track open units; sealed stock is deducted when unit is opened
    let remaining = pItem.quantity;
    const batches = await getProductBatchesForInternalUse(
      tenantId,
      pItem.productId,
      pItem.name,
      session,
    );
    for (const batch of batches) {
      if (remaining <= 0) break;
      let takeUnits = 0;

      const batchStock = typeof batch.stock === "number" ? batch.stock : ((batch as any).sellStock || 0);
      if (batchStock > 0) {
        const take = Math.min(batchStock, remaining);
        batch.stock = batchStock - take;
        remaining -= take;
        takeUnits += take;
      }

      if (takeUnits > 0) {
        await batch.save(session ? { session } : undefined);
      }
    }
    if (batches.length > 0) {
      await cleanupProductBatchNames(tenantId, batches[0].name, session);
    }
  }
  return affectedNames;
}

/**
 * Ensures that when batches are emptied (0 stock) or deleted, if only ONE active product
 * remains with stock (or only one active product exists for that base name), its name is
 * restored to the clean original name without (Old)/(New)/(Batch...).
 * Any emptied 0-stock sibling batches are soft-deactivated to keep inventory clean.
 */
async function cleanupProductBatchNames(
  tenantId: Types.ObjectId | string,
  baseName: string,
  session?: ClientSession,
): Promise<IProduct | null> {
  const cleanBase = baseName
    .replace(/\s*\((Old|New|Batch[^\)]*)\)$/i, "")
    .trim();
  const escapedBase = cleanBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const candidates = await Product.find({
    tenantId,
    isActive: true,
    name: new RegExp(`^${escapedBase}(\\s*\\((Old|New|Batch[^\)]*)\\))?$`, "i"),
  }).session(session || null);

  if (candidates.length === 0) return null;

  if (candidates.length === 1) {
    if (candidates[0].name !== cleanBase) {
      candidates[0].name = cleanBase;
      await candidates[0].save(session ? { session } : undefined);
      return candidates[0];
    }
    return null;
  }

  // Multiple active candidates exist. Check which have stock:
  const stocked = candidates.filter((p) => p.sellStock > 0 || p.useStock > 0);

  if (stocked.length === 1) {
    const soleStocked = stocked[0];

    // Deactivate zero-stock siblings so they no longer clutter inventory or collide on unique index
    for (const other of candidates) {
      if (
        !other._id.equals(soleStocked._id) &&
        other.sellStock === 0 &&
        other.useStock === 0
      ) {
        other.isActive = false;
        await other.save(session ? { session } : undefined);
      }
    }

    if (soleStocked.name !== cleanBase) {
      soleStocked.name = cleanBase;
      await soleStocked.save(session ? { session } : undefined);
      return soleStocked;
    }
  }

  return null;
}

function mapOrderType(type?: string): OrderType {
  if (type === "service_booking") return "Service booking";
  if (type === "package_sale") return "Package sale";
  return "Product sale";
}

function resolveOrderTypeFromLineItems(
  lineItems: Array<{ itemType: string }>,
): "product_sale" | "service_booking" | "package_sale" | "mixed" {
  const distinct = new Set(lineItems.map((i) => i.itemType));
  if (distinct.size > 1) return "mixed";
  if (distinct.has("product")) return "product_sale";
  if (distinct.has("package")) return "package_sale";
  return "service_booking";
}

async function buildAffectedProductsList(
  tenantId: Types.ObjectId | string,
  affectedProductNames: Set<string>,
  dbSession: ClientSession,
): Promise<DashboardProduct[]> {
  const result: DashboardProduct[] = [];
  const seenIds = new Set<string>();
  for (const pName of affectedProductNames) {
    await cleanupProductBatchNames(tenantId, pName, dbSession);
    const cleanBase = pName.replace(/\s*\((Old|New|Batch[^\)]*)\)$/i, "").trim();
    const escapedBase = cleanBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const prods = await Product.find({
      tenantId,
      name: new RegExp(`^${escapedBase}`, "i"),
    }).session(dbSession);
    for (const p of prods) {
      const idStr = p._id.toString();
      if (seenIds.has(idStr)) continue;
      seenIds.add(idStr);
      result.push({
        id: idStr,
        name: p.name,
        category: p.category,
        sell: p.sellStock,
        use: p.useStock,
        defectiveStock: p.defectiveStock || 0,
        price: p.expectedSellPrice,
        purchaseCost: p.purchaseCost,
        lowStockThreshold: p.lowStockThreshold,
        description: p.description,
        barcode: p.barcode,
        isActive: p.isActive,
      });
    }
  }
  return result;
}

async function settleClearedDueOrders(params: {
  tenantId: Types.ObjectId | string;
  clearedDueOrderIds: string[];
  targetOrder: any;
  paymentMode: "cash" | "upi" | "card";
  userRole: string;
  dbSession: ClientSession;
}): Promise<{ settledList: { orderId: Types.ObjectId; orderNumber: string; amount: number; previousStatus: string }[]; totalSettled: number }> {
  const { tenantId, clearedDueOrderIds, targetOrder, paymentMode, userRole, dbSession } = params;
  if (!clearedDueOrderIds || clearedDueOrderIds.length === 0) {
    return { settledList: [], totalSettled: 0 };
  }

  const orderIds = clearedDueOrderIds.flatMap((id) => [
    id,
    id.startsWith("#") ? id.slice(1) : `#${id}`,
  ]);
  const idRegexes = clearedDueOrderIds.map(
    (id) => new RegExp(`(^|\\b|-)${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
  );
  const objectIds = clearedDueOrderIds
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));

  const previousOrders = await Order.find({
    tenantId,
    isDeleted: { $ne: true },
    $or: [
      { orderNumber: { $in: orderIds } },
      { orderNumber: { $in: idRegexes } },
      ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
    ],
  }).session(dbSession);

  const settledList: { orderId: Types.ObjectId; orderNumber: string; amount: number; previousStatus: string }[] = [];
  let totalSettled = 0;

  for (const prevOrder of previousOrders) {
    if (prevOrder._id.equals(targetOrder._id)) continue;
    const priorDueDeductions = prevOrder.returns
      ? prevOrder.returns.reduce(
          (sum: number, r: any) =>
            sum + (r.dueDeduction || (r.refundMode === "reduce_due" ? r.refundAmount || 0 : 0)),
          0,
        )
      : 0;
    const remainingToSettle = Math.max(0, prevOrder.totalAmount - prevOrder.amountPaid - priorDueDeductions);
    if (remainingToSettle > 0) {
      const previousStatus = prevOrder.status;
      prevOrder.amountPaid += remainingToSettle;
      prevOrder.amountPending = 0;
      prevOrder.status = "completed";
      prevOrder.completedAt = new Date();
      prevOrder.payments.push({
        amount: remainingToSettle,
        mode: paymentMode || "cash",
        recordedAt: new Date(),
        recordedBy: userRole === "staff" ? "staff" : "owner",
        type: "settlement",
        // Identifies cross-order settlements so Today's Income / rollups don't double-count what targetOrder already collected
        notes: `Cleared via Order ${formatDisplayNumber(targetOrder.orderNumber)}`,
      });
      prevOrder.notes = prevOrder.notes
        ? `${prevOrder.notes} | Cleared via Order ${formatDisplayNumber(targetOrder.orderNumber)} (₹${remainingToSettle})`
        : `Cleared via Order ${formatDisplayNumber(targetOrder.orderNumber)} (₹${remainingToSettle})`;
      await prevOrder.save({ session: dbSession });

      settledList.push({
        orderId: prevOrder._id,
        orderNumber: prevOrder.orderNumber,
        amount: remainingToSettle,
        previousStatus,
      });
      totalSettled += remainingToSettle;
    }
  }

  if (settledList.length > 0) {
    targetOrder.clearedDues = settledList;
    const baseNotes = (targetOrder.notes || "")
      .split(/\s*\|\s*/)
      .filter((part: string) => part.trim() && !/^Includes previous dues:/i.test(part.trim()));
    const prevDueMemo = `Includes previous dues: ${settledList
      .map((s) => `#${formatDisplayNumber(s.orderNumber)} (₹${s.amount})`)
      .join(", ")}`;
    targetOrder.notes = [...baseNotes, prevDueMemo].join(" | ");
    await targetOrder.save({ session: dbSession });
  } else {
    targetOrder.clearedDues = [];
  }

  return { settledList, totalSettled };
}

async function findCustomerForOrder(
  tenantId: Types.ObjectId | string,
  order: any,
  dbSession: ClientSession,
) {
  if (order.customerId) {
    const byId = await Customer.findOne({ _id: order.customerId, tenantId }).session(dbSession);
    if (byId) return byId;
  }
  if (order.customerSnapshot?.phone) {
    const cleanPhone = formatPhoneNumber(order.customerSnapshot.phone);
    const rawDigits = cleanPhone.replace(/\D/g, "").slice(-10);
    const byPhone = await Customer.findOne({
      tenantId,
      $or: [
        { phone: cleanPhone },
        ...(rawDigits.length === 10
          ? [{ phone: rawDigits }, { phone: `+91${rawDigits}` }, { phone: `0${rawDigits}` }]
          : []),
      ],
    }).session(dbSession);
    if (byPhone) return byPhone;
  }
  if (order.customerSnapshot?.name && order.customerSnapshot.name !== "Walk-in Guest") {
    return Customer.findOne({ tenantId, name: order.customerSnapshot.name }).session(dbSession);
  }
  return null;
}

async function revertOrderEffects(params: {
  order: any;
  tenantId: Types.ObjectId | string;
  dbSession: ClientSession;
  revertVisit: boolean;
}): Promise<{
  affectedProductNames: Set<string>;
  oldCustomerId?: Types.ObjectId;
  revertedClearedDueAmount: number;
  revertedClearedOrderIds: string[];
  deletedExpenseIds: string[];
  deletedExpenseDates: Date[];
}> {
  const { order, tenantId, dbSession, revertVisit } = params;
  const affectedProductNames = new Set<string>();
  const deletedExpenseIds: string[] = [];
  const deletedExpenseDates: Date[] = [];

  // 1. Restore fulfilled retail product inventory
  if (order.lineItems && order.lineItems.length > 0) {
    for (const item of order.lineItems) {
      if (item.fulfilled && item.itemType === "product" && Types.ObjectId.isValid(item.itemId)) {
        const prod = await Product.findOne({ _id: item.itemId, tenantId }).session(dbSession);
        if (prod) {
          const curStock = typeof prod.stock === "number" ? prod.stock : Math.max(0, (prod as any).sellStock || 0);
          const qtyToRestore = Math.max(0, (item.quantity || 1) - (item.returnedQuantity || 0));
          if (qtyToRestore > 0) {
            prod.stock = curStock + qtyToRestore;
            await prod.save({ session: dbSession });
            affectedProductNames.add(prod.name);
          }
        }
      }
    }
  }

  // 2. Restore single-use Service/Package stock deductions and remove any auto-created expenses linked to this order
  const dispNum = formatDisplayNumber(order.orderNumber).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const linkedExpenses = await Expense.find({
    tenantId,
    $or: [
      { linkedOrderId: order._id },
      { paymentMode: "internal_transfer", linkedProductId: { $ne: null }, notes: new RegExp(`in order ${dispNum}(?:\\.|$|\\s)`, "i") },
    ],
  }).session(dbSession);

  let restoredFromLegacyExpenses = false;
  for (const exp of linkedExpenses) {
    if (exp.paymentMode === "internal_transfer" && exp.linkedProductId && exp.linkedQuantity && exp.linkedQuantity > 0) {
      const prod = await Product.findOne({ _id: exp.linkedProductId, tenantId }).session(dbSession);
      if (prod) {
        const curStock = typeof prod.stock === "number" ? prod.stock : Math.max(0, (prod as any).sellStock || 0);
        prod.stock = curStock + exp.linkedQuantity;
        await prod.save({ session: dbSession });
        affectedProductNames.add(prod.name);
        restoredFromLegacyExpenses = true;
      }
    }
    deletedExpenseIds.push(exp._id.toString());
    if (exp.expenseDate || exp.createdAt) {
      deletedExpenseDates.push(new Date(exp.expenseDate || exp.createdAt));
    }
    await Expense.deleteOne({ _id: exp._id, tenantId }, { session: dbSession });
  }

  // Restore one-time product stock directly from fulfilled service/package items when no legacy internal_transfer expense exists
  if (!restoredFromLegacyExpenses && Array.isArray(order.lineItems)) {
    const restoreSingleUseProduct = async (productId: any, name: string, qty: number) => {
      if (qty <= 0) return;
      const batches = await getProductBatchesForInternalUse(tenantId, productId, name, dbSession);
      const targetProd = batches[0] || (Types.ObjectId.isValid(productId) ? await Product.findOne({ _id: productId, tenantId }).session(dbSession) : null);
      if (targetProd) {
        const curStock = typeof targetProd.stock === "number" ? targetProd.stock : Math.max(0, (targetProd as any).sellStock || 0);
        targetProd.stock = curStock + qty;
        await targetProd.save({ session: dbSession });
        affectedProductNames.add(targetProd.name);
      }
    };

    for (const item of order.lineItems) {
      if (!item.fulfilled || !Types.ObjectId.isValid(item.itemId)) continue;
      if (item.itemType === "service") {
        const srv = await Service.findOne({ _id: item.itemId, tenantId }).session(dbSession);
        if (srv && Array.isArray(srv.products)) {
          for (const sp of srv.products) {
            if (sp.usageType === "partial") continue;
            await restoreSingleUseProduct(sp.productId, sp.name, (item.quantity || 1) * (sp.quantity || 1));
          }
        }
      } else if (item.itemType === "package") {
        const consolidated = await getPackageConsolidatedProducts(tenantId, item.itemId, item.quantity || 1, dbSession);
        for (const cp of consolidated) {
          if ((cp as any).usageType === "partial") continue;
          await restoreSingleUseProduct(cp.productId, cp.name, cp.quantity || 0);
        }
      }
    }
  }

  // Clean up any CustomerReplacement records linked directly to this order
  await CustomerReplacement.deleteMany(
    {
      tenantId,
      $or: [{ orderId: order._id }, { orderNumber: order.orderNumber }],
    },
    { session: dbSession },
  );

  // 3. Revert Dabba (ProductUnit) attribution only if it had been attributed (i.e., not an uncompleted advance booking)
  if (
    order.lineItems &&
    order.lineItems.length > 0 &&
    order.status !== "advance_paid" &&
    order.status !== "cancelled_refunded" &&
    order.status !== "cancelled_converted"
  ) {
    await revertServiceProductUnits(
      order.lineItems,
      order.subtotal || order.totalAmount || 0,
      order.discountAmount || 0,
      tenantId,
      dbSession,
    );
  }

  // 4. Revert any previous due orders cleared by this bill
  let revertedClearedDueAmount = 0;
  const revertedClearedOrderIds: string[] = [];
  if (Array.isArray(order.clearedDues) && order.clearedDues.length > 0) {
    const escapedOrderNum = formatDisplayNumber(order.orderNumber).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const cd of order.clearedDues) {
      const prevOrder = await Order.findOne({ _id: cd.orderId, tenantId }).session(dbSession);
      if (!prevOrder) continue;

      const amt = Math.min(cd.amount || 0, prevOrder.amountPaid || 0);
      prevOrder.amountPaid = Math.max(0, (prevOrder.amountPaid || 0) - amt);
      prevOrder.amountPending = Math.max(0, (prevOrder.totalAmount || 0) - prevOrder.amountPaid);

      // Remove matching settlement payment entry added by this order
      if (Array.isArray(prevOrder.payments)) {
        const revPayments = [...prevOrder.payments].reverse();
        const noteRegex = new RegExp(`^Cleared via Order #?${escapedOrderNum}\\b`, "i");
        let payIdx = revPayments.findIndex(
          (p: any) => p.type === "settlement" && typeof p.notes === "string" && noteRegex.test(p.notes),
        );
        if (payIdx < 0) {
          payIdx = revPayments.findIndex(
            (p: any) => p.type === "settlement" && Math.abs((p.amount || 0) - cd.amount) < 0.01,
          );
        }
        if (payIdx >= 0) {
          const actualIdx = prevOrder.payments.length - 1 - payIdx;
          prevOrder.payments.splice(actualIdx, 1);
          prevOrder.markModified("payments");
        }
      }

      // Remove "Cleared via Order ..." note segment
      if (prevOrder.notes) {
        const cleanedParts = prevOrder.notes
          .split(/\s*\|\s*/)
          .filter((part: string) => !new RegExp(`Cleared via Order #?${escapedOrderNum}`, "i").test(part));
        prevOrder.notes = cleanedParts.join(" | ").trim() || undefined;
      }

      if (prevOrder.amountPending > 0) {
        prevOrder.status = cd.previousStatus === "advance_paid" ? "advance_paid" : "created";
        prevOrder.completedAt = undefined;
      }

      await prevOrder.save({ session: dbSession });
      revertedClearedDueAmount += cd.amount || 0;
      revertedClearedOrderIds.push(prevOrder.orderNumber);
    }
  }

  // 5. Revert Customer lifetime stats (avoid double-subtracting amounts already reverted by refundOrderAction)
  const oldCust = await findCustomerForOrder(tenantId, order, dbSession);
  if (oldCust) {
    oldCust.stats = oldCust.stats || { totalVisits: 0, totalSpend: 0, outstandingBalance: 0 };
    const spendAlreadyRefunded =
      order.status === "cancelled_refunded"
        ? Math.min(order.amountPaid || 0, order.refundDetails?.refundAmount || 0)
        : 0;
    const netSpendToRevert = Math.max(0, (order.amountPaid || 0) - spendAlreadyRefunded);
    oldCust.stats.totalSpend = Math.max(0, (oldCust.stats.totalSpend || 0) - netSpendToRevert);
    oldCust.stats.outstandingBalance =
      (oldCust.stats.outstandingBalance || 0) - (order.amountPending || 0) + revertedClearedDueAmount;
    if (revertVisit) {
      oldCust.stats.totalVisits = Math.max(0, (oldCust.stats.totalVisits || 0) - 1);
    }
    await oldCust.save({ session: dbSession });
  }

  return {
    affectedProductNames,
    oldCustomerId: oldCust?._id,
    revertedClearedDueAmount,
    revertedClearedOrderIds,
    deletedExpenseIds,
    deletedExpenseDates,
  };
}

export async function createOrderAction(rawInput: unknown): Promise<{
  success: boolean;
  order?: DashboardOrder;
  clearedDueOrderIds?: string[];
  updatedProducts?: DashboardProduct[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession(session);
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = createOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    const orderDateCheck = validatePastOrPresentDate(input.orderDate, "Order date & time");
    if (orderDateCheck.error) {
      return { success: false, error: orderDateCheck.error };
    }
    input.customerName = formatCustomerName(input.customerName);
    await connectToDatabase();

    const tenantId = await resolveTenantId(session, roleSession);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const isFullPayment = input.paidAmount >= input.totalAmount;
    const amountPending = Math.max(0, input.totalAmount - input.paidAmount);
    const formattedPhone = input.customerPhone
      ? formatPhoneNumber(input.customerPhone)
      : "";

    // ponytail: Counter orders (completed/created) fulfill items immediately, whereas advance bookings hold stock for pickup. Upgrade path: granular per-item fulfillment status if split delivery is introduced.
    const isImmediateSale = input.status === "completed" || input.status === "created";
    const mappedLineItems: IOrderLineItem[] =
      input.lineItems && input.lineItems.length > 0
        ? input.lineItems.map((item) => ({
          itemType: item.itemType,
          itemId: Types.ObjectId.isValid(item.itemId)
            ? new Types.ObjectId(item.itemId)
            : new Types.ObjectId(),
          name: item.name,
          unitPrice: item.unitPrice,
          quantity: item.quantity || 1,
          discount:
            typeof (item as any).discount === "number"
              ? (item as any).discount
              : Math.max(
                0,
                item.unitPrice * (item.quantity || 1) - item.finalPrice
              ),
          finalPrice: item.finalPrice,
          fulfilled: isImmediateSale || isFullPayment,
          staffName: item.staffName,
          packageDetails: (item as any).packageDetails
            ? {
              templateId: Types.ObjectId.isValid((item as any).packageDetails.templateId)
                ? new Types.ObjectId((item as any).packageDetails.templateId)
                : undefined,
              isCustomized: Boolean((item as any).packageDetails.isCustomized),
              components: Array.isArray((item as any).packageDetails.components)
                ? (item as any).packageDetails.components.map((c: any) => ({
                  serviceId: Types.ObjectId.isValid(c.serviceId)
                    ? new Types.ObjectId(c.serviceId)
                    : new Types.ObjectId(),
                  name: c.name,
                  componentPrice: c.componentPrice || 0,
                  staffName: c.staffName,
                }))
                : [],
            }
            : undefined,
          selectedUnits: item.selectedUnits?.map((u) => ({
            productId: Types.ObjectId.isValid(u.productId)
              ? new Types.ObjectId(u.productId)
              : (u.productId as any),
            productName: (u as any).productName,
            unitNumber: u.unitNumber,
            unitId: u.unitId && Types.ObjectId.isValid(u.unitId)
              ? new Types.ObjectId(u.unitId)
              : undefined,
            staffName: u.staffName || item.staffName,
            serviceId: (u as any).serviceId && Types.ObjectId.isValid((u as any).serviceId)
              ? new Types.ObjectId((u as any).serviceId)
              : undefined,
            serviceName: (u as any).serviceName,
          })),
        }))
        : [
          {
            itemType:
              input.orderType === "Service booking"
                ? "service"
                : input.orderType === "Package sale"
                  ? "package"
                  : "product",
            itemId: new Types.ObjectId(),
            name: `${input.orderType} — ${input.customerName}`,
            unitPrice: input.totalAmount,
            quantity: 1,
            discount: 0,
            finalPrice: input.totalAmount,
            fulfilled: isImmediateSale || isFullPayment,
          },
        ];

    // Determine order type based on item types: P (product), S (service), K (package), or M (mixed)
    const dbOrderType = resolveOrderTypeFromLineItems(mappedLineItems);

    // Execute atomic order creation and stock clamping inside transaction
    const newDoc = await withTransaction(async (dbSession) => {
      const preAllocatedOrderId = new Types.ObjectId();

      // Auto-generate atomic sequence number scoped by { tenantId, type, YYMM }
      const { fullNumber: orderNumber } = await Counter.getNextSequence({
        tenantId,
        type: dbOrderType,
        session: dbSession,
      });

      // Advance / Pre-order Support:
      // If customer is paying advance or booking for future pickup, counter orders specially for them.
      // Do NOT deduct current counter shelf stock at order creation time; shelf stock is kept intact for walk-ins.
      // Stock will be deducted upon customer pickup when the order is completed.
      const isAdvancePreOrder =
        input.status !== "completed" &&
        input.status !== "created" &&
        (Boolean(input.bookingDate) ||
          input.status === "advance_paid");
      let hasUnfulfilledProduct = false;
      const affectedProductNames = new Set<string>();

      for (const item of mappedLineItems) {
        if (
          item.itemType === "product" &&
          Types.ObjectId.isValid(item.itemId)
        ) {
          const prod = await Product.findOne({
            _id: item.itemId,
            tenantId,
          }).session(dbSession);
          if (prod) {
            // Snapshot current purchaseCost for profit calculation
            item.purchaseCost =
              typeof prod.purchaseCost === "number" ? prod.purchaseCost : 0;
            const availableStock = typeof prod.stock === "number" ? prod.stock : Math.max(0, (prod as any).sellStock || 0);
            const requested = item.quantity || 1;

            if (isAdvancePreOrder) {
              // Pre-order: cannot fulfill now; delivery pending upon arrival
              item.fulfilled = false;
              hasUnfulfilledProduct = true;
            } else if (availableStock >= requested) {
              prod.stock = availableStock - requested;
              item.fulfilled = true;
              await prod.save({ session: dbSession });
              affectedProductNames.add(prod.name);
            } else {
              item.fulfilled = false;
              hasUnfulfilledProduct = true;
            }
          }
        } else if (
          item.itemType === "package" &&
          Types.ObjectId.isValid(item.itemId)
        ) {
          // Check package products stock availability
          const stockCheck = await checkPackageProductsAvailability(
            tenantId,
            item.itemId,
            item.quantity || 1,
            dbSession,
            input.allowSellStockUsage === true,
          );

          if (!stockCheck.available || isAdvancePreOrder) {
            // Missing package products or advance booking: delivery pending upon stock arrival/settlement
            item.fulfilled = false;
            hasUnfulfilledProduct = true;
          } else {
            item.fulfilled = true;
            const deductedPkgNames = await deductPackageProductsFromStock(
              tenantId,
              item.itemId,
              item.quantity || 1,
              dbSession,
              preAllocatedOrderId,
              orderNumber,
              input.allowSellStockUsage === true,
            );
            for (const name of deductedPkgNames) {
              affectedProductNames.add(name);
            }
          }
        } else if (
          item.itemType === "service" &&
          Types.ObjectId.isValid(item.itemId)
        ) {
          // Check service products stock availability
          const stockCheck = await checkServiceProductsAvailability(
            tenantId,
            item.itemId,
            item.quantity || 1,
            dbSession,
            input.allowSellStockUsage === true,
          );

          if (!stockCheck.available || isAdvancePreOrder) {
            // Missing required products or advance booking: pending upon stock/appointment completion
            item.fulfilled = false;
            hasUnfulfilledProduct = true;
          } else {
            item.fulfilled = true;
            const deductedSrvNames = await deductServiceProductsFromStock(
              tenantId,
              item.itemId,
              item.quantity || 1,
              dbSession,
              preAllocatedOrderId,
              orderNumber,
              input.allowSellStockUsage === true,
            );
            for (const name of deductedSrvNames) {
              affectedProductNames.add(name);
            }
          }
        }
      }

      const affectedProductsList = await buildAffectedProductsList(
        tenantId,
        affectedProductNames,
        dbSession,
      );

      if (input.status === "completed" && hasUnfulfilledProduct && !isAdvancePreOrder) {
        throw new Error(
          "Cannot complete order: required product stock is insufficient. Please confirm shelf inventory transfer or record as advance booking.",
        );
      }

      let orderInitialStatus = input.status;
      if (hasUnfulfilledProduct) {
        if (input.status === "created") {
          orderInitialStatus = "created";
        } else {
          orderInitialStatus = "advance_paid";
        }
      }

      const orderDateObj = orderDateCheck.date ?? new Date();

      const [createdOrder] = await Order.create(
        [
          {
            _id: preAllocatedOrderId,
            tenantId,
            orderNumber,
            customerSnapshot: {
              name: input.customerName,
              phone: formattedPhone,
              address: input.customerAddress?.trim() || undefined,
            },
            orderType: dbOrderType,
            status: orderInitialStatus,
            lineItems: mappedLineItems,
            subtotal: input.subtotal ?? input.totalAmount,
            discountType:
              input.discountType ||
              (input.discountValue !== undefined ? "percentage" : "flat"),
            discountValue: input.discountValue ?? input.discountAmount ?? 0,
            discountAmount: input.discountAmount ?? 0,
            totalAmount: input.totalAmount,
            amountPaid: input.paidAmount,
            amountPending: amountPending,
            paymentMode: input.paymentMode || "cash",
            orderDate: orderDateObj,
            ...(orderInitialStatus === "completed" ? { completedAt: orderDateObj } : {}),
            scheduledFor: input.bookingDate
              ? new Date(input.bookingDate)
              : undefined,
            scheduledTime: input.bookingTime
              ? input.bookingTime.trim()
              : undefined,
            notes: input.notes?.trim() || undefined,
            payments:
              input.paidAmount > 0
                ? [
                  {
                    amount: input.paidAmount,
                    mode: input.paymentMode || "cash",
                    recordedAt: orderDateObj,
                    recordedBy:
                      userRole === "staff" ? "staff" : "owner",
                    type:
                      orderInitialStatus === "advance_paid" ||
                        isAdvancePreOrder
                        ? "advance"
                        : amountPending > 0
                          ? "partial_payment"
                          : "full_payment",
                  },
                ]
                : [],
            recordedBy: userRole === "staff" ? "staff" : "owner",
          },
        ],
        { session: dbSession },
      );

      // Attribute customer count and revenue/costs to open units for immediately completed services
      if (!isAdvancePreOrder) {
        await attributeServiceProductUnits(
          mappedLineItems,
          input.subtotal ?? input.totalAmount,
          input.discountAmount ?? 0,
          tenantId,
          dbSession
        );
      }

      // If customer is settling previous due orders with this bill
      const settledDuesRes =
        input.clearedDueOrderIds && input.clearedDueOrderIds.length > 0
          ? await settleClearedDueOrders({
              tenantId,
              clearedDueOrderIds: input.clearedDueOrderIds,
              targetOrder: createdOrder,
              paymentMode: input.paymentMode || "cash",
              userRole: userRole || "staff",
              dbSession,
            })
          : { settledList: [], totalSettled: 0 };

      // Update customer visit stats if customer exists
      if (formattedPhone) {
        const rawDigits = formattedPhone.replace(/\D/g, "").slice(-10);
        const existingCustomer = await Customer.findOne({
          tenantId,
          $or: [
            { phone: formattedPhone },
            ...(rawDigits.length === 10
              ? [
                { phone: rawDigits },
                { phone: `+91${rawDigits}` },
                { phone: `0${rawDigits}` },
              ]
              : []),
          ],
        }).session(dbSession);

        if (existingCustomer) {
          const oldName = existingCustomer.name;
          const trimmedName = input.customerName?.trim();
          const nameChanged = Boolean(
            trimmedName &&
            trimmedName !== "Walk-in Guest" &&
            trimmedName.toLowerCase() !== (oldName || "").trim().toLowerCase(),
          );

          existingCustomer.phone = formattedPhone;
          if (trimmedName && trimmedName !== "Walk-in Guest") {
            existingCustomer.name = trimmedName;
          }
          if (input.customerAddress && input.customerAddress.trim()) {
            existingCustomer.address = input.customerAddress.trim();
          }
          if (!existingCustomer.stats) {
            existingCustomer.stats = {
              totalVisits: 0,
              totalSpend: 0,
              outstandingBalance: 0,
              lastVisitAt: new Date(),
            };
          }
          existingCustomer.stats.totalVisits =
            (existingCustomer.stats.totalVisits || 0) + 1;
          existingCustomer.stats.totalSpend =
            (existingCustomer.stats.totalSpend || 0) + input.paidAmount;
          const netBalanceAdjustment =
            amountPending - (settledDuesRes.totalSettled || 0);
          existingCustomer.stats.outstandingBalance =
            (existingCustomer.stats.outstandingBalance || 0) +
            netBalanceAdjustment;
          existingCustomer.stats.lastVisitAt = new Date();
          await existingCustomer.save({ session: dbSession });

          createdOrder.customerId = existingCustomer._id;
          await createdOrder.save({ session: dbSession });

          // If customer name was changed for this mobile number, sync existing orders with this phone number permanently without bumping their updatedAt
          if (nameChanged && trimmedName) {
            await Order.updateMany(
              {
                tenantId,
                $or: [
                  { customerId: existingCustomer._id },
                  { "customerSnapshot.phone": formattedPhone },
                  ...(rawDigits.length === 10
                    ? [
                      { "customerSnapshot.phone": rawDigits },
                      { "customerSnapshot.phone": `+91${rawDigits}` },
                      {
                        "customerSnapshot.phone": `+91 ${rawDigits.slice(0, 5)} ${rawDigits.slice(5)}`,
                      },
                      { "customerSnapshot.phone": `0${rawDigits}` },
                    ]
                    : []),
                ],
              },
              {
                $set: {
                  "customerSnapshot.name": trimmedName,
                  "customerSnapshot.phone": formattedPhone,
                },
              },
              { session: dbSession, timestamps: false },
            );
          }
        } else {
          try {
            const [newCust] = await Customer.create(
              [
                {
                  tenantId,
                  name: input.customerName,
                  phone: formattedPhone,
                  address: input.customerAddress?.trim() || undefined,
                  isActive: true,
                  stats: {
                    totalVisits: 1,
                    totalSpend: input.paidAmount,
                    outstandingBalance: amountPending,
                    lastVisitAt: new Date(),
                  },
                },
              ],
              { session: dbSession },
            );
            createdOrder.customerId = newCust._id;
            await createdOrder.save({ session: dbSession });
          } catch (createErr: any) {
            if (createErr?.code === 11000 || createErr?.message?.includes("E11000")) {
              const concurrentCust = await Customer.findOne({ tenantId, phone: formattedPhone }).session(dbSession);
              if (concurrentCust) {
                if (input.customerAddress?.trim()) {
                  concurrentCust.address = input.customerAddress.trim();
                }
                concurrentCust.stats.totalVisits = (concurrentCust.stats.totalVisits || 0) + 1;
                concurrentCust.stats.totalSpend = (concurrentCust.stats.totalSpend || 0) + input.paidAmount;
                const netBalanceAdjustment = amountPending - (settledDuesRes.totalSettled || 0);
                concurrentCust.stats.outstandingBalance = (concurrentCust.stats.outstandingBalance || 0) + netBalanceAdjustment;
                concurrentCust.stats.lastVisitAt = new Date();
                await concurrentCust.save({ session: dbSession });
                createdOrder.customerId = concurrentCust._id;
                await createdOrder.save({ session: dbSession });
              } else {
                throw createErr;
              }
            } else {
              throw createErr;
            }
          }
        }
      } else {
        const netBalanceAdjustment =
          amountPending - (settledDuesRes.totalSettled || 0);
        await Customer.findOneAndUpdate(
          { tenantId, name: input.customerName },
          {
            $inc: {
              "stats.totalVisits": 1,
              "stats.totalSpend": input.paidAmount,
              "stats.outstandingBalance": netBalanceAdjustment,
            },
            $set: { "stats.lastVisitAt": new Date() },
          },
          { session: dbSession },
        );
      }

      return { createdOrder, affectedProductsList };
    });

    broadcastUpdate(tenantId, "order_created");
    broadcastUpdate(tenantId, "customer_updated");
    const newOrderDoc = newDoc.createdOrder;
    await triggerLiveRollupSync(tenantId, [newOrderDoc.orderDate || newOrderDoc.createdAt]);

    const staffNamesToSave = extractStaffNamesFromLineItems(newOrderDoc.lineItems || []);
    if (staffNamesToSave.length > 0) {
      after(async () => {
        await saveTenantStaffNames(tenantId, staffNamesToSave);
      });
    }

    const effectiveCreatedOrderDate = newOrderDoc.orderDate || newOrderDoc.createdAt;
    const isCreatedOrderToday = checkIsToday(effectiveCreatedOrderDate);
    const createdTodayPaid = computeOrderTodayPaid(newOrderDoc);

    const createdBillToken = await resolveOrderBillTokenIfEnabled(
      tenantId,
      newOrderDoc.orderNumber,
    );

    return {
      success: true,
      clearedDueOrderIds: input.clearedDueOrderIds,
      updatedProducts: newDoc.affectedProductsList,
      order: {
        id: newOrderDoc.orderNumber,
        billToken: createdBillToken,
        customer: input.customerName,
        type: input.orderType,
        amount: newOrderDoc.totalAmount,
        paid: newOrderDoc.amountPaid,
        status: newOrderDoc.status,
        time: isCreatedOrderToday ? "Today, Just now" : formatOrderTime(effectiveCreatedOrderDate),
        isToday: isCreatedOrderToday,
        isLast24Hours: checkIsLast24Hours(newOrderDoc.createdAt),
        todayPaid: createdTodayPaid,
        createdAt: newOrderDoc.createdAt
          ? new Date(newOrderDoc.createdAt).toISOString()
          : new Date().toISOString(),
        orderDate: newOrderDoc.orderDate
          ? new Date(newOrderDoc.orderDate).toISOString()
          : undefined,
        canEditOrDelete: true,
        isDeleted: false,
        clearedDues: serializeClearedDues(newOrderDoc.clearedDues),
        paymentMode: newOrderDoc.paymentMode,
        advanceAmount:
          newOrderDoc.status === "advance_paid"
            ? newOrderDoc.amountPaid
            : undefined,
        advancePaymentMode:
          newOrderDoc.status === "advance_paid"
            ? (newOrderDoc.paymentMode as DashboardPaymentMode)
            : undefined,
        scheduledFor: newOrderDoc.scheduledFor
          ? new Date(newOrderDoc.scheduledFor).toISOString()
          : undefined,
        scheduledTime: newOrderDoc.scheduledTime || undefined,
        customerPhone: formattedPhone || undefined,
        itemsSummary:
          (newOrderDoc.lineItems || []).map((li: any) => li.name).join(", ") ||
          undefined,
        latestActivityAt: new Date().toISOString(),
        subtotal: newOrderDoc.subtotal ?? newOrderDoc.totalAmount,
        discountType: newOrderDoc.discountType,
        discountValue: newOrderDoc.discountValue,
        discountAmount: newOrderDoc.discountAmount,
        notes: newOrderDoc.notes || undefined,
        recordedBy: newOrderDoc.recordedBy || undefined,
        payments: (newOrderDoc.payments || []).map((p: any) => ({
          amount: p.amount,
          mode: p.mode,
          recordedAt: p.recordedAt
            ? new Date(p.recordedAt).toISOString()
            : new Date().toISOString(),
          recordedBy: p.recordedBy,
          type: p.type || undefined,
        })),
        lineItems: resolveOrderLineItems(newOrderDoc.lineItems, newOrderDoc.returns),
      },
    };
  } catch (error) {
    console.error("Failed to create order:", error);
    return { success: false, error: "Failed to persist order to database" };
  }
}

function buildOrderLookupQuery(
  tenantId: Types.ObjectId | string,
  orderId: string,
) {
  const trimmed = orderId.trim();
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const or: any[] = [
    { orderNumber: trimmed },
    { orderNumber: new RegExp(`(^|\\b|-)${escaped}$`, "i") },
  ];
  if (Types.ObjectId.isValid(trimmed))
    or.unshift({ _id: new Types.ObjectId(trimmed) });
  return { tenantId, $or: or };
}

export async function completeOrderAction(rawInput: unknown): Promise<{
  success: boolean;
  order?: DashboardOrder;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession(session);
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = completeOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { orderId, remainingAmount, paymentMode, notes, allowSellStockUsage, allowUseStockUsage, settlementType, dueDate, dueTime, completionDateTime, lineItemFulfillments } = parseResult.data;
    const completionDateCheck = validatePastOrPresentDate(
      completionDateTime,
      settlementType === "pending_due" ? "Settlement date & time" : "Completion date & time",
    );
    if (completionDateCheck.error) {
      return { success: false, error: completionDateCheck.error };
    }
    await connectToDatabase();

    const tenantId = await resolveTenantId(session, roleSession);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const query = buildOrderLookupQuery(tenantId, orderId);

    const { order, isReplacementOrder, amountToCollect } = await withTransaction<{
      order: any;
      isReplacementOrder: boolean;
      amountToCollect: number;
    }>(async (dbSession) => {
      const order = await Order.findOne(query).session(dbSession);
      if (!order) {
        throw new Error("Order not found");
      }
      if (order.status === "completed" || order.status === "replacement_completed") {
        throw new Error("This order is already marked as completed.");
      }
      if (order.status === "cancelled_refunded" || order.status === "cancelled_converted") {
        throw new Error("Cannot complete an order that has been cancelled or refunded.");
      }

      const isReplacementOrder =
        order.status === "replacement_pending" || order.status === "replacement";

      // Validate stock for all unfulfilled products and package products before allowing completion!
      if (order.lineItems && order.lineItems.length > 0) {
        for (const item of order.lineItems) {
          if (!item.fulfilled) {
            if (
              item.itemType === "product" &&
              Types.ObjectId.isValid(item.itemId)
            ) {
              const prod = await Product.findOne({ _id: item.itemId, tenantId }).session(dbSession);
              const qty = item.quantity || 1;
              const availableSell = prod?.sellStock || 0;
              const availableUse = prod?.useStock || 0;
              const totalAvailable = allowUseStockUsage ? (availableSell + availableUse) : availableSell;
              if (!prod || totalAvailable < qty) {
                const available = allowUseStockUsage ? totalAvailable : availableSell;
                throw new Error(`Cannot complete delivery: Product "${item.name}" is out of stock (${available} available, ${qty} needed). Please stock in first before completing delivery.`);
              }
            } else if (
              item.itemType === "package" &&
              Types.ObjectId.isValid(item.itemId)
            ) {
              const stockCheck = await checkPackageProductsAvailability(
                tenantId,
                item.itemId,
                item.quantity || 1,
                dbSession,
                allowSellStockUsage === true,
              );
              if (!stockCheck.available) {
                const missingDesc = stockCheck.missing
                  .map(
                    (m) =>
                      `"${m.name}" (${m.available} available, ${m.needed} needed)`,
                  )
                  .join(", ");
                throw new Error(`Cannot complete delivery: Package "${item.name}" requires products: ${missingDesc}. Please stock in first${stockCheck.needsSellStock ? " or open a unit from sealed stock" : ""}.`);
              }
            } else if (
              item.itemType === "service" &&
              Types.ObjectId.isValid(item.itemId)
            ) {
              const stockCheck = await checkServiceProductsAvailability(
                tenantId,
                item.itemId,
                item.quantity || 1,
                dbSession,
                allowSellStockUsage === true,
              );
              if (!stockCheck.available) {
                const missingDesc = stockCheck.missing
                  .map(
                    (m) =>
                      `"${m.name}" (${m.available} available, ${m.needed} needed)`,
                  )
                  .join(", ");
                throw new Error(`Cannot complete service: Service "${item.name}" requires products: ${missingDesc}. Please stock in first${stockCheck.needsSellStock ? " or open a unit from sealed stock" : ""}.`);
              }
            }
          }
        }
      }

      // Default remaining balance from current total, paid, and return due deductions
      const totalDueDeduction = (order.returns || []).reduce((sum: number, r: any) => {
        if (typeof r.dueDeduction === "number") return sum + r.dueDeduction;
        return sum + (r.refundMode === "reduce_due" ? (r.refundAmount || 0) : 0);
      }, 0);
      const defaultRemaining = Math.max(0, order.totalAmount - order.amountPaid - totalDueDeduction);
      const amountToCollect =
        remainingAmount !== undefined ? remainingAmount : defaultRemaining;

      const validCompletionDate = completionDateCheck.date ?? new Date();

      const isPendingDue = settlementType === "pending_due";

      if (isPendingDue) {
        // Customer takes service/product, but does not clear full remaining balance.
        // Record partial/collected payment if any:
        if (amountToCollect > 0) {
          order.amountPaid += amountToCollect;
          order.payments.push({
            amount: amountToCollect,
            mode: paymentMode,
            recordedAt: validCompletionDate,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "settlement",
          });
          order.paymentMode = paymentMode;
        }

        const remainingPending = Math.max(0, order.totalAmount - order.amountPaid - totalDueDeduction);
        if (remainingPending > 0) {
          order.amountPending = remainingPending;
          order.status = "created"; // In Galla, pending payment due orders use status 'created'
          if (dueDate) {
            const parsedDueDate = new Date(dueDate);
            if (!isNaN(parsedDueDate.getTime())) {
              order.scheduledFor = parsedDueDate;
              order.scheduledTime = dueTime?.trim() || undefined;
            }
          }
        } else {
          // If collected amount covered the full balance
          order.amountPending = 0;
          order.status = isReplacementOrder ? "replacement_completed" : "completed";
          order.completedAt = validCompletionDate;
        }
      } else {
        // Standard "Complete" settlement
        // If counter adjusted the remaining price (e.g. concession discount or extra charge)
        if (remainingAmount !== undefined && remainingAmount !== defaultRemaining) {
          if (amountToCollect < defaultRemaining) {
            const concession = defaultRemaining - amountToCollect;
            order.discountAmount = (order.discountAmount || 0) + concession;
            order.discountType = "flat";
            order.discountValue = order.discountAmount;
            order.totalAmount = Math.max(0, (order.totalAmount || 0) - concession);

            if (Array.isArray(order.lineItems) && order.lineItems.length > 0 && concession > 0) {
              const totalLineFinal = order.lineItems.reduce(
                (sum: number, li: any) =>
                  sum +
                  (typeof li.finalPrice === "number"
                    ? li.finalPrice
                    : (li.unitPrice || 0) * (li.quantity || 1)),
                0,
              );
              let remConcession = concession;
              order.lineItems.forEach((li: any, idx: number) => {
                const curFinal =
                  typeof li.finalPrice === "number"
                    ? li.finalPrice
                    : (li.unitPrice || 0) * (li.quantity || 1);
                const share =
                  idx === order.lineItems.length - 1
                    ? Math.min(curFinal, remConcession)
                    : totalLineFinal > 0
                      ? Math.min(curFinal, Math.round(concession * (curFinal / totalLineFinal)))
                      : 0;
                remConcession = Math.max(0, remConcession - share);
                li.discount = (li.discount || 0) + share;
                li.finalPrice = Math.max(0, curFinal - share);
              });
              order.markModified("lineItems");
            }
          } else {
            const extraAdded = amountToCollect - defaultRemaining;
            order.totalAmount = (order.totalAmount || 0) + extraAdded;
          }
        }

        if (amountToCollect > 0) {
          order.amountPaid += amountToCollect;
          order.payments.push({
            amount: amountToCollect,
            mode: paymentMode,
            recordedAt: validCompletionDate,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "settlement",
          });
          order.paymentMode = paymentMode;
        }

        order.amountPending = 0;
        order.status = isReplacementOrder ? "replacement_completed" : "completed";
        order.completedAt = validCompletionDate;
      }

      if (notes?.trim()) {
        order.notes = order.notes
          ? `${order.notes} | ${notes.trim()}`
          : notes.trim();
      }

      // Update customer stats
      const custFilter = order.customerId
        ? { _id: order.customerId, tenantId }
        : order.customerSnapshot?.phone
          ? (() => {
              const cleanPhone = formatPhoneNumber(order.customerSnapshot.phone);
              const rawDigits = cleanPhone.replace(/\D/g, "").slice(-10);
              return {
                tenantId,
                $or: [
                  { phone: cleanPhone },
                  ...(rawDigits.length === 10
                    ? [{ phone: rawDigits }, { phone: order.customerSnapshot.phone }]
                    : [{ phone: order.customerSnapshot.phone }]),
                ],
              };
            })()
          : null;

      if (custFilter) {
        const balanceReduction = isPendingDue
          ? Math.min(amountToCollect, defaultRemaining)
          : defaultRemaining;
        await Customer.findOneAndUpdate(
          custFilter,
          {
            $inc: {
              "stats.totalSpend": amountToCollect,
              "stats.outstandingBalance": -balanceReduction,
            },
          },
          { session: dbSession },
        );
      }

      // Apply optional staff & partial product unit selections captured at completion time
      if (
        lineItemFulfillments &&
        lineItemFulfillments.length > 0 &&
        order.lineItems &&
        order.lineItems.length > 0
      ) {
        for (const f of lineItemFulfillments) {
          const targetItem = order.lineItems[f.lineItemIndex];
          if (!targetItem) continue;

          if (f.staffName !== undefined) {
            targetItem.staffName = f.staffName.trim() || undefined;
          }

          if (
            f.packageStaffAssignments &&
            targetItem.itemType === "package"
          ) {
            // Hydrate packageDetails components from PackageTemplate if historical order lacked them
            if (
              (!targetItem.packageDetails ||
                !Array.isArray(targetItem.packageDetails.components) ||
                targetItem.packageDetails.components.length === 0) &&
              Types.ObjectId.isValid(targetItem.itemId)
            ) {
              const pkgTmpl = await PackageTemplate.findOne({
                _id: targetItem.itemId,
                tenantId,
              }).session(dbSession);
              if (pkgTmpl && Array.isArray(pkgTmpl.services)) {
                targetItem.packageDetails = {
                  templateId: pkgTmpl._id,
                  isCustomized: false,
                  components: pkgTmpl.services.map((s: any) => ({
                    serviceId: s.serviceId,
                    name: s.name,
                    componentPrice: s.componentPrice || 0,
                  })),
                };
              }
            }

            if (targetItem.packageDetails?.components) {
              for (const comp of targetItem.packageDetails.components) {
                const compSvcId = comp.serviceId ? String(comp.serviceId) : "";
                if (compSvcId && f.packageStaffAssignments[compSvcId] !== undefined) {
                  comp.staffName = f.packageStaffAssignments[compSvcId].trim() || undefined;
                } else if (f.staffName !== undefined && !comp.staffName) {
                  comp.staffName = f.staffName.trim() || undefined;
                }
              }
            }
          }

          if (f.selectedUnits !== undefined) {
            targetItem.selectedUnits = f.selectedUnits
              .filter((u) => Types.ObjectId.isValid(u.productId))
              .map((u) => ({
                productId: new Types.ObjectId(u.productId),
                productName: u.productName,
                unitNumber: u.unitNumber,
                unitId:
                  u.unitId && Types.ObjectId.isValid(u.unitId)
                    ? new Types.ObjectId(u.unitId)
                    : undefined,
                staffName: u.staffName || targetItem.staffName,
                serviceId:
                  u.serviceId && Types.ObjectId.isValid(u.serviceId)
                    ? new Types.ObjectId(u.serviceId)
                    : undefined,
                serviceName: u.serviceName,
              }));
          }
        }
        order.markModified("lineItems");
      }

      // Mark line items fulfilled & deduct stock upon customer pickup for backordered / pre-ordered / replacement products & packages
      const affectedProductNames = new Set<string>();
      const newlyFulfilledItems: any[] = [];
      if (order.lineItems && order.lineItems.length > 0) {
        for (const item of order.lineItems) {
          if (!item.fulfilled) {
            newlyFulfilledItems.push(item);
            if (
              item.itemType === "product" &&
              Types.ObjectId.isValid(item.itemId)
            ) {
              const prod = await Product.findOne({ _id: item.itemId, tenantId }).session(dbSession);
              if (prod) {
                const qty = item.quantity || 1;
                const availableStock = typeof prod.stock === "number" ? prod.stock : Math.max(0, (prod as any).sellStock || 0);
                if (availableStock < qty) {
                  throw new Error(`Insufficient stock for "${prod.name}".`);
                }
                prod.stock = availableStock - qty;
                await prod.save({ session: dbSession });
                affectedProductNames.add(prod.name);
              }
            } else if (
              item.itemType === "package" &&
              Types.ObjectId.isValid(item.itemId)
            ) {
              await deductPackageProductsFromStock(
                tenantId,
                item.itemId,
                item.quantity || 1,
                dbSession,
                order._id,
                order.orderNumber,
                allowSellStockUsage === true,
              );
              const consolidated = await getPackageConsolidatedProducts(
                tenantId,
                item.itemId,
                item.quantity || 1,
                dbSession,
              );
              for (const pr of consolidated) {
                affectedProductNames.add(pr.name);
              }
            } else if (
              item.itemType === "service" &&
              Types.ObjectId.isValid(item.itemId)
            ) {
              await deductServiceProductsFromStock(
                tenantId,
                item.itemId,
                item.quantity || 1,
                dbSession,
                order._id,
                order.orderNumber,
                allowSellStockUsage === true,
              );
              const srv = await Service.findOne({
                _id: item.itemId,
                tenantId,
              }).session(dbSession);
              if (srv && srv.products) {
                for (const pr of srv.products) {
                  affectedProductNames.add(pr.name);
                }
              }
            }
          }
          item.fulfilled = true;
        }
      }

      // Attribute customer count and costs to open units ONLY for newly fulfilled service/package items
      if (newlyFulfilledItems.length > 0) {
        await attributeServiceProductUnits(
          newlyFulfilledItems,
          order.subtotal || order.totalAmount,
          order.discountAmount || 0,
          tenantId,
          dbSession
        );
      }

      for (const pName of affectedProductNames) {
        await cleanupProductBatchNames(tenantId, pName, dbSession);
      }

      // For replacement orders only: mark linked CustomerReplacement records completed after stock validation
      if (isReplacementOrder) {
        await CustomerReplacement.updateMany(
          {
            tenantId,
            $or: [{ orderId: order._id }, { orderNumber: order.orderNumber }],
            status: { $in: ["pending_dealer", "arrived_call_client"] },
          },
          {
            $set: {
              status: "completed",
              pendingQuantity: 0,
              completedAt: validCompletionDate,
            },
          },
          { session: dbSession }
        );
      }

      await order.save({ session: dbSession });
      return { order, isReplacementOrder, amountToCollect };
    });

    broadcastUpdate(tenantId, "order_completed");
    if (isReplacementOrder) {
      broadcastUpdate(tenantId, "customer_replacement_updated");
    }
    await triggerLiveRollupSync(tenantId, [
      order.orderDate || order.createdAt,
      order.completedAt,
      ...(order.payments || []).map((p: any) => p.recordedAt),
    ]);
    const settledStaffNames = extractStaffNamesFromLineItems(order.lineItems || []);
    if (settledStaffNames.length > 0) {
      after(async () => {
        await saveTenantStaffNames(tenantId, settledStaffNames);
      });
    }

    const mappedType = mapOrderType(order.orderType);

    const hasAdvance = Boolean(
      order.payments &&
      order.payments.length > 1 &&
      order.payments[0].amount < order.totalAmount,
    );
    const calculatedTodayPaid = computeOrderTodayPaid(order);
    const hasTodayPayment = Boolean(
      order.payments && Array.isArray(order.payments) && order.payments.some((p: any) => p.recordedAt && checkIsToday(p.recordedAt)),
    );
    const hasLast24hPayment = Boolean(
      order.payments && Array.isArray(order.payments) && order.payments.some((p: any) => p.recordedAt && checkIsLast24Hours(p.recordedAt)),
    );
    const effectiveSettleOrderDate = order.orderDate || order.createdAt;
    const orderIsToday =
      checkIsToday(effectiveSettleOrderDate) ||
      Boolean(order.completedAt && checkIsToday(order.completedAt)) ||
      hasTodayPayment;
    const orderIsLast24h =
      checkIsLast24Hours(order.createdAt) ||
      Boolean(order.completedAt && checkIsLast24Hours(order.completedAt)) ||
      hasLast24hPayment;

    const settledBillToken = await resolveOrderBillTokenIfEnabled(
      tenantId,
      order.orderNumber,
    );

    return {
      success: true,
      order: {
        id: order.orderNumber,
        billToken: settledBillToken,
        customer: order.customerSnapshot?.name || "Walk-in Customer",
        type: mappedType,
        amount: order.totalAmount,
        paid: order.amountPaid,
        status: order.status,
        time: formatOrderTime(effectiveSettleOrderDate),
        lastUpdatedTime: "Today, Just now",
        isToday: orderIsToday,
        isLast24Hours: orderIsLast24h,
        canEditOrDelete: canOrderBeModified24h(order).allowed,
        orderDate: order.orderDate
          ? new Date(order.orderDate).toISOString()
          : undefined,
        clearedDues: serializeClearedDues(order.clearedDues),
        todayPaid: calculatedTodayPaid,
        completedAt: order.completedAt
          ? new Date(order.completedAt).toISOString()
          : undefined,
        createdAt: order.createdAt
          ? new Date(order.createdAt).toISOString()
          : new Date().toISOString(),
        paymentMode: order.paymentMode,
        advanceAmount: hasAdvance ? order.payments[0].amount : undefined,
        advancePaymentMode: hasAdvance
          ? (order.payments[0].mode as DashboardPaymentMode)
          : undefined,
        scheduledFor: order.scheduledFor
          ? new Date(order.scheduledFor).toISOString()
          : undefined,
        scheduledTime: order.scheduledTime || undefined,
        customerPhone: order.customerSnapshot?.phone || undefined,
        customerAddress: order.customerSnapshot?.address || undefined,
        itemsSummary:
          (order.lineItems || []).map((li: any) => li.name).join(", ") ||
          undefined,
        latestActivityAt: order.completedAt
          ? new Date(order.completedAt).toISOString()
          : new Date().toISOString(),
        subtotal: order.subtotal ?? order.totalAmount,
        discountType: order.discountType,
        discountValue: order.discountValue,
        discountAmount: order.discountAmount,
        notes: order.notes || undefined,
        recordedBy: order.recordedBy || undefined,
        payments: (order.payments || []).map((p: any) => ({
          amount: p.amount,
          mode: p.mode,
          recordedAt: p.recordedAt
            ? new Date(p.recordedAt).toISOString()
            : new Date().toISOString(),
          recordedBy: p.recordedBy,
          type: p.type || undefined,
        })),
        lineItems: resolveOrderLineItems(order.lineItems, order.returns),
        returns: Array.isArray(order.returns)
          ? order.returns.map((r: any) => ({
              returnNumber: r.returnNumber,
              lineItemId: r.lineItemId ? r.lineItemId.toString() : undefined,
              lineItemIndex: typeof r.lineItemIndex === "number" ? r.lineItemIndex : 0,
              productId: r.productId ? r.productId.toString() : undefined,
              productName: r.productName,
              quantity: r.quantity,
              unitPrice: r.unitPrice,
              refundAmount: r.refundAmount,
              dueDeduction:
                typeof r.dueDeduction === "number"
                  ? r.dueDeduction
                  : r.refundMode === "reduce_due"
                    ? r.refundAmount || 0
                    : 0,
              cashRefund:
                typeof r.cashRefund === "number"
                  ? r.cashRefund
                  : r.refundMode !== "reduce_due" && r.customerResolution === "refund"
                    ? r.refundAmount || 0
                    : 0,
              returnCondition: r.returnCondition,
              customerResolution: r.customerResolution,
              refundMode: r.refundMode,
              returnedAt: r.returnedAt ? new Date(r.returnedAt).toISOString() : undefined,
            }))
          : undefined,
      },
    };
  } catch (error) {
    console.error("Failed to complete order:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to mark order as completed",
    };
  }
}

export async function rescheduleOrderAction(rawInput: unknown): Promise<{
  success: boolean;
  order?: DashboardOrder;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = rescheduleOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { orderId, newDate, newTime } = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const query = buildOrderLookupQuery(tenantId, orderId);

    const parsedScheduledDate = new Date(newDate);
    if (isNaN(parsedScheduledDate.getTime())) {
      return { success: false, error: "Invalid booking date" };
    }

    const order = await withTransaction(async (dbSession) => {
      const orderDoc = await Order.findOne(query).session(dbSession);
      if (!orderDoc) {
        throw new Error("Order not found");
      }

      orderDoc.scheduledFor = parsedScheduledDate;
      if (newTime !== undefined) {
        orderDoc.scheduledTime = newTime.trim() || undefined;
      }
      await orderDoc.save({ session: dbSession });

      // Also sync expectedDate on any matching CustomerReplacement record atomically
      await CustomerReplacement.updateMany(
        {
          tenantId,
          $or: [{ orderId: orderDoc._id }, { orderNumber: orderDoc.orderNumber }],
        },
        {
          $set: { expectedDate: parsedScheduledDate },
        },
        { session: dbSession },
      );

      return orderDoc;
    });

    broadcastUpdate(tenantId, "order_updated");
    broadcastUpdate(tenantId, "customer_replacement_updated");

    const mappedType = mapOrderType(order.orderType);
    const rescheduledBillToken = await resolveOrderBillTokenIfEnabled(
      tenantId,
      order.orderNumber,
    );

    return {
      success: true,
      order: {
        id: order.orderNumber,
        billToken: rescheduledBillToken,
        customer: order.customerSnapshot?.name || "Walk-in Customer",
        customerPhone: order.customerSnapshot?.phone || undefined,
        type: mappedType,
        amount: order.totalAmount,
        paid: order.amountPaid,
        status: order.status,
        time: formatOrderTime(order.orderDate || order.createdAt),
        orderDate: (order.orderDate || order.createdAt)
          ? new Date(order.orderDate || order.createdAt).toISOString()
          : undefined,
        lastUpdatedTime: "Today, Just now",
        isToday: true,
        isLast24Hours: true,
        createdAt: order.createdAt
          ? new Date(order.createdAt).toISOString()
          : new Date().toISOString(),
        paymentMode: order.paymentMode,
        advanceAmount:
          order.status === "advance_paid" ? order.amountPaid : undefined,
        scheduledFor: order.scheduledFor
          ? new Date(order.scheduledFor).toISOString()
          : undefined,
        scheduledTime: order.scheduledTime || undefined,
        itemsSummary:
          (order.lineItems || []).map((li: any) => li.name).join(", ") ||
          undefined,
        latestActivityAt: new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error("Failed to reschedule order:", error);
    return {
      success: false,
      error: "Failed to update booking date in database",
    };
  }
}

export async function refundOrderAction(rawInput: unknown): Promise<{
  success: boolean;
  order?: DashboardOrder;
  linkedOrders?: DashboardOrder[];
  newExpense?: DashboardExpense;
  updatedProducts?: DashboardProduct[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = refundOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { orderId, refundAmount, refundMode, refundDate: rawRefundDate, refundReason } =
      parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const query = buildOrderLookupQuery(tenantId, orderId);

    const initialOrder = await Order.findOne(query);
    if (!initialOrder) {
      return { success: false, error: "Order not found" };
    }

    if (initialOrder.status === "cancelled_refunded") {
      return {
        success: false,
        error: "This order is already marked as refunded",
      };
    }

    const initialPurchaseDate = initialOrder.orderDate || initialOrder.createdAt;
    const refundDateCheck = rawRefundDate
      ? validateBoundedRefundTimestamp(rawRefundDate, initialPurchaseDate, { futureToleranceMs: 5_000 })
      : { valid: true, clampedDate: new Date() };
    if (!refundDateCheck.valid || !refundDateCheck.clampedDate) {
      return { success: false, error: refundDateCheck.reason || "Invalid Refund date & time." };
    }
    const effectiveRefundDate = refundDateCheck.clampedDate;

    const {
      order,
      newExpense,
      updatedProductsList,
      updatedLinkedOrders,
      remainingPaid,
      advancePaidAmount,
      purchaseDate,
    } = await withTransaction(async (dbSession) => {
      const order = await Order.findOne(query).session(dbSession);
      if (!order) {
        throw new Error("Order not found");
      }

      if (order.status === "cancelled_refunded") {
        throw new Error("This order is already marked as refunded");
      }

      const wasCompleted = order.status === "completed";
      const prevPending = order.amountPending || 0;
      const purchaseDate = order.orderDate || order.createdAt || effectiveRefundDate;

      // Strict IST calendar day comparison: only purchaseDay === refundDay reduces purchase-day income.
      const isSameDay = isSameCalendarDayIST(purchaseDate, effectiveRefundDate);

      // Record formal refund details in order
      order.refundDetails = {
        refundAmount,
        refundMode,
        refundReason: refundReason?.trim() || undefined,
        refundedAt: effectiveRefundDate,
        refundedBy: userRole === "staff" ? "staff" : "owner",
      };

      const totalPaid = (order.payments || [])
        .filter((p: any) => p.amount > 0 && p.type !== "refund")
        .reduce((sum: number, p: any) => sum + p.amount, 0) || order.amountPaid;

      const priorCashRefunds = (order.returns || []).reduce((sum: number, r: any) => {
        if (typeof r.cashRefund === "number") return sum + r.cashRefund;
        return sum + (r.refundMode !== "reduce_due" && r.customerResolution === "refund" ? (r.refundAmount || 0) : 0);
      }, 0);

      const remainingPaid = Math.max(0, totalPaid - priorCashRefunds);
      const wasAdvance = totalPaid < order.totalAmount;
      const advancePaidAmount = wasAdvance ? totalPaid : undefined;

      // ponytail: order.amountPaid is kept untouched as permanent record of original checkout.
      // Refund amounts are recorded in order.refundDetails and order.payments.

      let newExpense: DashboardExpense | undefined = undefined;

      if (refundAmount > 0) {
        const { fullNumber: expenseNumber } = await Counter.getNextSequence({
          tenantId,
          type: "expense",
          date: effectiveRefundDate,
          session: dbSession,
        });
        const [expenseDoc] = await Expense.create(
          [
            {
              tenantId,
              expenseNumber,
              title: `Customer Refund — Order ${formatDisplayNumber(order.orderNumber)} (${order.customerSnapshot?.name || "Customer"})`,
              category: "refund",
              amount: refundAmount,
              paymentMode: refundMode,
              linkedOrderId: order._id,
              recipient: order.customerSnapshot?.name || undefined,
              notes:
                refundReason || `Refund processed for order ${formatDisplayNumber(order.orderNumber)}`,
              expenseDate: effectiveRefundDate,
              recordedBy: userRole === "staff" ? "staff" : "owner",
              isSameDay,
            },
          ],
          { session: dbSession },
        );

        const expDate = expenseDoc.expenseDate ? new Date(expenseDoc.expenseDate) : effectiveRefundDate;
        newExpense = {
          id: expenseDoc._id.toString(),
          expenseNumber: expenseDoc.expenseNumber,
          desc: expenseDoc.title,
          amount: expenseDoc.amount,
          category: "Refund",
          time: formatOrderTime(expDate),
          isToday: checkIsToday(expDate),
          isSameDay,
          paymentMode: refundMode,
          recordedBy: userRole === "staff" ? "staff" : "owner",
          linkedOrderId: order._id.toString(),
          createdAt: expDate.toISOString(),
        };
      }

      // Restock any physical products in the order
      const updatedProductsList: DashboardProduct[] = [];
      if (order.lineItems && order.lineItems.length > 0) {
        for (let idx = 0; idx < order.lineItems.length; idx++) {
          const item = order.lineItems[idx];
          if (item.itemType === "product") {
            const unreturnedQty = (item.quantity || 1) - (item.returnedQuantity || 0);
            if (unreturnedQty > 0) {
              const product = await Product.findOne({
                _id: item.itemId,
                tenantId,
              }).session(dbSession);
              if (product) {
                product.sellStock = (product.sellStock || 0) + unreturnedQty;
                await product.save({ session: dbSession });
                await cleanupProductBatchNames(tenantId, product.name, dbSession);
                updatedProductsList.push({
                  id: product._id.toString(),
                  name: product.name,
                  category: product.category,
                  sell: product.sellStock,
                  use: product.useStock,
                  defectiveStock: product.defectiveStock || 0,
                  price: product.expectedSellPrice,
                  purchaseCost: product.purchaseCost,
                  lowStockThreshold: product.lowStockThreshold,
                  description: product.description,
                  barcode: product.barcode,
                  isActive: product.isActive,
                });
              }
              item.returnedQuantity = item.quantity;
              item.returnCondition = "restocked";

              order.returns = order.returns || [];
              order.returns.push({
                returnNumber: `CRET-${Date.now()}-${idx}`,
                lineItemId: item._id,
                lineItemIndex: idx,
                productId: product?._id,
                productName: item.name,
                quantity: unreturnedQty,
                unitPrice: typeof item.unitPrice === "number" ? item.unitPrice : 0,
                refundAmount: Math.floor((item.unitPrice || 0) * unreturnedQty),
                dueDeduction: 0,
                cashRefund: Math.floor((item.unitPrice || 0) * unreturnedQty),
                returnCondition: "restocked",
                customerResolution: "refund",
                refundMode: refundMode,
                restockLocation: "sellStock",
                isSameDayReturn: isSameDay,
                notes: refundReason || "Full order refund restock",
                recordedBy: userRole === "staff" ? "staff" : "owner",
                returnedAt: effectiveRefundDate,
              });
            }
          }
        }
      }

      if (wasCompleted) {
        await revertServiceProductUnits(
          order.lineItems,
          order.subtotal || order.totalAmount,
          order.discountAmount || 0,
          tenantId,
          dbSession
        );
      }

      if (!order.payments) order.payments = [];
      order.payments.push({
        amount: -refundAmount,
        mode: refundMode as any,
        notes: `Order refund: ${refundReason || "Full refund & items restocked"}`,
        recordedBy: userRole === "staff" ? "staff" : "owner",
        type: "refund",
        recordedAt: effectiveRefundDate,
      });

      order.markModified("lineItems");
      order.markModified("returns");
      order.markModified("payments");

      order.amountPending = 0;
      order.status = "cancelled_refunded";

      await order.save({ session: dbSession });

      const updatedLinkedOrders: DashboardOrder[] = [];

      // Auto-cancel and refund any linked customer replacements and replacement orders
      try {
        const orderNumDisplay = formatDisplayNumber(order.orderNumber);
        const linkedCRs = await CustomerReplacement.find({
          tenantId,
          $or: [
            { orderId: order._id },
            { notes: new RegExp(orderNumDisplay, "i") },
          ],
          status: { $in: ["pending_dealer", "arrived_call_client"] },
        }).session(dbSession);
        for (const cr of linkedCRs) {
          cr.status = "cancelled";
          const cancelNote = `[Auto-Cancelled] Original Order #${orderNumDisplay} was refunded.`;
          cr.notes = cr.notes ? `${cr.notes}\n${cancelNote}` : cancelNote;
          await cr.save({ session: dbSession });
        }

        // Extract any replacement order numbers mentioned in original order notes (e.g. "[Replacement Order #P-2610-0013 Handed]")
        const repOrderNumsFromNotes = (order.notes || "").match(/\[Replacement Order #(P-[\w-]+)/gi)
          ?.map((m: string) => m.replace(/\[Replacement Order #/i, "").trim()) || [];
        const crOrderIds = linkedCRs.map((cr) => cr.orderId).filter(Boolean);

        const linkedReplacementOrders = await Order.find({
          tenantId,
          _id: { $ne: order._id },
          status: { $in: ["replacement_pending", "replacement", "replacement_completed"] },
          $or: [
            { notes: new RegExp(orderNumDisplay, "i") },
            { notes: new RegExp(order.orderNumber, "i") },
            ...(repOrderNumsFromNotes.length > 0 ? [
              { orderNumber: { $in: repOrderNumsFromNotes.map((n: string) => new RegExp(n, "i")) } }
            ] : []),
            ...(crOrderIds.length > 0 ? [{ _id: { $in: crOrderIds } }] : []),
          ],
        }).session(dbSession);

        for (const repOrder of linkedReplacementOrders) {
          repOrder.status = "cancelled_refunded";
          const cancelNote = `[Auto-Cancelled] Original Order #${orderNumDisplay} was refunded.`;
          repOrder.notes = repOrder.notes ? `${repOrder.notes}\n${cancelNote}` : cancelNote;
          repOrder.refundDetails = {
            refundAmount: 0,
            refundMode: refundMode,
            refundReason: `Auto-refunded: Original Order #${orderNumDisplay} was refunded.`,
            refundedAt: effectiveRefundDate,
            refundedBy: userRole === "staff" ? "staff" : "owner",
          };
          if (repOrder.lineItems) {
            repOrder.lineItems.forEach((li: any) => {
              li.returnedQuantity = li.quantity;
              li.returnCondition = "restocked";
            });
            repOrder.markModified("lineItems");
          }
          repOrder.markModified("refundDetails");
          repOrder.markModified("notes");
          await repOrder.save({ session: dbSession });

          const mappedRepType = mapOrderType(repOrder.orderType);
          const repEffectiveDate = repOrder.orderDate || repOrder.createdAt;
          updatedLinkedOrders.push({
            id: repOrder.orderNumber,
            customer: repOrder.customerSnapshot?.name || (repOrder as any).customer || "Walk-in Customer",
            customerPhone: repOrder.customerSnapshot?.phone || (repOrder as any).customerPhone,
            type: mappedRepType,
            time: formatOrderTime(repEffectiveDate),
            lastUpdatedTime: formatOrderTime(effectiveRefundDate),
            amount: repOrder.totalAmount,
            paid: repOrder.amountPaid,
            todayPaid: 0,
            paymentMode: repOrder.paymentMode,
            status: "cancelled_refunded",
            lineItems: resolveOrderLineItems(repOrder.lineItems, repOrder.returns),
            notes: repOrder.notes,
            refundAmount: 0,
            refundMode: refundMode,
            refundReason: repOrder.refundDetails?.refundReason,
            isToday: checkIsToday(repEffectiveDate) || checkIsToday(effectiveRefundDate),
            isLast24Hours: checkIsLast24Hours(repOrder.createdAt) || checkIsLast24Hours(effectiveRefundDate),
            createdAt: repOrder.createdAt ? new Date(repOrder.createdAt).toISOString() : new Date().toISOString(),
            orderDate: repEffectiveDate ? new Date(repEffectiveDate).toISOString() : undefined,
            refundedAt: effectiveRefundDate.toISOString(),
            latestActivityAt: effectiveRefundDate.toISOString(),
          });
        }

        // If the refunded order was itself a replacement order, add a note to the original order
        const origMatch = (order.notes || "").match(/\(Original Order #(P-[\w-]+)\)/i);
        if (origMatch && origMatch[1]) {
          const origDisplayNum = origMatch[1];
          const origOrder = await Order.findOne({
            tenantId,
            orderNumber: new RegExp(origDisplayNum + "$", "i"),
          }).session(dbSession);
          if (origOrder) {
            const noteText = `[Replacement Order #${orderNumDisplay} Refunded]`;
            if (!origOrder.notes?.includes(noteText)) {
              origOrder.notes = origOrder.notes ? `${origOrder.notes}\n${noteText}` : noteText;
              origOrder.markModified("notes");
              await origOrder.save({ session: dbSession });
            }
          }
        }
      } catch (cancelErr) {
        console.error("[AutoCancelReplacements Error]:", cancelErr);
      }

      // Adjust customer lifetime stats
      if (order.customerSnapshot?.phone) {
        const cleanPhone = formatPhoneNumber(order.customerSnapshot.phone);
        const rawDigits = cleanPhone.replace(/\D/g, "").slice(-10);
        await Customer.findOneAndUpdate(
          {
            tenantId,
            $or: [
              { phone: cleanPhone },
              ...(rawDigits.length === 10
                ? [{ phone: rawDigits }, { phone: order.customerSnapshot.phone }]
                : [{ phone: order.customerSnapshot.phone }]),
            ],
          },
          {
            // ponytail: Store footfall visits represent physical visits that genuinely occurred; refunds adjust spend/balance but do not deduct totalVisits.
            $inc: {
              "stats.totalSpend": -Math.min(remainingPaid, refundAmount),
              "stats.outstandingBalance": -prevPending,
            },
          },
          { session: dbSession },
        );
      }

      return {
        order,
        newExpense,
        updatedProductsList,
        updatedLinkedOrders,
        isSameDay,
        remainingPaid,
        advancePaidAmount,
        purchaseDate,
      };
    });

    try {
      broadcastUpdate(tenantId, "order_refunded");
      if (updatedProductsList.length > 0) {
        broadcastUpdate(tenantId, "inventory_updated");
        broadcastUpdate(tenantId, "order_returned");
      }
      await triggerLiveRollupSync(tenantId, [
        purchaseDate,
        effectiveRefundDate,
        order.createdAt,
        ...(order.payments || []).map((p: any) => p.recordedAt),
      ]);
    } catch (revalErr) {
      console.warn("post-refund sync warning:", revalErr);
    }

    const mappedType = mapOrderType(order.orderType);
    const hasTodayPayment = Boolean(
      order.payments && Array.isArray(order.payments) && order.payments.some((p: any) => p.recordedAt && checkIsToday(p.recordedAt)),
    );
    const hasLast24hPayment = Boolean(
      order.payments && Array.isArray(order.payments) && order.payments.some((p: any) => p.recordedAt && checkIsLast24Hours(p.recordedAt)),
    );
    const computedTodayPaid = computeOrderTodayPaid(order);
    const refundedOrderIsToday =
      checkIsToday(purchaseDate) || checkIsToday(effectiveRefundDate) || hasTodayPayment;
    const refundedOrderIsLast24h =
      checkIsLast24Hours(order.createdAt) || checkIsLast24Hours(effectiveRefundDate) || hasLast24hPayment;

    const refundedBillToken = await resolveOrderBillTokenIfEnabled(
      tenantId,
      order.orderNumber,
    );

    const result: {
      success: boolean;
      order: DashboardOrder;
      linkedOrders?: DashboardOrder[];
      newExpense?: DashboardExpense;
      updatedProducts?: DashboardProduct[];
    } = {
      success: true,
      order: {
        id: order.orderNumber,
        billToken: refundedBillToken,
        customer: order.customerSnapshot?.name || "Walk-in Customer",
        type: mappedType,
        amount: order.totalAmount,
        paid: order.amountPaid,
        todayPaid: computedTodayPaid,
        status: "cancelled_refunded",
        time: formatOrderTime(purchaseDate),
        lastUpdatedTime: formatOrderTime(effectiveRefundDate),
        isToday: refundedOrderIsToday,
        isLast24Hours: refundedOrderIsLast24h,
        createdAt: order.createdAt
          ? new Date(order.createdAt).toISOString()
          : new Date().toISOString(),
        orderDate: purchaseDate
          ? new Date(purchaseDate).toISOString()
          : undefined,
        refundedAt: order.refundDetails?.refundedAt
          ? new Date(order.refundDetails.refundedAt).toISOString()
          : effectiveRefundDate.toISOString(),
        latestActivityAt: effectiveRefundDate.toISOString(),
        refundAmount: refundAmount,
        refundReason:
          order.refundDetails?.refundReason ||
          refundReason?.trim() ||
          undefined,
        paymentMode: order.paymentMode,
        refundMode: refundMode,
        advanceAmount: advancePaidAmount,
        scheduledFor: order.scheduledFor
          ? new Date(order.scheduledFor).toISOString()
          : undefined,
        customerPhone: order.customerSnapshot?.phone || undefined,
        lineItems: resolveOrderLineItems(order.lineItems, order.returns),
        payments: (order.payments || []).map((p: any) => ({
          amount: p.amount,
          mode: p.mode,
          notes: p.notes,
          recordedAt: p.recordedAt
            ? new Date(p.recordedAt).toISOString()
            : new Date().toISOString(),
          recordedBy: p.recordedBy,
          type: p.type || undefined,
        })),
        returns: (order.returns || []).map((ret: any) => ({
          returnNumber: ret.returnNumber,
          lineItemId: ret.lineItemId ? ret.lineItemId.toString() : undefined,
          lineItemIndex: ret.lineItemIndex,
          productId: ret.productId ? ret.productId.toString() : undefined,
          productName: ret.productName,
          quantity: ret.quantity,
          unitPrice: ret.unitPrice,
          refundAmount: ret.refundAmount,
          returnCondition: ret.returnCondition,
          customerResolution: ret.customerResolution,
          refundMode: ret.refundMode,
          supplierClaim:
            ret.supplierClaim &&
              (ret.supplierClaim.poId ||
                ret.supplierClaim.purchaseOrderNumber ||
                ret.supplierClaim.supplierName)
              ? {
                poId: ret.supplierClaim.poId
                  ? ret.supplierClaim.poId.toString()
                  : undefined,
                purchaseOrderNumber:
                  ret.supplierClaim.purchaseOrderNumber || undefined,
                supplierName: ret.supplierClaim.supplierName || undefined,
                refundMode: ret.supplierClaim.refundMode || undefined,
              }
              : undefined,
          customerReplacementId: ret.customerReplacementId
            ? ret.customerReplacementId.toString()
            : undefined,
          expectedPickupDate: ret.expectedPickupDate ? new Date(ret.expectedPickupDate).toISOString() : undefined,
          restockLocation: ret.restockLocation,
          isSameDayReturn: ret.isSameDayReturn,
          notes: ret.notes,
          recordedBy: ret.recordedBy,
          returnedAt: ret.returnedAt ? new Date(ret.returnedAt).toISOString() : new Date().toISOString(),
        })),
      },
      linkedOrders: updatedLinkedOrders.length > 0 ? updatedLinkedOrders : undefined,
    };

    if (newExpense) {
      result.newExpense = newExpense;
    }

    if (updatedProductsList.length > 0) {
      result.updatedProducts = updatedProductsList;
    }

    return result;
  } catch (error) {
    console.error("Failed to refund order:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to process refund in database",
    };
  }
}

export async function deleteOrderAction(rawInput: unknown): Promise<{
  success: boolean;
  orderId?: string;
  updatedProducts?: DashboardProduct[];
  revertedClearedOrderIds?: string[];
  deletedExpenseIds?: string[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = deleteOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { orderId } = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const query = buildOrderLookupQuery(tenantId, orderId);
    const existingOrder = await Order.findOne({ ...query, isDeleted: { $ne: true } });
    if (!existingOrder) {
      return { success: false, error: "Order not found or already deleted" };
    }

    // 24-Hour Delete Window Guard (allows deleting refunded/returned/replacement orders within 24h)
    const delCheck = canOrderBeDeleted24h(existingOrder);
    if (!delCheck.allowed) {
      return {
        success: false,
        error: delCheck.reason || "This order cannot be deleted.",
      };
    }

    const txResult = await withTransaction(async (dbSession) => {
      const order = await Order.findOne({ ...query, isDeleted: { $ne: true } }).session(dbSession);
      if (!order) {
        throw new Error("Order not found or already deleted");
      }

      const revertRes = await revertOrderEffects({
        order,
        tenantId,
        dbSession,
        revertVisit: true,
      });

      const updatedProducts = await buildAffectedProductsList(
        tenantId,
        revertRes.affectedProductNames,
        dbSession,
      );

      const deletedOrderDates = [
        order.orderDate || order.createdAt,
        order.refundDetails?.refundedAt,
        ...(revertRes.deletedExpenseDates || []),
        ...(order.payments || []).map((p: any) => p.recordedAt),
      ];

      // Permanently remove the order document so no ghost "cancelled_refunded" records leak anywhere
      await Order.deleteOne({ _id: order._id, tenantId }, { session: dbSession });

      return {
        updatedProducts,
        revertedClearedOrderIds: revertRes.revertedClearedOrderIds,
        deletedExpenseIds: revertRes.deletedExpenseIds,
        deletedOrderDates,
      };
    });

    try {
      broadcastUpdate(tenantId, "order_deleted");
      broadcastUpdate(tenantId, "inventory_updated");
      await triggerLiveRollupSync(tenantId, txResult.deletedOrderDates);
    } catch (e) {
      console.warn("post-delete sync error:", e);
    }

    return {
      success: true,
      orderId,
      updatedProducts: txResult.updatedProducts,
      revertedClearedOrderIds: txResult.revertedClearedOrderIds,
      deletedExpenseIds: txResult.deletedExpenseIds,
    };
  } catch (err: any) {
    console.error("deleteOrderAction error:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to delete order",
    };
  }
}

export async function editOrderAction(rawInput: unknown): Promise<{
  success: boolean;
  order?: DashboardOrder;
  clearedDueOrderIds?: string[];
  revertedClearedOrderIds?: string[];
  updatedProducts?: DashboardProduct[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = editOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    const orderDateCheck = validatePastOrPresentDate(input.orderDate, "Order date & time");
    if (orderDateCheck.error) {
      return { success: false, error: orderDateCheck.error };
    }
    input.customerName = formatCustomerName(input.customerName);
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const query = buildOrderLookupQuery(tenantId, input.orderId);
    const existingOrder = await Order.findOne({ ...query, isDeleted: { $ne: true } });
    if (!existingOrder) {
      return { success: false, error: "Order not found or already deleted" };
    }

    // 24-Hour Edit Window & Status Guard:
    const modCheck = canOrderBeModified24h(existingOrder);
    if (!modCheck.allowed) {
      return {
        success: false,
        error: modCheck.reason || "This order cannot be edited.",
      };
    }

    const txResult = await withTransaction(async (dbSession) => {
      const order = await Order.findOne({ ...query, isDeleted: { $ne: true } }).session(dbSession);
      if (!order) {
        throw new Error("Order not found or already deleted");
      }

      const oldSnapshot = {
        totalAmount: order.totalAmount,
        amountPaid: order.amountPaid,
        amountPending: order.amountPending,
        subtotal: order.subtotal,
        discountAmount: order.discountAmount,
        lineItemsCount: (order.lineItems || []).length,
        customerName: order.customerSnapshot?.name,
      };
      const previousPaidAmount = order.amountPaid || 0;
      const previousOrderDates = [
        order.orderDate || order.createdAt,
        ...(order.payments || []).map((p: any) => p.recordedAt),
      ];

      // 1. REVERT OLD INVENTORY, EXPENSES, DABBA ATTRIBUTION, CLEARED DUES & CUSTOMER SPEND/DUE
      const revertRes = await revertOrderEffects({
        order,
        tenantId,
        dbSession,
        revertVisit: false,
      });
      const affectedProductNames = revertRes.affectedProductNames;

      // 2. RESOLVE STATUS & FULFILLMENT MODE
      const newSubtotal =
        typeof input.subtotal === "number"
          ? input.subtotal
          : input.lineItems.reduce((s, it) => s + it.finalPrice, 0);
      const newDiscountAmount =
        typeof input.discountAmount === "number"
          ? input.discountAmount
          : Math.max(0, newSubtotal - input.totalAmount);
      const newTotalAmount = input.totalAmount;
      const newPaidAmount = input.paidAmount;
      const newAmountPending = Math.max(0, newTotalAmount - newPaidAmount);
      const isFullPayment = newPaidAmount >= newTotalAmount;

      let resolvedStatus: "completed" | "created" | "advance_paid";
      if (isFullPayment) {
        resolvedStatus = "completed";
      } else if (input.status === "advance_paid" || input.status === "created") {
        resolvedStatus = input.status;
      } else if (order.status === "advance_paid" || Boolean(input.bookingDate)) {
        resolvedStatus = "advance_paid";
      } else {
        resolvedStatus = "created";
      }
      const isAdvancePreOrder = resolvedStatus === "advance_paid";

      // 3. MAP & APPLY NEW LINE ITEMS
      const mappedLineItems: IOrderLineItem[] = input.lineItems.map((item) => ({
        itemType: item.itemType,
        itemId: Types.ObjectId.isValid(item.itemId)
          ? new Types.ObjectId(item.itemId)
          : new Types.ObjectId(),
        name: item.name,
        unitPrice: item.unitPrice,
        quantity: item.quantity || 1,
        discount: typeof item.discount === "number" ? item.discount : 0,
        finalPrice: item.finalPrice,
        fulfilled: !isAdvancePreOrder,
        staffName: item.staffName,
        packageDetails: item.packageDetails
          ? {
              templateId:
                item.packageDetails.templateId && Types.ObjectId.isValid(item.packageDetails.templateId)
                  ? new Types.ObjectId(item.packageDetails.templateId)
                  : undefined,
              isCustomized: Boolean(item.packageDetails.isCustomized),
              components: Array.isArray(item.packageDetails.components)
                ? item.packageDetails.components.map((c) => ({
                    serviceId:
                      c.serviceId && Types.ObjectId.isValid(c.serviceId)
                        ? new Types.ObjectId(c.serviceId)
                        : new Types.ObjectId(),
                    name: c.name,
                    componentPrice: c.componentPrice || 0,
                    staffName: c.staffName,
                  }))
                : [],
            }
          : undefined,
        selectedUnits: item.selectedUnits?.map((u) => ({
          productId: Types.ObjectId.isValid(u.productId)
            ? new Types.ObjectId(u.productId)
            : (u.productId as any),
          productName: u.productName,
          unitNumber: u.unitNumber,
          unitId:
            u.unitId && Types.ObjectId.isValid(u.unitId)
              ? new Types.ObjectId(u.unitId)
              : undefined,
          staffName: u.staffName || item.staffName,
          serviceId:
            u.serviceId && Types.ObjectId.isValid(u.serviceId)
              ? new Types.ObjectId(u.serviceId)
              : undefined,
          serviceName: u.serviceName,
        })),
      }));

      // Deduct stock for retail products, services, and packages (when not an advance booking)
      for (const item of mappedLineItems) {
        if (item.itemType === "product" && Types.ObjectId.isValid(item.itemId)) {
          const prod = await Product.findOne({ _id: item.itemId, tenantId }).session(dbSession);
          if (prod) {
            item.purchaseCost = typeof prod.purchaseCost === "number" ? prod.purchaseCost : 0;
            const availableStock =
              typeof prod.stock === "number" ? prod.stock : Math.max(0, (prod as any).sellStock || 0);
            const requested = item.quantity || 1;
            if (isAdvancePreOrder) {
              item.fulfilled = false;
            } else if (availableStock >= requested) {
              prod.stock = availableStock - requested;
              item.fulfilled = true;
              await prod.save({ session: dbSession });
              affectedProductNames.add(prod.name);
            } else if (resolvedStatus === "completed") {
              throw new Error(
                `Insufficient stock for product "${prod.name}" (${availableStock} available, ${requested} requested)`,
              );
            } else {
              item.fulfilled = false;
            }
          }
        } else if (item.itemType === "package" && Types.ObjectId.isValid(item.itemId)) {
          const stockCheck = await checkPackageProductsAvailability(
            tenantId,
            item.itemId,
            item.quantity || 1,
            dbSession,
            input.allowSellStockUsage === true,
          );
          if (!stockCheck.available || isAdvancePreOrder) {
            if (resolvedStatus === "completed" && !isAdvancePreOrder) {
              throw new Error(`Insufficient product stock for package "${item.name}".`);
            }
            item.fulfilled = false;
          } else {
            item.fulfilled = true;
            await deductPackageProductsFromStock(
              tenantId,
              item.itemId,
              item.quantity || 1,
              dbSession,
              order._id,
              order.orderNumber,
              input.allowSellStockUsage === true,
            );
            const consolidated = await getPackageConsolidatedProducts(
              tenantId,
              item.itemId,
              item.quantity || 1,
              dbSession,
            );
            for (const pr of consolidated) affectedProductNames.add(pr.name);
          }
        } else if (item.itemType === "service" && Types.ObjectId.isValid(item.itemId)) {
          const stockCheck = await checkServiceProductsAvailability(
            tenantId,
            item.itemId,
            item.quantity || 1,
            dbSession,
            input.allowSellStockUsage === true,
          );
          if (!stockCheck.available || isAdvancePreOrder) {
            if (resolvedStatus === "completed" && !isAdvancePreOrder) {
              throw new Error(`Insufficient product stock for service "${item.name}".`);
            }
            item.fulfilled = false;
          } else {
            item.fulfilled = true;
            await deductServiceProductsFromStock(
              tenantId,
              item.itemId,
              item.quantity || 1,
              dbSession,
              order._id,
              order.orderNumber,
              input.allowSellStockUsage === true,
            );
            const srv = await Service.findOne({ _id: item.itemId, tenantId }).session(dbSession);
            if (srv?.products) {
              for (const pr of srv.products) affectedProductNames.add(pr.name);
            }
          }
        }
      }

      // Attribute dabbas only when NOT an advance booking
      if (!isAdvancePreOrder) {
        await attributeServiceProductUnits(
          mappedLineItems,
          newSubtotal,
          newDiscountAmount,
          tenantId,
          dbSession,
        );
      }

      // 4. UPDATE ORDER DOCUMENT FIELDS FIRST SO SETTLED DUES HAVE UPDATED NUMBER/NOTES
      const formattedNewPhone = input.customerPhone ? formatPhoneNumber(input.customerPhone) : "";
      order.customerSnapshot = {
        name: input.customerName,
        phone:
          formattedNewPhone ||
          (order.customerSnapshot?.phone
            ? formatPhoneNumber(order.customerSnapshot.phone) || order.customerSnapshot.phone
            : ""),
        address: input.customerAddress?.trim() || order.customerSnapshot?.address,
      };
      order.orderType = resolveOrderTypeFromLineItems(mappedLineItems);
      order.lineItems = mappedLineItems;
      order.subtotal = newSubtotal;
      order.discountType = input.discountType || "flat";
      order.discountValue = input.discountValue || 0;
      order.discountAmount = newDiscountAmount;
      order.totalAmount = newTotalAmount;
      order.amountPaid = newPaidAmount;
      order.amountPending = newAmountPending;
      order.paymentMode = input.paymentMode;
      if (input.notes !== undefined) {
        order.notes = input.notes.trim() || undefined;
      }
      if (orderDateCheck.date) {
        order.orderDate = orderDateCheck.date;
      }
      if (input.bookingDate) {
        order.scheduledFor = new Date(input.bookingDate);
        order.scheduledTime = input.bookingTime || undefined;
      } else {
        order.scheduledFor = undefined;
        order.scheduledTime = undefined;
      }

      order.status = resolvedStatus;
      if (resolvedStatus === "completed") {
        order.completedAt = order.completedAt || new Date();
      } else {
        order.completedAt = undefined;
      }

      // Update payment record without ever creating negative/refund entries for 24h edits
      if (newPaidAmount <= 0) {
        order.payments = [];
      } else if (order.payments && order.payments.length > 0) {
        if (order.payments.length === 1) {
          order.payments[0].amount = newPaidAmount;
          order.payments[0].mode = input.paymentMode || order.payments[0].mode;
          if (orderDateCheck.date) {
            order.payments[0].recordedAt = orderDateCheck.date;
          }
          order.payments[0].type =
            newPaidAmount >= newTotalAmount
              ? "full_payment"
              : resolvedStatus === "advance_paid"
                ? "advance"
                : "partial_payment";
          order.payments[0].notes = "Corrected on 24h order edit";
        } else if (newPaidAmount !== previousPaidAmount) {
          order.payments = [
            {
              amount: newPaidAmount,
              mode: input.paymentMode || order.payments[0]?.mode || "cash",
              recordedAt: order.payments[0]?.recordedAt || new Date(),
              recordedBy: userRole === "staff" ? "staff" : "owner",
              type: newPaidAmount >= newTotalAmount ? "full_payment" : "partial_payment",
              notes: "Corrected on 24h order edit",
            },
          ];
        }
      } else {
        order.payments = [
          {
            amount: newPaidAmount,
            mode: input.paymentMode || "cash",
            recordedAt: new Date(),
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type:
              newPaidAmount >= newTotalAmount
                ? "full_payment"
                : resolvedStatus === "advance_paid"
                  ? "advance"
                  : "partial_payment",
            notes: "Settled on order edit",
          },
        ];
      }

      if (order.refundDetails && !order.refundDetails.refundedAt) {
        order.refundDetails = undefined;
      }

      order.clearedDues = [];
      // Strip stale previous-dues auto-note segment before re-applying any settled dues
      if (order.notes) {
        const cleanedNotes = order.notes
          .split(/\s*\|\s*/)
          .filter((part: string) => part.trim() && !/^Includes previous dues:/i.test(part.trim()));
        order.notes = cleanedNotes.join(" | ").trim() || undefined;
      }

      // 5. SETTLE PREVIOUS DUES (IF ANY SELECTED)
      const settledDuesRes =
        input.clearedDueOrderIds && input.clearedDueOrderIds.length > 0
          ? await settleClearedDueOrders({
              tenantId,
              clearedDueOrderIds: input.clearedDueOrderIds,
              targetOrder: order,
              paymentMode: input.paymentMode || "cash",
              userRole: userRole || "staff",
              dbSession,
            })
          : { settledList: [], totalSettled: 0 };

      // 6. UPDATE CUSTOMER RECORD & LIFETIME STATS
      const netBalanceAdjustment = newAmountPending - settledDuesRes.totalSettled;
      if (formattedNewPhone) {
        const rawNewDigits = formattedNewPhone.replace(/\D/g, "").slice(-10);
        let cust = await Customer.findOne({
          tenantId,
          $or: [
            { phone: formattedNewPhone },
            ...(rawNewDigits.length === 10
              ? [{ phone: rawNewDigits }, { phone: `+91${rawNewDigits}` }, { phone: `0${rawNewDigits}` }]
              : []),
          ],
        }).session(dbSession);

        if (!cust) {
          const created = await Customer.create(
            [
              {
                tenantId,
                name: input.customerName,
                phone: formattedNewPhone,
                address: input.customerAddress?.trim() || undefined,
                stats: {
                  totalVisits: 1,
                  totalSpend: newPaidAmount,
                  outstandingBalance: netBalanceAdjustment,
                  lastVisitAt: new Date(),
                },
              },
            ],
            { session: dbSession },
          );
          cust = created[0];
          if (revertRes.oldCustomerId) {
            await Customer.updateOne(
              { _id: revertRes.oldCustomerId, tenantId },
              { $inc: { "stats.totalVisits": -1 } },
              { session: dbSession },
            );
          }
        } else {
          cust.phone = formattedNewPhone;
          if (input.customerName && input.customerName !== "Walk-in Guest") {
            cust.name = input.customerName;
          }
          if (input.customerAddress?.trim()) {
            cust.address = input.customerAddress.trim();
          }
          const isDifferentCustomer =
            revertRes.oldCustomerId && !revertRes.oldCustomerId.equals(cust._id);
          cust.stats = cust.stats || { totalVisits: 0, totalSpend: 0, outstandingBalance: 0 };
          cust.stats.totalSpend = (cust.stats.totalSpend || 0) + newPaidAmount;
          cust.stats.outstandingBalance = (cust.stats.outstandingBalance || 0) + netBalanceAdjustment;
          if (isDifferentCustomer || !revertRes.oldCustomerId) {
            cust.stats.totalVisits = (cust.stats.totalVisits || 0) + 1;
            if (revertRes.oldCustomerId) {
              await Customer.updateOne(
                { _id: revertRes.oldCustomerId, tenantId },
                { $inc: { "stats.totalVisits": -1 } },
                { session: dbSession },
              );
            }
          }
          cust.stats.lastVisitAt = new Date();
          await cust.save({ session: dbSession });
        }
        order.customerId = cust._id;
      } else if (revertRes.oldCustomerId) {
        const oldCust = await Customer.findOne({ _id: revertRes.oldCustomerId, tenantId }).session(dbSession);
        if (oldCust) {
          oldCust.stats = oldCust.stats || { totalVisits: 1, totalSpend: 0, outstandingBalance: 0 };
          oldCust.stats.totalSpend = (oldCust.stats.totalSpend || 0) + newPaidAmount;
          oldCust.stats.outstandingBalance = (oldCust.stats.outstandingBalance || 0) + netBalanceAdjustment;
          await oldCust.save({ session: dbSession });
        }
      }

      // Record edit audit history
      order.editHistory = order.editHistory || [];
      order.editHistory.push({
        editedAt: new Date(),
        editedBy: userRole === "staff" ? "staff" : "owner",
        reason: input.editReason?.trim() || "Order details updated within 24h",
        previousSnapshot: oldSnapshot,
      });

      order.markModified("lineItems");
      order.markModified("payments");
      order.markModified("editHistory");
      await order.save({ session: dbSession });

      const updatedProducts = await buildAffectedProductsList(tenantId, affectedProductNames, dbSession);
      const newlyClearedSet = new Set(settledDuesRes.settledList.map((s) => s.orderNumber));
      const actuallyRevertedIds = revertRes.revertedClearedOrderIds.filter((id) => !newlyClearedSet.has(id));

      return {
        order,
        updatedProducts,
        clearedDueOrderIds: settledDuesRes.settledList.map((s) => s.orderNumber),
        revertedClearedOrderIds: actuallyRevertedIds,
        affectedDates: [
          ...previousOrderDates,
          order.orderDate || order.createdAt,
          ...(order.payments || []).map((p: any) => p.recordedAt),
        ],
      };
    });

    try {
      broadcastUpdate(tenantId, "order_updated");
      broadcastUpdate(tenantId, "inventory_updated");
      await triggerLiveRollupSync(tenantId, txResult.affectedDates);
    } catch (e) {
      console.warn("post-edit sync error:", e);
    }

    const updatedOrderDoc = txResult.order;
    await saveTenantStaffNames(
      tenantId,
      extractStaffNamesFromLineItems(updatedOrderDoc.lineItems || []),
    );
    const mappedType = mapOrderType(updatedOrderDoc.orderType);
    const effectiveEditedOrderDate = updatedOrderDoc.orderDate || updatedOrderDoc.createdAt;
    const editedHasTodayPayment = Boolean(
      updatedOrderDoc.payments &&
        Array.isArray(updatedOrderDoc.payments) &&
        updatedOrderDoc.payments.some((p: any) => p.recordedAt && checkIsToday(p.recordedAt)),
    );
    const editedBillToken = await resolveOrderBillTokenIfEnabled(
      tenantId,
      updatedOrderDoc.orderNumber,
    );
    const updatedDashboardOrder: DashboardOrder = {
      id: updatedOrderDoc.orderNumber,
      billToken: editedBillToken,
      customer: updatedOrderDoc.customerSnapshot?.name || "Walk-in Guest",
      type: mappedType,
      amount: updatedOrderDoc.totalAmount,
      paid: updatedOrderDoc.amountPaid,
      todayPaid: computeOrderTodayPaid(updatedOrderDoc),
      status: updatedOrderDoc.status,
      time: formatOrderTime(effectiveEditedOrderDate),
      lastUpdatedTime: formatOrderTime(new Date()),
      isToday: checkIsToday(effectiveEditedOrderDate) || editedHasTodayPayment,
      isLast24Hours: checkIsLast24Hours(updatedOrderDoc.createdAt),
      itemsSummary: (updatedOrderDoc.lineItems || []).map((li: any) => li.name).join(", "),
      lineItems: resolveOrderLineItems(updatedOrderDoc.lineItems, updatedOrderDoc.returns),
      payments: (updatedOrderDoc.payments || []).map((p: any) => ({
        amount: p.amount,
        mode: p.mode || "cash",
        notes: p.notes,
        recordedAt: p.recordedAt ? new Date(p.recordedAt).toISOString() : new Date().toISOString(),
        recordedBy: p.recordedBy,
        type: p.type,
      })),
      subtotal: updatedOrderDoc.subtotal ?? updatedOrderDoc.totalAmount,
      discountType: updatedOrderDoc.discountType,
      discountValue: updatedOrderDoc.discountValue,
      discountAmount: updatedOrderDoc.discountAmount,
      notes: updatedOrderDoc.notes,
      customerPhone: updatedOrderDoc.customerSnapshot?.phone || undefined,
      customerAddress: updatedOrderDoc.customerSnapshot?.address || undefined,
      orderDate: updatedOrderDoc.orderDate
        ? new Date(updatedOrderDoc.orderDate).toISOString()
        : undefined,
      scheduledFor: updatedOrderDoc.scheduledFor
        ? new Date(updatedOrderDoc.scheduledFor).toISOString()
        : undefined,
      scheduledTime: updatedOrderDoc.scheduledTime || undefined,
      createdAt: updatedOrderDoc.createdAt
        ? new Date(updatedOrderDoc.createdAt).toISOString()
        : undefined,
      latestActivityAt: new Date().toISOString(),
      recordedBy: updatedOrderDoc.recordedBy || undefined,
      canEditOrDelete: true,
      isDeleted: false,
      clearedDues: serializeClearedDues(updatedOrderDoc.clearedDues),
    };

    return {
      success: true,
      order: updatedDashboardOrder,
      clearedDueOrderIds: txResult.clearedDueOrderIds,
      revertedClearedOrderIds: txResult.revertedClearedOrderIds,
      updatedProducts: txResult.updatedProducts,
    };
  } catch (err: any) {
    console.error("editOrderAction error:", err);
    return {
      success: false,
      error: err instanceof Error ? err.message : "Failed to edit order",
    };
  }
}

export async function createExpenseAction(rawInput: unknown): Promise<{
  success: boolean;
  expense?: DashboardExpense;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = createExpenseSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    let dbCategory:
      "inventory_purchase" | "refreshments" | "salary" | "rent" | "refund" =
      "refreshments";
    if (input.category === "Inventory purchase")
      dbCategory = "inventory_purchase";
    else if (input.category === "Salary") dbCategory = "salary";
    else if (input.category === "Rent") dbCategory = "rent";
    else if (input.category === "Refund") dbCategory = "refund";

    const expenseDate = new Date();
    const { fullNumber: expenseNumber } = await Counter.getNextSequence({
      tenantId,
      type: "expense",
      date: expenseDate,
    });

    const newDoc = await Expense.create({
      tenantId,
      expenseNumber,
      title: input.desc,
      category: dbCategory,
      amount: input.amount,
      paymentMode: input.paymentMode || "cash",
      notes: input.notes?.trim() || undefined,
      expenseDate,
      recordedBy: userRole === "staff" ? "staff" : "owner",
    });

    broadcastUpdate(tenantId, "expense_created");
    await triggerLiveRollupSync(tenantId, [expenseDate]);

    return {
      success: true,
      expense: {
        id: newDoc._id.toString(),
        expenseNumber: newDoc.expenseNumber,
        desc: newDoc.title,
        amount: newDoc.amount,
        category: input.category,
        time: "Today, Just now",
        isToday: true,
        paymentMode: newDoc.paymentMode,
        recordedBy: newDoc.recordedBy,
        notes: newDoc.notes || undefined,
        createdAt: newDoc.expenseDate
          ? new Date(newDoc.expenseDate).toISOString()
          : new Date().toISOString(),
      },
    };
  } catch (error) {
    console.error("Failed to create expense:", error);
    return { success: false, error: "Failed to persist expense to database" };
  }
}

export async function transferStockAction(rawInput: unknown): Promise<{
  success: boolean;
  updatedProduct?: DashboardProduct;
  newExpense?: DashboardExpense;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = transferStockSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { productId, quantity, direction } = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    // Atomic stock move inside Mongoose transaction
    const result = await withTransaction(async (dbSession) => {
      const product = await Product.findOne({
        _id: productId,
        tenantId,
      }).session(dbSession);
      if (!product) {
        throw new Error("Product not found");
      }

      if (direction === "use_to_sell") {
        if (product.useStock < quantity) {
          throw new Error(
            `Insufficient internal stock: requested ${quantity} pcs, but only ${product.useStock} pcs available in salon use`,
          );
        }
        product.useStock -= quantity;
        product.sellStock += quantity;
      } else {
        // default "sell_to_use"
        if (product.sellStock < quantity) {
          throw new Error(
            `Insufficient stock: requested ${quantity} pcs, but only ${product.sellStock} pcs available in retail`,
          );
        }
        product.sellStock -= quantity;
        product.useStock += quantity;
      }

      await product.save({ session: dbSession });
      return { product };
    });

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "stock_transferred");

    // Real-time notification if product crossed low stock threshold
    if (result.product.sellStock <= result.product.lowStockThreshold) {
      broadcastUpdate(tenantId, "low_stock_alert");
    }

    return {
      success: true,
      updatedProduct: {
        id: result.product._id.toString(),
        name: result.product.name,
        category: result.product.category,
        sell: result.product.sellStock,
        use: result.product.useStock,
        defectiveStock: result.product.defectiveStock || 0,
        price: result.product.expectedSellPrice,
        purchaseCost: result.product.purchaseCost,
        lowStockThreshold: result.product.lowStockThreshold,
        description: result.product.description,
        barcode: result.product.barcode,
        isActive: result.product.isActive,
      },
    };
  } catch (error) {
    const errorMsg =
      error instanceof Error ? error.message : "Failed to transfer inventory";
    return { success: false, error: errorMsg };
  }
}

export async function openProductUnitAction(rawInput: unknown): Promise<{
  success: boolean;
  updatedProduct?: DashboardProduct;
  newUnit?: any;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = openProductUnitSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { productId } = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const result = await withTransaction(async (dbSession) => {
      const product = await Product.findOne({
        _id: productId,
        tenantId,
      }).session(dbSession);

      if (!product) {
        throw new Error("Product not found");
      }

      // Check sealed stock
      const currentStock = typeof product.stock === "number" ? product.stock : 0;

      if (currentStock <= 0) {
        throw new Error("Cannot open unit: No sealed stock available");
      }

      // Decrement sealed stock by 1, increment inUseUnitsCount by 1
      product.stock = currentStock - 1;
      product.inUseUnitsCount = (product.inUseUnitsCount || 0) + 1;
      await product.save({ session: dbSession });

      // Determine next unit number for this product
      const lastUnit = await ProductUnit.findOne({
        tenantId,
        productId: product._id,
      })
        .sort({ unitNumber: -1 })
        .session(dbSession);

      const unitNumber = (lastUnit?.unitNumber || 0) + 1;

      // Create new ProductUnit record with purchase cost snapshot
      const newUnit = new ProductUnit({
        tenantId,
        productId: product._id,
        unitNumber,
        status: "open",
        openedAt: new Date(),
        purchaseCost: product.purchaseCost || 0,
        customerCount: 0,
        attributedRevenue: 0,
        attributedOneTimeCost: 0,
        hasCompleteHistory: true,
      });
      await newUnit.save({ session: dbSession });

      // Fetch all open units for this product
      const openUnits = await ProductUnit.find({
        tenantId,
        productId: product._id,
        status: "open",
      })
        .sort({ unitNumber: 1 })
        .session(dbSession)
        .lean();

      return { product, newUnit, openUnits };
    });

    broadcastUpdate(tenantId, "product_unit_opened");

    return {
      success: true,
      updatedProduct: {
        id: result.product._id.toString(),
        name: result.product.name,
        category: result.product.category,
        stock: result.product.stock,
        inUse: result.product.inUseUnitsCount || 0,
        sell: result.product.stock,
        use: result.product.inUseUnitsCount || 0,
        openUnits: result.openUnits.map((u: any) => ({
          id: u._id.toString(),
          unitNumber: u.unitNumber,
          openedAt: u.openedAt ? new Date(u.openedAt).toISOString() : new Date().toISOString(),
          purchaseCost: u.purchaseCost || 0,
          customerCount: u.customerCount || 0,
        })),
        defectiveStock: result.product.defectiveStock || 0,
        price: result.product.expectedSellPrice,
        purchaseCost: result.product.purchaseCost,
        lowStockThreshold: result.product.lowStockThreshold,
        description: result.product.description,
        barcode: result.product.barcode,
        isActive: result.product.isActive,
      },
      newUnit: {
        id: result.newUnit._id.toString(),
        unitNumber: result.newUnit.unitNumber,
        openedAt: result.newUnit.openedAt.toISOString(),
        purchaseCost: result.newUnit.purchaseCost,
        customerCount: result.newUnit.customerCount,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to open new product unit" };
  }
}

export async function markProductUnitEmptyAction(rawInput: unknown): Promise<{
  success: boolean;
  updatedProduct?: DashboardProduct;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = markProductUnitEmptySchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { unitId } = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const result = await withTransaction(async (dbSession) => {
      const unit = await ProductUnit.findOne({
        _id: unitId,
        tenantId,
        status: "open",
      }).session(dbSession);

      if (!unit) {
        throw new Error("Open product unit not found or already closed");
      }

      unit.status = "closed";
      unit.closedAt = new Date();
      await unit.save({ session: dbSession });

      const product = await Product.findOne({
        _id: unit.productId,
        tenantId,
      }).session(dbSession);

      if (product) {
        product.inUseUnitsCount = Math.max(0, (product.inUseUnitsCount || 1) - 1);
        await product.save({ session: dbSession });
      }

      const openUnits = await ProductUnit.find({
        tenantId,
        productId: unit.productId,
        status: "open",
      })
        .sort({ unitNumber: 1 })
        .session(dbSession)
        .lean();

      return { unit, product, openUnits };
    });

    broadcastUpdate(tenantId, "product_unit_closed");

    return {
      success: true,
      updatedProduct: result.product
        ? {
            id: result.product._id.toString(),
            name: result.product.name,
            category: result.product.category,
            stock: result.product.stock,
            inUse: result.product.inUseUnitsCount || 0,
            sell: result.product.stock,
            use: result.product.inUseUnitsCount || 0,
            openUnits: result.openUnits.map((u: any) => ({
              id: u._id.toString(),
              unitNumber: u.unitNumber,
              openedAt: u.openedAt ? new Date(u.openedAt).toISOString() : new Date().toISOString(),
              purchaseCost: u.purchaseCost || 0,
              customerCount: u.customerCount || 0,
            })),
            defectiveStock: result.product.defectiveStock || 0,
            price: result.product.expectedSellPrice,
            purchaseCost: result.product.purchaseCost,
            lowStockThreshold: result.product.lowStockThreshold,
            description: result.product.description,
            barcode: result.product.barcode,
            isActive: result.product.isActive,
          }
        : undefined,
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to mark product unit as empty" };
  }
}

export async function getProductUnitAnalyticsAction(input: {
  productId: string;
}): Promise<{
  success: boolean;
  count?: number;
  avgCustomersPerUnit?: number;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    if (!input.productId || !Types.ObjectId.isValid(input.productId)) {
      return { success: false, error: "Valid Product ID is required" };
    }

    const finishedUnits = await ProductUnit.find({
      tenantId,
      productId: new Types.ObjectId(input.productId),
      status: "closed",
      hasCompleteHistory: { $ne: false },
    })
      .sort({ closedAt: -1, unitNumber: -1 })
      .limit(10)
      .lean();

    if (finishedUnits.length === 0) {
      return {
        success: true,
        count: 0,
        avgCustomersPerUnit: 0,
      };
    }

    const count = finishedUnits.length;
    const totalCustomers = finishedUnits.reduce((acc, u) => acc + (u.customerCount || 0), 0);
    const avgCustomersPerUnit = Math.round((totalCustomers / count) * 10) / 10;

    return {
      success: true,
      count,
      avgCustomersPerUnit,
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to calculate unit analytics" };
  }
}

export async function getProductUnitsAction(input: {
  productId: string;
}): Promise<{
  success: boolean;
  units?: DashboardProductUnitRecord[];
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    if (!input.productId || !Types.ObjectId.isValid(input.productId)) {
      return { success: false, error: "Valid Product ID is required" };
    }

    const units = await ProductUnit.find({
      tenantId,
      productId: new Types.ObjectId(input.productId),
    })
      .sort({ unitNumber: -1 })
      .lean();

    return {
      success: true,
      units: units.map((u: any) => ({
        id: u._id.toString(),
        unitNumber: u.unitNumber,
        status: (u.status as "open" | "closed" | "defective") || "open",
        openedAt: u.openedAt ? new Date(u.openedAt).toISOString() : new Date().toISOString(),
        closedAt: u.closedAt ? new Date(u.closedAt).toISOString() : undefined,
        purchaseCost: u.purchaseCost || 0,
        customerCount: u.customerCount || 0,
        attributedRevenue: u.attributedRevenue || 0,
        attributedOneTimeCost: u.attributedOneTimeCost || 0,
        notes: u.notes,
      })),
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to load product units" };
  }
}

export async function markSealedProductDefectiveAction(input: {
  productId: string;
  quantity: number;
  reason?: string;
}): Promise<{
  success: boolean;
  updatedProduct?: DashboardProduct;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    const parsedInput = defectiveSealedSchema.safeParse(input);
    if (!parsedInput.success) {
      return { success: false, error: parsedInput.error.issues[0]?.message || "Invalid input" };
    }
    const { productId, quantity } = parsedInput.data;

    const result = await withTransaction(async (dbSession) => {
      const product = await Product.findOne({
        _id: productId,
        tenantId,
      }).session(dbSession);

      if (!product) throw new Error("Product not found");

      const availableStock = typeof product.stock === "number" ? product.stock : 0;
      if (availableStock < quantity) {
        throw new Error(`Insufficient sealed stock (${availableStock} pcs available)`);
      }

      product.stock = availableStock - quantity;
      product.defectiveStock = (product.defectiveStock || 0) + quantity;
      await product.save({ session: dbSession });

      const openUnits = await ProductUnit.find({
        tenantId,
        productId: product._id,
        status: "open",
      })
        .sort({ unitNumber: 1 })
        .session(dbSession)
        .lean();

      return { product, openUnits };
    });

    broadcastUpdate(tenantId, "product_updated");

    return {
      success: true,
      updatedProduct: {
        id: result.product._id.toString(),
        name: result.product.name,
        category: result.product.category,
        stock: result.product.stock,
        inUse: result.product.inUseUnitsCount || 0,
        sell: result.product.stock,
        use: result.product.inUseUnitsCount || 0,
        openUnits: result.openUnits.map((u: any) => ({
          id: u._id.toString(),
          unitNumber: u.unitNumber,
          status: (u.status as "open" | "closed" | "defective") || "open",
          openedAt: u.openedAt ? new Date(u.openedAt).toISOString() : new Date().toISOString(),
          closedAt: u.closedAt ? new Date(u.closedAt).toISOString() : undefined,
          purchaseCost: u.purchaseCost || 0,
          customerCount: u.customerCount || 0,
          attributedRevenue: u.attributedRevenue || 0,
          attributedOneTimeCost: u.attributedOneTimeCost || 0,
          notes: u.notes,
        })),
        defectiveStock: result.product.defectiveStock || 0,
        price: result.product.expectedSellPrice,
        purchaseCost: result.product.purchaseCost,
        lowStockThreshold: result.product.lowStockThreshold,
        description: result.product.description,
        barcode: result.product.barcode,
        isActive: result.product.isActive,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to mark sealed stock defective" };
  }
}

export async function markProductUnitDefectiveAction(input: {
  unitId: string;
  reason?: string;
}): Promise<{
  success: boolean;
  updatedProduct?: DashboardProduct;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    const parsedInput = defectiveUnitSchema.safeParse(input);
    if (!parsedInput.success) {
      return { success: false, error: parsedInput.error.issues[0]?.message || "Invalid unit ID" };
    }
    const { unitId, reason } = parsedInput.data;

    const result = await withTransaction(async (dbSession) => {
      const unit = await ProductUnit.findOne({
        _id: unitId,
        tenantId,
        status: "open",
      }).session(dbSession);

      if (!unit) {
        throw new Error("Open product unit not found or already closed");
      }

      unit.status = "defective";
      unit.closedAt = new Date();
      if (reason?.trim()) {
        unit.notes = unit.notes ? `${unit.notes} | Defective: ${reason.trim()}` : `Defective: ${reason.trim()}`;
      }
      await unit.save({ session: dbSession });

      const product = await Product.findOne({
        _id: unit.productId,
        tenantId,
      }).session(dbSession);

      if (product) {
        product.inUseUnitsCount = Math.max(0, (product.inUseUnitsCount || 1) - 1);
        product.defectiveStock = (product.defectiveStock || 0) + 1;
        await product.save({ session: dbSession });
      }

      const openUnits = await ProductUnit.find({
        tenantId,
        productId: unit.productId,
        status: "open",
      })
        .sort({ unitNumber: 1 })
        .session(dbSession)
        .lean();

      return { unit, product, openUnits };
    });

    broadcastUpdate(tenantId, "product_updated");

    return {
      success: true,
      updatedProduct: result.product
        ? {
            id: result.product._id.toString(),
            name: result.product.name,
            category: result.product.category,
            stock: result.product.stock,
            inUse: result.product.inUseUnitsCount || 0,
            sell: result.product.stock,
            use: result.product.inUseUnitsCount || 0,
            openUnits: result.openUnits.map((u: any) => ({
              id: u._id.toString(),
              unitNumber: u.unitNumber,
              status: (u.status as "open" | "closed" | "defective") || "open",
              openedAt: u.openedAt ? new Date(u.openedAt).toISOString() : new Date().toISOString(),
              closedAt: u.closedAt ? new Date(u.closedAt).toISOString() : undefined,
              purchaseCost: u.purchaseCost || 0,
              customerCount: u.customerCount || 0,
              attributedRevenue: u.attributedRevenue || 0,
              attributedOneTimeCost: u.attributedOneTimeCost || 0,
              notes: u.notes,
            })),
            defectiveStock: result.product.defectiveStock || 0,
            price: result.product.expectedSellPrice,
            purchaseCost: result.product.purchaseCost,
            lowStockThreshold: result.product.lowStockThreshold,
            description: result.product.description,
            barcode: result.product.barcode,
            isActive: result.product.isActive,
          }
        : undefined,
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Failed to mark unit defective" };
  }
}

export async function consumeUseStockAction(rawInput: unknown): Promise<{
  success: boolean;
  updatedProduct?: DashboardProduct;
  newExpense?: DashboardExpense;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = consumeUseStockSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { productId, quantity, reason, notes } = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const result = await withTransaction(async (dbSession) => {
      const product = await Product.findOne({
        _id: productId,
        tenantId,
      }).session(dbSession);
      if (!product) {
        throw new Error("Product not found");
      }

      if (product.useStock < quantity) {
        throw new Error(
          `Insufficient internal stock: requested ${quantity} pcs, but only ${product.useStock} pcs available in salon use`,
        );
      }

      product.useStock -= quantity;
      await product.save({ session: dbSession });

      return { product };
    });

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "stock_consumed");
    await triggerLiveRollupSync(tenantId);

    return {
      success: true,
      updatedProduct: {
        id: result.product._id.toString(),
        name: result.product.name,
        category: result.product.category,
        sell: result.product.sellStock,
        use: result.product.useStock,
        defectiveStock: result.product.defectiveStock || 0,
        price: result.product.expectedSellPrice,
        purchaseCost: result.product.purchaseCost,
        lowStockThreshold: result.product.lowStockThreshold,
        description: result.product.description,
        barcode: result.product.barcode,
        isActive: result.product.isActive,
      },
      newExpense: undefined,
    };
  } catch (error) {
    const errorMsg =
      error instanceof Error ? error.message : "Failed to consume internal stock";
    return { success: false, error: errorMsg };
  }
}

export async function createProductAction(rawInput: unknown): Promise<{
  success: boolean;
  product?: DashboardProduct;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = createProductSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const trimmedName = input.name.trim();
    const escapedName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const activeExisting = await Product.findOne({
      tenantId: new Types.ObjectId(tenantId),
      isActive: true,
      name: { $regex: new RegExp(`^${escapedName}$`, "i") },
    });
    if (activeExisting) {
      return {
        success: false,
        error: "A product with this name already exists.",
      };
    }

    // Check if an inactive (soft-deleted) product with this name exists — revive and update it!
    const inactiveExisting = await Product.findOne({
      tenantId: new Types.ObjectId(tenantId),
      isActive: false,
      name: { $regex: new RegExp(`^${escapedName}$`, "i") },
    });

    const totalStock =
      typeof input.stock === "number"
        ? input.stock
        : (input.sellStock || 0) + (input.useStock || 0);

    let newDoc;
    if (inactiveExisting) {
      inactiveExisting.name = trimmedName;
      inactiveExisting.category = input.category;
      inactiveExisting.unit = "pieces";
      inactiveExisting.purchaseCost = input.purchaseCost;
      inactiveExisting.expectedSellPrice = input.price;
      inactiveExisting.stock = totalStock;
      inactiveExisting.inUseUnitsCount = 0;
      inactiveExisting.lowStockThreshold = input.lowStockThreshold;
      inactiveExisting.barcode = input.barcode?.trim() || undefined;
      inactiveExisting.hsnCode = input.hsnCode?.trim().toUpperCase() || undefined;
      inactiveExisting.description = input.description?.trim() || undefined;
      if (input.expiryDate) {
        inactiveExisting.expiryDate = new Date(input.expiryDate);
      } else if (input.expiryDate === null) {
        inactiveExisting.expiryDate = null;
      }
      inactiveExisting.isActive = true;
      await inactiveExisting.save();
      newDoc = inactiveExisting;
    } else {
      newDoc = await Product.create({
        tenantId: new Types.ObjectId(tenantId),
        name: trimmedName,
        category: input.category,
        unit: "pieces",
        purchaseCost: input.purchaseCost,
        expectedSellPrice: input.price,
        stock: totalStock,
        inUseUnitsCount: 0,
        lowStockThreshold: input.lowStockThreshold,
        barcode: input.barcode?.trim() || undefined,
        hsnCode: input.hsnCode?.trim().toUpperCase() || undefined,
        description: input.description?.trim() || undefined,
        expiryDate: input.expiryDate ? new Date(input.expiryDate) : undefined,
        isActive: true,
      });
    }

    broadcastUpdate(tenantId, "product_created");

    return {
      success: true,
      product: {
        id: newDoc._id.toString(),
        name: newDoc.name,
        category: newDoc.category,
        stock: totalStock,
        inUse: 0,
        sell: totalStock,
        use: 0,
        openUnits: [],
        defectiveStock: newDoc.defectiveStock || 0,
        price: newDoc.expectedSellPrice,
        purchaseCost: newDoc.purchaseCost,
        lowStockThreshold: newDoc.lowStockThreshold,
        description: newDoc.description,
        barcode: newDoc.barcode,
        hsnCode: newDoc.hsnCode || undefined,
        expiryDate: newDoc.expiryDate ? new Date(newDoc.expiryDate).toISOString() : undefined,
        expiryNotifiedAt: newDoc.expiryNotifiedAt ? new Date(newDoc.expiryNotifiedAt).toISOString() : undefined,
        isActive: newDoc.isActive,
      },
    };
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return {
        success: false,
        error: "A product with this name already exists.",
      };
    }
    console.error("Failed to create product:", error);
    return { success: false, error: "Failed to create product in database" };
  }
}

export async function updateProductAction(rawInput: unknown): Promise<{
  success: boolean;
  product?: DashboardProduct;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = updateProductSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const product = await Product.findOne({
      _id: new Types.ObjectId(input.id),
      tenantId: new Types.ObjectId(tenantId),
    });

    if (!product) {
      return { success: false, error: "Product not found or access denied" };
    }

    const trimmedName = input.name.trim();
    if (trimmedName.toLowerCase() !== product.name.trim().toLowerCase()) {
      const escapedName = trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const existing = await Product.findOne({
        tenantId: new Types.ObjectId(tenantId),
        _id: { $ne: product._id },
        isActive: true,
        name: { $regex: new RegExp(`^${escapedName}$`, "i") },
      });
      if (existing) {
        return {
          success: false,
          error: "A product with this name already exists.",
        };
      }
    }

    product.name = trimmedName;
    product.category = input.category;
    product.expectedSellPrice = input.price;
    product.purchaseCost = input.purchaseCost;
    product.lowStockThreshold = input.lowStockThreshold;
    if (input.barcode !== undefined) {
      const trimmedBarcode = input.barcode.trim();
      if (trimmedBarcode) {
        product.barcode = trimmedBarcode;
      } else {
        product.set("barcode", undefined);
      }
    }
    if (input.hsnCode !== undefined) {
      const trimmedHsn = input.hsnCode.trim().toUpperCase();
      if (trimmedHsn) {
        product.hsnCode = trimmedHsn;
      } else {
        product.set("hsnCode", undefined);
      }
    }
    if (input.description !== undefined) {
      const trimmedDesc = input.description.trim();
      if (trimmedDesc) {
        product.description = trimmedDesc;
      } else {
        product.set("description", undefined);
      }
    }

    if (input.expiryDate !== undefined) {
      if (input.expiryDate) {
        product.expiryDate = new Date(input.expiryDate);
        product.expiryNotifiedAt = null; // Reset notified state when expiry date changes
      } else {
        product.expiryDate = null;
        product.expiryNotifiedAt = null;
      }
    }

    await product.save();

    const openUnitsDocs = await ProductUnit.find({
      tenantId: new Types.ObjectId(tenantId),
      productId: product._id,
      status: "open",
    })
      .sort({ unitNumber: 1 })
      .lean();

    const rawStock = (product as any).stock;
    const legacyTotal = (product.sellStock || 0) + (product.useStock || 0);
    const stockVal =
      typeof rawStock === "number" && rawStock > 0
        ? rawStock
        : legacyTotal > 0
          ? legacyTotal
          : typeof rawStock === "number"
            ? rawStock
            : 0;
    const inUseVal = openUnitsDocs.length;

    broadcastUpdate(tenantId, "product_updated");

    return {
      success: true,
      product: {
        id: product._id.toString(),
        name: product.name,
        category: product.category,
        stock: stockVal,
        inUse: inUseVal,
        sell: stockVal,
        use: inUseVal,
        openUnits: openUnitsDocs.map((u: any) => ({
          id: u._id.toString(),
          unitNumber: u.unitNumber,
          openedAt: u.openedAt ? new Date(u.openedAt).toISOString() : new Date().toISOString(),
          purchaseCost: u.purchaseCost || 0,
          customerCount: u.customerCount || 0,
        })),
        defectiveStock: product.defectiveStock || 0,
        price: product.expectedSellPrice,
        purchaseCost: product.purchaseCost,
        lowStockThreshold: product.lowStockThreshold,
        description: product.description,
        barcode: product.barcode,
        hsnCode: product.hsnCode || undefined,
        expiryDate: product.expiryDate ? new Date(product.expiryDate).toISOString() : undefined,
        expiryNotifiedAt: product.expiryNotifiedAt ? new Date(product.expiryNotifiedAt).toISOString() : undefined,
        isActive: product.isActive,
      },
    };
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return {
        success: false,
        error: "A product with this name already exists.",
      };
    }
    console.error("Failed to update product:", error);
    return { success: false, error: "Failed to update product" };
  }
}


export async function returnInventoryToSupplierAction(
  productId: string,
  poId: string,
  quantityToReturn: number,
  stockSource: "sellStock" | "useStock" | "defectiveStock" | "mixed",
  refundMode: "reduce_due" | "replacement_pending" | "return" | "replacement",
  notes?: string,
  stockBreakdown?: {
    sellStock?: number;
    useStock?: number;
    defectiveStock?: number;
  },
  options?: {
    resolution?: "return" | "replacement";
    deductFromDue?: boolean;
    paymentMode?: "cash" | "upi" | "card" | "bank_transfer" | "credit";
  }
): Promise<{ success: boolean; error?: string; updatedSupplier?: DashboardSupplier; updatedPO?: DashboardPurchaseOrder; refundAmount?: number }> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    const isReplacement =
      refundMode === "replacement_pending" ||
      refundMode === "replacement" ||
      options?.resolution === "replacement";

    const result = await withTransaction(async (dbSession) => {
      const product = await Product.findOne({ _id: productId, tenantId }).session(dbSession);
      if (!product) throw new Error("Product not found in inventory");

      let effectiveQty = quantityToReturn;
      let effectiveStockType: "sell" | "use" | "defective" | "mixed" = "sell";
      let breakdownNotes = "";

      if (stockBreakdown) {
        const sellQty = Math.max(0, stockBreakdown.sellStock || 0);
        const useQty = Math.max(0, stockBreakdown.useStock || 0);
        const defQty = Math.max(0, stockBreakdown.defectiveStock || 0);
        effectiveQty = sellQty + useQty + defQty;

        if (effectiveQty <= 0) {
          throw new Error("Please specify at least 1 unit to return");
        }

        if (product.sellStock < sellQty) throw new Error(`Insufficient retail stock. Available: ${product.sellStock} pcs`);
        if (product.useStock < useQty) throw new Error(`Insufficient salon use stock. Available: ${product.useStock} pcs`);
        if ((product.defectiveStock || 0) < defQty) throw new Error(`Insufficient defective stock. Available: ${product.defectiveStock || 0} pcs`);

        product.sellStock -= sellQty;
        product.useStock -= useQty;
        product.defectiveStock = (product.defectiveStock || 0) - defQty;

        if (isReplacement && (sellQty > 0 || useQty > 0)) {
          product.defectiveStock = (product.defectiveStock || 0) + (sellQty + useQty);
        }

        effectiveStockType =
          sellQty > 0 && useQty === 0 && defQty === 0
            ? "sell"
            : useQty > 0 && sellQty === 0 && defQty === 0
              ? "use"
              : defQty > 0 && sellQty === 0 && useQty === 0
                ? "defective"
                : "mixed";

        const parts: string[] = [];
        if (sellQty > 0) parts.push(`${sellQty} retail`);
        if (useQty > 0) parts.push(`${useQty} salon use`);
        if (defQty > 0) parts.push(`${defQty} defective`);
        breakdownNotes = parts.length > 1 ? `(${parts.join(", ")})` : "";
      } else {
        if (stockSource === "sellStock") {
          if (product.sellStock < quantityToReturn) throw new Error("Insufficient retail stock");
          product.sellStock -= quantityToReturn;
          effectiveStockType = "sell";
        } else if (stockSource === "useStock") {
          if (product.useStock < quantityToReturn) throw new Error("Insufficient salon use stock");
          product.useStock -= quantityToReturn;
          effectiveStockType = "use";
        } else if (stockSource === "defectiveStock") {
          if ((product.defectiveStock || 0) < quantityToReturn) throw new Error("Insufficient defective stock");
          product.defectiveStock -= quantityToReturn;
          effectiveStockType = "defective";
        }

        if (isReplacement && stockSource !== "defectiveStock") {
          product.defectiveStock = (product.defectiveStock || 0) + quantityToReturn;
        }
      }

      const combinedNote = [breakdownNotes, notes?.trim()].filter(Boolean).join(" - ");

      if (poId === "no_bill") {
        await product.save({ session: dbSession });
        await cleanupProductBatchNames(tenantId, product.name, dbSession);
        const unitCost = product.purchaseCost || 0;
        const totalAmount = unitCost * effectiveQty;

        if (!isReplacement && totalAmount > 0) {
          const { fullNumber: expenseNumber } = await Counter.getNextSequence({
            tenantId: new Types.ObjectId(tenantId),
            type: "expense",
            session: dbSession,
          });

          await Expense.create(
            [
              {
                tenantId: new Types.ObjectId(tenantId),
                expenseNumber,
                title: `Stock Return / Write-off: ${effectiveQty}x ${product.name}`,
                category: "other",
                amount: totalAmount,
                paymentMode:
                  options?.paymentMode === "credit"
                    ? "cash"
                    : options?.paymentMode || "cash",
                notes: `Direct write-off of returned stock without supplier bill. ${combinedNote || ""}`.trim(),
                recordedBy: userRole === "staff" ? "staff" : "owner",
                expenseDate: new Date(),
              },
            ],
            { session: dbSession }
          );
        }

        return {
          success: true,
          updatedSupplier: undefined,
          updatedPO: undefined,
          refundAmount: !isReplacement ? totalAmount : 0,
        };
      }

      const returnResult = await processSupplierReturn(
        tenantId,
        poId,
        product._id.toString(),
        effectiveQty,
        isReplacement ? "replacement_pending" : "reduce_due",
        combinedNote || undefined,
        userRole || "owner",
        dbSession,
        product.name,
        effectiveStockType,
        options
      );

      await product.save({ session: dbSession });
      await cleanupProductBatchNames(tenantId, product.name, dbSession);

      const poDoc = await PurchaseOrder.findOne({
        tenantId,
        $or: [
          ...(poId.length === 24 && Types.ObjectId.isValid(poId) ? [{ _id: new Types.ObjectId(poId) }] : []),
          { purchaseOrderNumber: poId },
        ],
      }).session(dbSession);

      let updatedSupplier: DashboardSupplier | undefined = undefined;
      const supplierBalanceChanged =
        (returnResult?.amountDeductedFromDue || 0) > 0 ||
        (returnResult?.creditAmount || 0) > 0;

      let supplierDocForSnapshot: any = null;
      if (poDoc?.supplierId) {
        supplierDocForSnapshot = await Supplier.findOne({ _id: poDoc.supplierId, tenantId }).session(dbSession);
        if (supplierDocForSnapshot && supplierBalanceChanged) {
          updatedSupplier = {
            id: supplierDocForSnapshot._id.toString(),
            name: supplierDocForSnapshot.name,
            companyName: supplierDocForSnapshot.companyName,
            phone: supplierDocForSnapshot.phone || "",
            email: supplierDocForSnapshot.email,
            address: supplierDocForSnapshot.address,
            gstin: supplierDocForSnapshot.gstin,
            notes: supplierDocForSnapshot.notes,
            totalPurchases: supplierDocForSnapshot.totalPurchases ?? 0,
            totalPaid: supplierDocForSnapshot.totalPaid ?? 0,
            totalPending: supplierDocForSnapshot.totalPending ?? 0,
            totalCredit: supplierDocForSnapshot.totalCredit ?? 0,
            isActive: supplierDocForSnapshot.isActive !== false,
          };
        }
      }

      let updatedPO: DashboardPurchaseOrder | undefined = undefined;
      if (poDoc) {
        updatedPO = {
          id: poDoc._id.toString(),
          purchaseOrderNumber: poDoc.purchaseOrderNumber,
          supplierId: poDoc.supplierId?.toString() || "",
          supplierName: updatedSupplier?.name || supplierDocForSnapshot?.name || poDoc.supplierSnapshot?.name || "Unknown Supplier",
          supplierPhone: updatedSupplier?.phone || supplierDocForSnapshot?.phone || poDoc.supplierSnapshot?.phone,
          supplierCompany: updatedSupplier?.companyName || supplierDocForSnapshot?.companyName || poDoc.supplierSnapshot?.companyName,
          supplierGstin: poDoc.supplierSnapshot?.gstin || updatedSupplier?.gstin || supplierDocForSnapshot?.gstin || undefined,
          itemsCount: poDoc.items?.length || 0,
          items: resolvePurchaseOrderItems(poDoc.items, poDoc.returns),
          gstBreakdown: resolvePurchaseOrderGstBreakdown(poDoc.gstBreakdown),
          payments: (poDoc.payments || []).map((p: any) => ({
            amount: p.amount,
            paymentMode: p.paymentMode,
            notes: p.notes,
            recordedBy: p.recordedBy,
            type: p.type || "settlement",
            recordedAt: p.recordedAt ? new Date(p.recordedAt).toISOString() : undefined,
          })),
          returns: (poDoc.returns || []).map((r: any) => ({
            returnNumber: r.returnNumber || `RET-${poDoc.purchaseOrderNumber}`,
            productId: r.productId?.toString() || "",
            productName: r.productName || "Product",
            quantity: r.quantity || 0,
            stockType: r.stockType || "sell",
            unitCost: r.unitCost || 0,
            totalRefundAmount: r.totalRefundAmount || 0,
            refundMode: r.refundMode || "reduce_due",
            amountDeductedFromDue: r.amountDeductedFromDue || 0,
            replacementStatus: r.replacementStatus,
            notes: r.notes,
            recordedBy: r.recordedBy,
            returnedAt: r.returnedAt ? new Date(r.returnedAt).toISOString() : undefined,
          })),
          totalAmount: poDoc.totalAmount,
          amountPaid: poDoc.amountPaid,
          amountPending: poDoc.amountPending,
          paymentMode: poDoc.paymentMode,
          paymentStatus: poDoc.paymentStatus,
          settlementMode: poDoc.settlementMode,
          invoiceDate: poDoc.invoiceDate ? new Date(poDoc.invoiceDate).toISOString() : new Date().toISOString(),
          createdAt: (poDoc as any).createdAt ? new Date((poDoc as any).createdAt).toISOString() : new Date().toISOString(),
          updatedAt: (poDoc as any).updatedAt ? new Date((poDoc as any).updatedAt).toISOString() : new Date().toISOString(),
        };
      }

      return {
        success: true,
        updatedSupplier,
        updatedPO,
        refundAmount: returnResult?.cashRefundReceived || 0,
      };
    });

    if (result.success) {
      if (result.refundAmount && result.refundAmount > 0) {
        await triggerLiveRollupSync(tenantId);
      }
      revalidatePath("/dashboard");
      broadcastUpdate(tenantId, "inventory_returned_to_supplier");
      if (result.updatedSupplier) {
        broadcastUpdate(tenantId, "supplier_updated");
      }
      broadcastUpdate(tenantId, "purchase_order_updated");
    }

    return result;
  } catch (error: any) {
    console.error("Failed to return inventory to supplier:", error);
    return { success: false, error: "An unexpected error occurred. Please try again." };
  }
}


export async function deleteProductAction(rawInput: unknown): Promise<{
  success: boolean;
  product?: DashboardProduct;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = deleteProductSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const { id, reactivate } = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const product = await Product.findOne({
      _id: new Types.ObjectId(id),
      tenantId: new Types.ObjectId(tenantId),
    });

    if (!product) {
      return { success: false, error: "Product not found or access denied" };
    }

    const baseName = product.name
      .replace(/\s*\((Old|New|Batch[^\)]*)\)$/i, "")
      .trim();

    if (reactivate) {
      const escapedName = product.name
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const existingActive = await Product.findOne({
        tenantId: new Types.ObjectId(tenantId),
        _id: { $ne: product._id },
        isActive: true,
        name: { $regex: new RegExp(`^${escapedName}$`, "i") },
      });
      if (existingActive) {
        return {
          success: false,
          error: "An active product with this name already exists.",
        };
      }
      product.isActive = true;
      await product.save();
    } else {
      const retailStock = typeof product.stock === "number" ? product.stock : 0;
      const inUseUnits = typeof product.inUseUnitsCount === "number" ? product.inUseUnitsCount : 0;
      const defective = typeof product.defectiveStock === "number" ? product.defectiveStock : 0;

      const tenantObjId = new Types.ObjectId(tenantId);
      const [hasActiveOrders, linkedService, linkedPackage, hasOpenUnits] = await Promise.all([
        Order.exists({
          tenantId: tenantObjId,
          isDeleted: { $ne: true },
          "lineItems.itemId": product._id,
          status: { $in: ["created", "advance_paid", "replacement_pending", "replacement"] },
        }),
        Service.findOne({
          tenantId: tenantObjId,
          "products.productId": product._id,
        }).select("name").lean(),
        PackageTemplate.findOne({
          tenantId: tenantObjId,
          "products.productId": product._id,
        }).select("name").lean(),
        ProductUnit.exists({
          tenantId: tenantObjId,
          productId: product._id,
          status: "open",
        }),
      ]);

      if (retailStock > 0 || inUseUnits > 0 || defective > 0 || Boolean(hasOpenUnits)) {
        const parts: string[] = [];
        if (retailStock > 0) parts.push(`${retailStock} retail`);
        if (inUseUnits > 0 || hasOpenUnits) parts.push(`${Math.max(inUseUnits, hasOpenUnits ? 1 : 0)} in-use`);
        if (defective > 0) parts.push(`${defective} defective`);
        return {
          success: false,
          error: `Cannot delete product: Remaining inventory exists (${parts.join(", ")}). Clear or return stock to 0 first.`,
        };
      }

      if (hasActiveOrders) {
        return {
          success: false,
          error: "Cannot delete product: It is referenced by active orders awaiting pickup or replacement.",
        };
      }
      if (linkedService) {
        return {
          success: false,
          error: `Cannot delete product: Linked to service "${linkedService.name}". Remove it from the service first.`,
        };
      }
      if (linkedPackage) {
        return {
          success: false,
          error: `Cannot delete product: Included in package "${linkedPackage.name}". Remove it from the package first.`,
        };
      }

      await Product.deleteOne({
        _id: product._id,
        tenantId: tenantObjId,
      });
      // Restore clean name to remaining batch if only 1 active batch remains
      await cleanupProductBatchNames(tenantId, baseName);
    }

    revalidatePath("/dashboard");
    broadcastUpdate(
      tenantId,
      reactivate ? "product_updated" : "product_deleted",
    );

    return {
      success: true,
      product: mapStockProductToDashboard(product),
    };
  } catch (error) {
    console.error("Failed to delete/reactivate product:", error);
    return { success: false, error: "Failed to perform product operation" };
  }
}

function mapStockProductToDashboard(p: any): DashboardProduct {
  return {
    id: p._id.toString(),
    name: p.name,
    category: p.category,
    stock: p.stock,
    sell: p.stock,
    use: p.inUseUnitsCount || 0,
    defectiveStock: p.defectiveStock || 0,
    price: p.expectedSellPrice,
    purchaseCost: p.purchaseCost,
    lowStockThreshold: p.lowStockThreshold,
    description: p.description,
    barcode: p.barcode,
    hsnCode: p.hsnCode || undefined,
    isActive: p.isActive,
  };
}

async function processStockInItemsAndProducts({
  items,
  tenantId,
  shouldDeferStock,
  dbSession,
}: {
  items: Array<any>;
  tenantId: string;
  shouldDeferStock: boolean;
  dbSession: any;
}) {
  const updatedProductsList: DashboardProduct[] = [];
  const poItems: Array<Record<string, any>> = [];
  const replacementItemProductIds: Types.ObjectId[] = [];
  const seenItemKeys = new Set<string>();

  for (const item of items) {
    const itemKey =
      item.productId && item.productId !== "__new__"
        ? `id:${item.productId}`
        : `name:${item.productName.trim().toLowerCase()}`;
    if (seenItemKeys.has(itemKey)) {
      throw new Error(
        `Duplicate product "${item.productName}": A purchase order cannot contain the same product multiple times. Please combine the quantities into one entry.`,
      );
    }
    seenItemKeys.add(itemKey);
  }

  for (const item of items) {
    let product = null;
    if (
      item.productId &&
      item.productId !== "__new__" &&
      Types.ObjectId.isValid(item.productId)
    ) {
      product = await Product.findOne({
        _id: new Types.ObjectId(item.productId),
        tenantId,
      }).session(dbSession);
    }

    if (!product) {
      const escapedName = item.productName
        .trim()
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      product = await Product.findOne({
        tenantId: new Types.ObjectId(tenantId),
        name: { $regex: new RegExp(`^${escapedName}$`, "i") },
      }).session(dbSession);
    }

    let targetProduct = product;
    const gstPricing =
      item.basePurchaseCost !== undefined
        ? {
            baseUnitCost: round2(item.basePurchaseCost),
            gstPercent: item.gstPercent || 0,
            effectivePurchaseCost: round2(item.purchaseCost),
          }
        : computeGstPurchasePricing(
            item.purchaseCost,
            item.gstPercent || 0,
            item.gstIncluded === true,
          );
    const effectivePurchaseCost = gstPricing.effectivePurchaseCost;
    const normalizedHsn = item.hsnCode?.trim().toUpperCase() || undefined;
    const itemQty =
      typeof item.quantity === "number" && item.quantity > 0
        ? item.quantity
        : (item.quantityForSell || 0) + (item.quantityForUse || 0);

    if (!product) {
      const initialStock = shouldDeferStock ? 0 : itemQty;
      const [createdProduct] = await Product.create(
        [
          {
            tenantId: new Types.ObjectId(tenantId),
            name: item.productName.trim(),
            category: item.category?.trim() || "General Supplies",
            unit: "pieces",
            stock: initialStock,
            purchaseCost: effectivePurchaseCost,
            expectedSellPrice: item.expectedSellPrice,
            lowStockThreshold: 5,
            hsnCode: normalizedHsn,
            isActive: !shouldDeferStock,
          },
        ],
        { session: dbSession },
      );
      targetProduct = createdProduct;
      updatedProductsList.push(mapStockProductToDashboard(createdProduct));
    } else if (shouldDeferStock) {
      // Advance PO deferral: do not alter stock or split/rename existing catalog batches until delivery arrives
      targetProduct = product;
    } else if (product.isActive === false && (product.stock || 0) === 0) {
      // Unreceived placeholder product created on initial advance booking -> activate cleanly in-place on delivery
      product.purchaseCost = effectivePurchaseCost;
      product.expectedSellPrice = item.expectedSellPrice;
      product.stock = itemQty;
      product.isActive = true;
      if (item.category?.trim()) {
        product.category = item.category.trim();
      }
      if (normalizedHsn) {
        product.hsnCode = normalizedHsn;
      }
      await product.save({ session: dbSession });
      targetProduct = product;
      updatedProductsList.push(mapStockProductToDashboard(product));
    } else {
      const isReplacement = Boolean(
        item.isReplacement ||
          (effectivePurchaseCost === 0 && (product.defectiveStock || 0) > 0),
      );
      const priceChanged =
        !isReplacement &&
        (product.expectedSellPrice !== item.expectedSellPrice ||
          product.purchaseCost !== effectivePurchaseCost);

      if (!priceChanged) {
        targetProduct = product;
        if (isReplacement) {
          const defDeduct = Math.min(product.defectiveStock || 0, itemQty);
          product.defectiveStock = Math.max(
            0,
            (product.defectiveStock || 0) - defDeduct,
          );
          replacementItemProductIds.push(product._id);
        }
        const prevStock = typeof product.stock === "number" ? product.stock : 0;
        product.stock = prevStock + itemQty;
        if (
          item.category?.trim() &&
          (!product.category ||
            product.category === "General Supplies" ||
            product.category === "General")
        ) {
          product.category = item.category.trim();
        }
        if (normalizedHsn) {
          product.hsnCode = normalizedHsn;
        }
        if (product.isActive === false) {
          product.isActive = true;
        }
        await product.save({ session: dbSession });
        updatedProductsList.push(mapStockProductToDashboard(product));
      } else {
        const baseName = product.name
          .replace(/\s*\((Old|New|Batch[^\)]*)\)$/i, "")
          .trim();
        const escapedBase = baseName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        const activeSiblings = await Product.find({
          tenantId,
          isActive: true,
          name: new RegExp(
            `^${escapedBase}(\\s*\\((Old|New|Batch[^\)]*)\\))?$`,
            "i",
          ),
        }).session(dbSession);

        const matchingSibling = activeSiblings.find(
          (p) =>
            p.expectedSellPrice === item.expectedSellPrice &&
            p.purchaseCost === effectivePurchaseCost,
        );

        if (matchingSibling) {
          const prevStock =
            typeof matchingSibling.stock === "number" ? matchingSibling.stock : 0;
          matchingSibling.stock = prevStock + itemQty;
          if (normalizedHsn) {
            matchingSibling.hsnCode = normalizedHsn;
          }
          await matchingSibling.save({ session: dbSession });
          targetProduct = matchingSibling;
        } else {
          const totalBatches = activeSiblings.length + 1;

          if (totalBatches === 2) {
            const existing = activeSiblings[0];
            if (!existing.name.endsWith("(Old)")) {
              existing.name = `${baseName} (Old)`;
              await existing.save({ session: dbSession });
            }

            const [createdNew] = await Product.create(
              [
                {
                  tenantId,
                  name: `${baseName} (New)`,
                  category: product.category,
                  unit: "pieces",
                  purchaseCost: effectivePurchaseCost,
                  expectedSellPrice: item.expectedSellPrice,
                  stock: itemQty,
                  lowStockThreshold: product.lowStockThreshold,
                  description: product.description,
                  hsnCode: normalizedHsn || product.hsnCode,
                  isActive: true,
                },
              ],
              { session: dbSession },
            );
            targetProduct = createdNew;
          } else {
            for (const sib of activeSiblings) {
              const tag = `${baseName} (Batch ₹${sib.expectedSellPrice})`;
              if (sib.name !== tag) {
                const conflict = activeSiblings.some(
                  (o) => !o._id.equals(sib._id) && o.name === tag,
                );
                if (!conflict) {
                  sib.name = tag;
                  await sib.save({ session: dbSession });
                }
              }
            }

            let newTag = `${baseName} (Batch ₹${item.expectedSellPrice})`;
            if (activeSiblings.some((s) => s.name === newTag)) {
              newTag = `${baseName} (Batch ₹${item.expectedSellPrice} - New)`;
            }

            const [createdNew] = await Product.create(
              [
                {
                  tenantId,
                  name: newTag,
                  category: product.category,
                  unit: "pieces",
                  purchaseCost: effectivePurchaseCost,
                  expectedSellPrice: item.expectedSellPrice,
                  stock: itemQty,
                  lowStockThreshold: product.lowStockThreshold,
                  description: product.description,
                  hsnCode: normalizedHsn || product.hsnCode,
                  isActive: true,
                },
              ],
              { session: dbSession },
            );
            targetProduct = createdNew;
          }
        }

        for (const s of activeSiblings) {
          updatedProductsList.push(mapStockProductToDashboard(s));
        }
        if (
          targetProduct &&
          !activeSiblings.some((s) => s._id.equals(targetProduct!._id))
        ) {
          updatedProductsList.push(mapStockProductToDashboard(targetProduct));
        }
      }
    }

    if (targetProduct) {
      const itemTotal = round2(itemQty * effectivePurchaseCost);
      poItems.push({
        productId: targetProduct._id,
        productName: targetProduct.name,
        hsnCode: normalizedHsn || targetProduct.hsnCode || undefined,
        quantity: itemQty,
        quantityForSell: itemQty,
        quantityForUse: 0,
        purchaseCost: effectivePurchaseCost,
        basePurchaseCost: gstPricing.baseUnitCost,
        gstPercent: gstPricing.gstPercent,
        gstIncluded: item.gstIncluded === true,
        expectedSellPrice: item.expectedSellPrice,
        itemTotalCost: itemTotal,
      });
    }
  }

  return { poItems, updatedProductsList, replacementItemProductIds };
}

async function computeEnrichedPoGst({
  poItems,
  tenantObjectId,
  resolvedSupplierGstin,
  dbSession,
}: {
  poItems: Array<Record<string, any>>;
  tenantObjectId: Types.ObjectId;
  resolvedSupplierGstin?: string;
  dbSession: any;
}) {
  const tenantDoc = await Tenant.findById(tenantObjectId)
    .select("gstin stateCode")
    .session(dbSession)
    .lean();

  const gstSupplyContext = resolveGstSupplyContext({
    supplierGstin: resolvedSupplierGstin,
    salonGstin: tenantDoc?.gstin,
    salonStateCode: tenantDoc?.stateCode,
  });

  const enrichedPoItems = poItems.map((poIt) => {
    const bd = computeGstItemBreakdown({
      baseUnitCost: poIt.basePurchaseCost ?? poIt.purchaseCost,
      gstPercent: poIt.gstPercent ?? 0,
      effectivePurchaseCost: poIt.purchaseCost,
      quantity: poIt.quantity ?? 0,
      supplyType: gstSupplyContext.supplyType,
    });
    return {
      ...poIt,
      taxableAmount: bd.taxableAmount,
      gstAmount: bd.gstAmount,
      cgstPercent: bd.cgstPercent,
      cgstAmount: bd.cgstAmount,
      sgstPercent: bd.sgstPercent,
      sgstAmount: bd.sgstAmount,
      igstPercent: bd.igstPercent,
      igstAmount: bd.igstAmount,
      gstTaxType: bd.gstTaxType,
    };
  });

  const poGstBreakdown = {
    supplyType: gstSupplyContext.supplyType,
    usesUtgst: gstSupplyContext.usesUtgst,
    salonGstin: gstSupplyContext.salonGstin,
    salonStateCode: gstSupplyContext.salonStateCode,
    salonStateName: gstSupplyContext.salonStateName,
    supplierGstin: gstSupplyContext.supplierGstin,
    supplierStateCode: gstSupplyContext.supplierStateCode,
    supplierStateName: gstSupplyContext.supplierStateName,
    determinationReason: gstSupplyContext.determinationReason,
    totalTaxableAmount: round2(
      enrichedPoItems.reduce((sum, it) => sum + (it.taxableAmount || 0), 0),
    ),
    totalCgstAmount: round2(
      enrichedPoItems.reduce((sum, it) => sum + (it.cgstAmount || 0), 0),
    ),
    totalSgstAmount: round2(
      enrichedPoItems.reduce((sum, it) => sum + (it.sgstAmount || 0), 0),
    ),
    totalIgstAmount: round2(
      enrichedPoItems.reduce((sum, it) => sum + (it.igstAmount || 0), 0),
    ),
    totalGstAmount: round2(
      enrichedPoItems.reduce((sum, it) => sum + (it.gstAmount || 0), 0),
    ),
  };

  return { enrichedPoItems, poGstBreakdown };
}

async function syncReplacementLinksForReceivedStock({
  replacementItemProductIds,
  tenantObjectId,
  supplierId,
  dbSession,
}: {
  replacementItemProductIds: Types.ObjectId[];
  tenantObjectId: Types.ObjectId;
  supplierId?: Types.ObjectId;
  dbSession: any;
}) {
  if (replacementItemProductIds.length === 0) return false;
  if (supplierId) {
    const poWithReturns = await PurchaseOrder.find({
      tenantId: tenantObjectId,
      supplierId,
      "returns.productId": { $in: replacementItemProductIds },
      "returns.refundMode": "replacement_pending",
      "returns.replacementStatus": "pending",
    }).session(dbSession);

    for (const rPo of poWithReturns) {
      if (rPo.returns) {
        let changed = false;
        for (const ret of rPo.returns) {
          if (
            replacementItemProductIds.some((pId) => pId.equals(ret.productId)) &&
            ret.refundMode === "replacement_pending" &&
            ret.replacementStatus !== "fulfilled"
          ) {
            ret.replacementStatus = "fulfilled";
            changed = true;
          }
        }
        if (changed) {
          rPo.markModified("returns");
          await rPo.save({ session: dbSession });
        }
      }
    }
  }

  const matchingCRs = await CustomerReplacement.find({
    tenantId: tenantObjectId,
    productId: { $in: replacementItemProductIds },
    status: "pending_dealer",
  }).session(dbSession);

  for (const cr of matchingCRs) {
    cr.status = "arrived_call_client";
    const arriveNote = `[Stock Arrived from Dealer] Replaced items received on ${new Date().toLocaleDateString("en-IN")}. Call client to collect.`;
    cr.notes = cr.notes ? `${cr.notes}\n${arriveNote}` : arriveNote;
    await cr.save({ session: dbSession });
  }
  return true;
}

function serializeStockInResult(
  po: any,
  supp: any,
  exp: any,
): {
  purchaseOrder: DashboardPurchaseOrder;
  updatedSupplier: DashboardSupplier;
  newExpense?: DashboardExpense;
} {
  return {
    purchaseOrder: {
      id: po._id.toString(),
      purchaseOrderNumber: po.purchaseOrderNumber,
      supplierId: supp._id.toString(),
      supplierName: supp.name,
      supplierPhone: supp.phone || undefined,
      supplierCompany: supp.companyName || undefined,
      supplierGstin: po.supplierSnapshot?.gstin || supp.gstin || undefined,
      itemsCount: (po.items || []).length,
      items: resolvePurchaseOrderItems(po.items, po.returns),
      gstBreakdown: resolvePurchaseOrderGstBreakdown(po.gstBreakdown),
      payments: (po.payments || []).map((p: any) => ({
        amount: p.amount,
        paymentMode: p.paymentMode,
        recordedAt: p.recordedAt
          ? new Date(p.recordedAt).toISOString()
          : new Date().toISOString(),
        notes: p.notes,
        type: p.type,
        recordedBy: p.recordedBy,
      })),
      totalAmount: po.totalAmount,
      amountPaid: po.amountPaid,
      ledgerAdjustment: po.ledgerAdjustment,
      amountPending: po.amountPending,
      paymentMode: po.paymentMode,
      paymentStatus: po.paymentStatus,
      settlementMode: po.settlementMode,
      stockAllocated: po.stockAllocated,
      dueDate: po.dueDate ? new Date(po.dueDate).toISOString() : undefined,
      expectedDeliveryDate: po.expectedDeliveryDate
        ? new Date(po.expectedDeliveryDate).toISOString()
        : undefined,
      deliveryTime: po.deliveryTime,
      invoiceDate: po.invoiceDate
        ? new Date(po.invoiceDate).toISOString()
        : new Date().toISOString(),
      dealerInvoiceNumber: po.dealerInvoiceNumber,
      notes: po.notes,
      recordedBy: po.recordedBy,
      createdAt: po.createdAt
        ? new Date(po.createdAt).toISOString()
        : new Date().toISOString(),
    },
    updatedSupplier: {
      id: supp._id.toString(),
      name: supp.name,
      companyName: supp.companyName,
      phone: supp.phone || "",
      email: supp.email,
      address: supp.address,
      gstin: supp.gstin,
      notes: supp.notes,
      totalPurchases: supp.totalPurchases ?? 0,
      totalPaid: supp.totalPaid ?? 0,
      totalPending: supp.totalPending ?? 0,
      totalCredit: supp.totalCredit ?? 0,
      isActive: supp.isActive !== false,
    },
    newExpense: exp
      ? {
          id: exp._id.toString(),
          expenseNumber: exp.expenseNumber,
          desc: exp.title,
          amount: exp.amount,
          category: "Inventory purchase",
          time: "Today, Just now",
          isToday: true,
          createdAt: new Date().toISOString(),
          paymentMode: exp.paymentMode,
          recordedBy: exp.recordedBy,
          linkedPurchaseOrderId: po._id.toString(),
        }
      : undefined,
  };
}

export async function createPurchaseOrderAction(rawInput: unknown): Promise<{
  success: boolean;
  purchaseOrderNumber?: string;
  updatedProducts?: DashboardProduct[];
  purchaseOrder?: DashboardPurchaseOrder;
  newExpense?: DashboardExpense;
  updatedSupplier?: DashboardSupplier;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = createPurchaseOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    const invoiceDateCheck = validatePastOrPresentDate(input.invoiceDate, "Bill date & time");
    if (invoiceDateCheck.error) {
      return { success: false, error: invoiceDateCheck.error };
    }
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const result = await withTransaction(async (dbSession) => {
      const { fullNumber: poNumber } = await Counter.getNextSequence({
        tenantId,
        type: "purchase_order",
        session: dbSession,
      });

      const shouldDeferStock = input.settlementMode === "advance";
      const { poItems, updatedProductsList, replacementItemProductIds } =
        await processStockInItemsAndProducts({
          items: input.items,
          tenantId: String(tenantId),
          shouldDeferStock,
          dbSession,
        });

      const computedTotalAmount = round2(
        poItems.reduce((sum, it) => sum + it.itemTotalCost, 0),
      );
      const totalAmount =
        input.customTotalAmount !== undefined && input.customTotalAmount !== null
          ? round2(input.customTotalAmount)
          : computedTotalAmount;

      let finalAmountPaid: number;
      if (input.settlementMode === "completed") {
        finalAmountPaid =
          input.amountPaid !== undefined && input.amountPaid !== null
            ? input.amountPaid
            : totalAmount;
      } else if (
        input.settlementMode === "pending" ||
        input.settlementMode === "advance"
      ) {
        finalAmountPaid =
          input.amountPaid !== undefined && input.amountPaid !== null
            ? input.amountPaid
            : 0;
      } else if (input.paymentMode === "credit") {
        finalAmountPaid =
          input.amountPaid !== undefined && input.amountPaid !== null
            ? input.amountPaid
            : 0;
      } else {
        finalAmountPaid =
          input.amountPaid !== undefined && input.amountPaid !== null
            ? input.amountPaid
            : totalAmount;
      }

      const creditUsed = Math.max(
        0,
        input.creditUsed ??
          (input.ledgerAdjustment && input.ledgerAdjustment > 0
            ? input.ledgerAdjustment
            : 0),
      );
      const oldDuesPaid = Math.max(0, input.oldDuesPaid ?? 0);
      const ledgerAdj = creditUsed;
      const totalEffectivePayment = finalAmountPaid + ledgerAdj;

      let paymentStatus: "paid" | "partial" | "unpaid";
      if (totalEffectivePayment >= totalAmount) {
        paymentStatus = "paid";
      } else if (totalEffectivePayment <= 0) {
        paymentStatus = "unpaid";
      } else {
        paymentStatus = "partial";
      }

      const amountPending = Math.max(0, round2(totalAmount - totalEffectivePayment));
      const effectivePaymentMode =
        finalAmountPaid <= 0
          ? "credit"
          : input.paymentMode === "credit"
            ? "cash"
            : input.paymentMode;

      const tenantObjectId = new Types.ObjectId(tenantId);
      const normalizedSupplierPhone = input.supplierPhone?.trim()
        ? formatPhoneNumber(input.supplierPhone)
        : "";

      const rawSupplierDigits = normalizedSupplierPhone
        .replace(/\D/g, "")
        .slice(-10);

      let supplier = null;
      if (input.supplierId && Types.ObjectId.isValid(input.supplierId)) {
        supplier = await Supplier.findOne({
          _id: new Types.ObjectId(input.supplierId),
          tenantId: tenantObjectId,
        }).session(dbSession);
      }
      if (!supplier && normalizedSupplierPhone) {
        supplier = await Supplier.findOne({
          tenantId: tenantObjectId,
          $or: [
            { phone: normalizedSupplierPhone },
            { phone: input.supplierPhone?.trim() },
            ...(rawSupplierDigits.length === 10
              ? [
                  { phone: rawSupplierDigits },
                  { phone: `+91${rawSupplierDigits}` },
                  { phone: `0${rawSupplierDigits}` },
                ]
              : []),
          ],
        }).session(dbSession);
      }
      if (!supplier) {
        supplier = await Supplier.findOne({
          tenantId: tenantObjectId,
          name: {
            $regex: new RegExp(
              `^${input.supplierName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
              "i",
            ),
          },
        }).session(dbSession);
      }

      const normalizedSupplierGstin = input.supplierGstin?.trim().toUpperCase() || undefined;

      if (!supplier) {
        const [createdSupplier] = await Supplier.create(
          [
            {
              tenantId: tenantObjectId,
              name: input.supplierName.trim(),
              phone: normalizedSupplierPhone,
              companyName: input.supplierCompany?.trim() || undefined,
              gstin: normalizedSupplierGstin,
              totalPurchases: totalAmount,
              totalPaid: finalAmountPaid + oldDuesPaid,
              totalPending: amountPending,
              totalCredit: 0,
              isActive: true,
            },
          ],
          { session: dbSession },
        );
        supplier = createdSupplier;
      } else {
        const oldSupplierName = supplier.name;
        const newSupplierName = input.supplierName?.trim();
        const supplierNameChanged = Boolean(
          newSupplierName && newSupplierName !== oldSupplierName,
        );

        if (supplierNameChanged && newSupplierName) {
          supplier.name = newSupplierName;
        }
        if (normalizedSupplierPhone) {
          supplier.phone = normalizedSupplierPhone;
        } else if (supplier.phone) {
          supplier.phone = formatPhoneNumber(supplier.phone) || supplier.phone;
        }
        if (input.supplierCompany?.trim()) {
          supplier.companyName = input.supplierCompany.trim();
        }
        if (normalizedSupplierGstin) {
          supplier.gstin = normalizedSupplierGstin;
        }
        supplier.totalPurchases = (supplier.totalPurchases || 0) + totalAmount;
        supplier.totalPaid = (supplier.totalPaid || 0) + finalAmountPaid + oldDuesPaid;
        if (creditUsed > 0) {
          supplier.totalCredit = Math.max(0, (supplier.totalCredit || 0) - creditUsed);
        }
        supplier.totalPending = Math.max(
          0,
          (supplier.totalPending || 0) - oldDuesPaid + amountPending,
        );
        await supplier.save({ session: dbSession });

        if (supplierNameChanged && newSupplierName) {
          await PurchaseOrder.updateMany(
            {
              tenantId: tenantObjectId,
              $or: [
                { supplierId: supplier._id },
                { "supplierSnapshot.phone": normalizedSupplierPhone },
                ...(rawSupplierDigits.length === 10
                  ? [
                      { "supplierSnapshot.phone": rawSupplierDigits },
                      { "supplierSnapshot.phone": `+91${rawSupplierDigits}` },
                      {
                        "supplierSnapshot.phone": `+91 ${rawSupplierDigits.slice(0, 5)} ${rawSupplierDigits.slice(5)}`,
                      },
                      { "supplierSnapshot.phone": `0${rawSupplierDigits}` },
                    ]
                  : []),
              ],
            },
            {
              $set: {
                "supplierSnapshot.name": newSupplierName,
                "supplierSnapshot.phone":
                  normalizedSupplierPhone || supplier.phone,
                ...(supplier.companyName
                  ? { "supplierSnapshot.companyName": supplier.companyName }
                  : {}),
              },
            },
            { session: dbSession },
          );
        }
      }

      const resolvedSupplierGstin =
        supplier.gstin || normalizedSupplierGstin || undefined;
      const { enrichedPoItems, poGstBreakdown } = await computeEnrichedPoGst({
        poItems,
        tenantObjectId,
        resolvedSupplierGstin,
        dbSession,
      });

      const [createdPO] = await PurchaseOrder.create(
        [
          {
            tenantId: tenantObjectId,
            purchaseOrderNumber: poNumber,
            supplierId: supplier._id,
            supplierSnapshot: {
              name: supplier.name,
              phone:
                (supplier.phone ? formatPhoneNumber(supplier.phone) || supplier.phone : "") ||
                normalizedSupplierPhone ||
                "",
              companyName:
                supplier.companyName || input.supplierCompany || undefined,
              gstin: resolvedSupplierGstin,
            },
            items: enrichedPoItems,
            gstBreakdown: poGstBreakdown,
            payments: [
              ...(creditUsed > 0
                ? [
                    {
                      amount: creditUsed,
                      paymentMode: "credit" as any,
                      notes: `[Supplier Credit Applied] ₹${creditUsed} used from supplier credit balance`,
                      recordedBy: (userRole === "staff" ? "staff" : "owner") as "owner" | "staff",
                      type: "supplier_credit_applied",
                    },
                  ]
                : []),
              ...(finalAmountPaid > 0
                ? [
                    {
                      amount: finalAmountPaid,
                      paymentMode:
                        effectivePaymentMode === "credit"
                          ? "cash"
                          : effectivePaymentMode,
                      notes: input.notes || undefined,
                      recordedBy:
                        (userRole === "staff" ? "staff" : "owner") as "owner" | "staff",
                      type:
                        finalAmountPaid + creditUsed >= totalAmount
                          ? "full_payment"
                          : "initial",
                    },
                  ]
                : []),
            ],
            totalAmount,
            amountPaid: finalAmountPaid,
            ledgerAdjustment: ledgerAdj !== 0 ? ledgerAdj : undefined,
            amountPending,
            paymentMode: effectivePaymentMode,
            paymentStatus,
            settlementMode: input.settlementMode || "completed",
            stockAllocated: !shouldDeferStock,
            dueDate: input.dueDate ? new Date(input.dueDate) : undefined,
            expectedDeliveryDate: input.expectedDeliveryDate
              ? new Date(input.expectedDeliveryDate)
              : undefined,
            deliveryTime: input.deliveryTime?.trim() || undefined,
            invoiceDate: invoiceDateCheck.date ?? new Date(),
            dealerInvoiceNumber: input.dealerInvoiceNumber || undefined,
            notes: input.notes || undefined,
            recordedBy: (userRole === "staff" ? "staff" : "owner") as "owner" | "staff",
          },
        ],
        { session: dbSession },
      );

      const totalCashPaid = finalAmountPaid + oldDuesPaid;
      let createdExpenseDoc: any = null;
      if (totalCashPaid > 0) {
        const { fullNumber: expenseNumber } = await Counter.getNextSequence({
          tenantId: tenantObjectId,
          type: "expense",
          session: dbSession,
        });
        const [createdExp] = await Expense.create(
          [
            {
              tenantId: tenantObjectId,
              expenseNumber,
              title:
                oldDuesPaid > 0
                  ? `Stock In (${formatDisplayNumber(poNumber)}) & Past Dues (₹${oldDuesPaid.toLocaleString("en-IN")}) — ${input.supplierName}`
                  : `Stock In (${formatDisplayNumber(poNumber)}) — ${input.supplierName}`,
              category: "inventory_purchase",
              amount: totalCashPaid,
              paymentMode:
                effectivePaymentMode === "cash" ||
                effectivePaymentMode === "upi" ||
                effectivePaymentMode === "card" ||
                effectivePaymentMode === "bank_transfer"
                  ? effectivePaymentMode
                  : "cash",
              linkedPurchaseOrderId: createdPO._id,
              expenseDate: invoiceDateCheck.date ?? new Date(),
              recordedBy: userRole === "staff" ? "staff" : "owner",
            },
          ],
          { session: dbSession },
        );
        createdExpenseDoc = createdExp;
      }

      const hasReplacements = await syncReplacementLinksForReceivedStock({
        replacementItemProductIds,
        tenantObjectId,
        supplierId: supplier._id,
        dbSession,
      });

      return {
        poNumber,
        updatedProductsList,
        createdPO,
        supplierDoc: supplier,
        createdExpenseDoc,
        hasReplacements,
      };
    });

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "purchase_order_created");
    broadcastUpdate(tenantId, "supplier_updated");
    if (result.hasReplacements) {
      broadcastUpdate(tenantId, "customer_replacement_updated");
    }
    if (result.updatedProductsList && result.updatedProductsList.length > 0) {
      broadcastUpdate(tenantId, "stock_in_created");
    }
    if (result.createdExpenseDoc) {
      await triggerLiveRollupSync(tenantId, [result.createdExpenseDoc.expenseDate]);
    }

    const serialized = serializeStockInResult(
      result.createdPO,
      result.supplierDoc,
      result.createdExpenseDoc,
    );

    return {
      success: true,
      purchaseOrderNumber: result.poNumber,
      updatedProducts: result.updatedProductsList,
      purchaseOrder: serialized.purchaseOrder,
      newExpense: serialized.newExpense,
      updatedSupplier: serialized.updatedSupplier,
    };
  } catch (error) {
    const errorMsg =
      error instanceof Error && error.message
        ? error.message
        : "Failed to create purchase order";
    return { success: false, error: errorMsg };
  }
}

export async function completeAdvancePurchaseOrderAction(
  rawInput: unknown,
): Promise<{
  success: boolean;
  purchaseOrder?: DashboardPurchaseOrder;
  updatedProducts?: DashboardProduct[];
  updatedSupplier?: DashboardSupplier;
  newExpense?: DashboardExpense;
  overpaidCreditAdded?: number;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = completeAdvancePurchaseOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    const invoiceDateCheck = validatePastOrPresentDate(input.invoiceDate, "Bill date & time");
    if (invoiceDateCheck.error) {
      return { success: false, error: invoiceDateCheck.error };
    }
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);

    const result = await withTransaction(async (dbSession) => {
      const poQuery = Types.ObjectId.isValid(input.purchaseOrderId)
        ? {
            tenantId: tenantObjectId,
            $or: [
              { _id: new Types.ObjectId(input.purchaseOrderId) },
              { purchaseOrderNumber: input.purchaseOrderId },
            ],
          }
        : {
            tenantId: tenantObjectId,
            purchaseOrderNumber: input.purchaseOrderId,
          };

      const po = await PurchaseOrder.findOne(poQuery).session(dbSession);
      if (!po) {
        throw new Error("Advance purchase order not found");
      }
      if (po.stockAllocated) {
        throw new Error("This purchase order has already been received into inventory");
      }

      const supplier = await Supplier.findOne({
        _id: po.supplierId,
        tenantId: tenantObjectId,
      }).session(dbSession);
      if (!supplier) {
        throw new Error("Linked supplier record not found");
      }

      const { poItems, updatedProductsList, replacementItemProductIds } =
        await processStockInItemsAndProducts({
          items: input.items,
          tenantId: String(tenantId),
          shouldDeferStock: false,
          dbSession,
        });

      const computedTotalAmount = round2(
        poItems.reduce((sum, it) => sum + it.itemTotalCost, 0),
      );
      const finalTotalAmount =
        input.customTotalAmount !== undefined && input.customTotalAmount !== null
          ? round2(input.customTotalAmount)
          : computedTotalAmount;

      const priorTotalAmount = po.totalAmount || 0;
      const priorPaid = po.amountPaid || 0;
      const priorCreditUsed = po.ledgerAdjustment || 0;
      const priorPending = po.amountPending || 0;
      const alreadyCovered = round2(priorPaid + priorCreditUsed);

      const remainingAfterAdvance = Math.max(0, round2(finalTotalAmount - alreadyCovered));
      const overpaidCreditAdded = Math.max(0, round2(alreadyCovered - finalTotalAmount));

      const requestedCreditNow = Math.max(0, input.creditUsed ?? 0);
      if (requestedCreditNow > (supplier.totalCredit || 0)) {
        throw new Error(
          `Requested credit (₹${requestedCreditNow}) exceeds available supplier credit (₹${supplier.totalCredit || 0})`,
        );
      }
      const creditUsedNow = Math.min(requestedCreditNow, remainingAfterAdvance);
      const afterCreditBalance = Math.max(
        0,
        round2(remainingAfterAdvance - creditUsedNow),
      );

      let paidNow = 0;
      if (input.settlementMode === "completed") {
        paidNow =
          input.amountPaid !== undefined && input.amountPaid !== null
            ? Math.min(afterCreditBalance, Math.max(0, input.amountPaid))
            : afterCreditBalance;
      } else {
        paidNow =
          input.amountPaid !== undefined && input.amountPaid !== null
            ? Math.min(afterCreditBalance, Math.max(0, input.amountPaid))
            : 0;
      }

      const oldDuesPaid =
        input.settlementMode === "completed" ? Math.max(0, input.oldDuesPaid ?? 0) : 0;

      const newAmountPaid = round2(priorPaid + paidNow);
      const newLedgerAdjustment = round2(priorCreditUsed + creditUsedNow);
      const newEffectiveCovered = round2(newAmountPaid + newLedgerAdjustment);
      const newAmountPending = Math.max(
        0,
        round2(finalTotalAmount - newEffectiveCovered),
      );

      let paymentStatus: "paid" | "partial" | "unpaid";
      if (newEffectiveCovered >= finalTotalAmount || newAmountPending <= 0) {
        paymentStatus = "paid";
      } else if (newEffectiveCovered <= 0) {
        paymentStatus = "unpaid";
      } else {
        paymentStatus = "partial";
      }

      const normalizedSupplierPhone = input.supplierPhone?.trim()
        ? formatPhoneNumber(input.supplierPhone)
        : supplier.phone || "";
      const normalizedSupplierGstin = input.supplierGstin?.trim().toUpperCase() || undefined;
      if (normalizedSupplierPhone) supplier.phone = normalizedSupplierPhone;
      if (input.supplierCompany?.trim()) {
        supplier.companyName = input.supplierCompany.trim();
      }
      if (normalizedSupplierGstin) {
        supplier.gstin = normalizedSupplierGstin;
      }

      supplier.totalPurchases = Math.max(
        0,
        round2((supplier.totalPurchases || 0) + (finalTotalAmount - priorTotalAmount)),
      );
      supplier.totalPaid = round2((supplier.totalPaid || 0) + paidNow + oldDuesPaid);
      supplier.totalCredit = Math.max(
        0,
        round2((supplier.totalCredit || 0) - creditUsedNow + overpaidCreditAdded),
      );
      supplier.totalPending = Math.max(
        0,
        round2(
          (supplier.totalPending || 0) - priorPending - oldDuesPaid + newAmountPending,
        ),
      );
      await supplier.save({ session: dbSession });

      const resolvedSupplierGstin =
        normalizedSupplierGstin || supplier.gstin || undefined;
      const { enrichedPoItems, poGstBreakdown } = await computeEnrichedPoGst({
        poItems,
        tenantObjectId,
        resolvedSupplierGstin,
        dbSession,
      });

      if (!po.payments) po.payments = [];
      if (po.payments.length === 0 && priorPaid > 0) {
        po.payments.push({
          amount: priorPaid,
          paymentMode: po.paymentMode !== "credit" ? (po.paymentMode as any) : "cash",
          notes: po.notes || "Advance deposit",
          recordedBy: po.recordedBy || "owner",
          type: "initial",
          recordedAt: (po as any).createdAt || new Date(),
        });
      }
      if (creditUsedNow > 0) {
        po.payments.push({
          amount: creditUsedNow,
          paymentMode: "credit" as any,
          notes: `[Supplier Credit Applied] ₹${creditUsedNow} used upon delivery`,
          recordedBy: userRole === "staff" ? "staff" : "owner",
          type: "supplier_credit_applied",
          recordedAt: new Date(),
        });
      }
      if (paidNow > 0) {
        po.payments.push({
          amount: paidNow,
          paymentMode:
            input.paymentMode === "credit" ? "cash" : input.paymentMode,
          notes: input.notes?.trim() || "Delivery settlement",
          recordedBy: userRole === "staff" ? "staff" : "owner",
          type: "settlement",
          recordedAt: new Date(),
        });
      }

      po.supplierSnapshot = {
        name: supplier.name,
        phone: normalizedSupplierPhone || "",
        companyName: supplier.companyName || input.supplierCompany || undefined,
        gstin: resolvedSupplierGstin,
      };
      po.items = enrichedPoItems as any;
      po.gstBreakdown = poGstBreakdown as any;
      po.totalAmount = finalTotalAmount;
      po.amountPaid = newAmountPaid;
      po.ledgerAdjustment = newLedgerAdjustment !== 0 ? newLedgerAdjustment : undefined;
      po.amountPending = newAmountPending;
      po.paymentMode =
        paidNow > 0
          ? input.paymentMode === "credit"
            ? "cash"
            : input.paymentMode
          : po.paymentMode;
      po.paymentStatus = paymentStatus;
      po.settlementMode = input.settlementMode;
      po.stockAllocated = true;
      po.dueDate =
        input.settlementMode === "pending" && input.dueDate
          ? new Date(input.dueDate)
          : undefined;
      po.invoiceDate = invoiceDateCheck.date ?? new Date();
      po.dealerInvoiceNumber =
        input.dealerInvoiceNumber?.trim() || po.dealerInvoiceNumber || undefined;
      if (overpaidCreditAdded > 0) {
        const creditNote = `[Advance Credit] ₹${overpaidCreditAdded} excess advance added to supplier credit balance`;
        const baseNotes = input.notes?.trim();
        po.notes = baseNotes ? `${baseNotes}\n${creditNote}` : creditNote;
      } else if (input.notes !== undefined) {
        po.notes = input.notes.trim() || undefined;
      }

      await po.save({ session: dbSession });

      const totalCashPaid = paidNow + oldDuesPaid;
      let createdExpenseDoc: any = null;
      if (totalCashPaid > 0) {
        const { fullNumber: expenseNumber } = await Counter.getNextSequence({
          tenantId: tenantObjectId,
          type: "expense",
          session: dbSession,
        });
        const expMode =
          input.paymentMode === "cash" ||
          input.paymentMode === "upi" ||
          input.paymentMode === "card" ||
          input.paymentMode === "bank_transfer"
            ? input.paymentMode
            : "cash";
        const [createdExp] = await Expense.create(
          [
            {
              tenantId: tenantObjectId,
              expenseNumber,
              title:
                oldDuesPaid > 0
                  ? `Delivery Settled (${formatDisplayNumber(po.purchaseOrderNumber)}) & Past Dues (₹${oldDuesPaid.toLocaleString("en-IN")}) — ${supplier.name}`
                  : `Delivery Settled (${formatDisplayNumber(po.purchaseOrderNumber)}) — ${supplier.name}`,
              category: "inventory_purchase",
              amount: totalCashPaid,
              paymentMode: expMode,
              linkedPurchaseOrderId: po._id,
              expenseDate: invoiceDateCheck.date ?? new Date(),
              recordedBy: userRole === "staff" ? "staff" : "owner",
            },
          ],
          { session: dbSession },
        );
        createdExpenseDoc = createdExp;
      }

      const hasReplacements = await syncReplacementLinksForReceivedStock({
        replacementItemProductIds,
        tenantObjectId,
        supplierId: supplier._id,
        dbSession,
      });

      return {
        po,
        supplier,
        createdExpenseDoc,
        updatedProductsList,
        overpaidCreditAdded,
        hasReplacements,
      };
    });

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "purchase_order_updated");
    broadcastUpdate(tenantId, "supplier_updated");
    if (result.updatedProductsList.length > 0) {
      broadcastUpdate(tenantId, "stock_in_created");
      broadcastUpdate(tenantId, "inventory_updated");
    }
    if (result.hasReplacements) {
      broadcastUpdate(tenantId, "customer_replacement_updated");
    }
    if (result.createdExpenseDoc) {
      await triggerLiveRollupSync(tenantId, [result.createdExpenseDoc.expenseDate]);
    }

    const serialized = serializeStockInResult(
      result.po,
      result.supplier,
      result.createdExpenseDoc,
    );

    return {
      success: true,
      purchaseOrder: serialized.purchaseOrder,
      updatedProducts: result.updatedProductsList,
      updatedSupplier: serialized.updatedSupplier,
      newExpense: serialized.newExpense,
      overpaidCreditAdded: result.overpaidCreditAdded,
    };
  } catch (error) {
    console.error("Failed to complete advance purchase order:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to complete advance purchase order",
    };
  }
}

export async function recordPurchaseOrderPaymentAction(
  rawInput: unknown,
): Promise<{
  success: boolean;
  purchaseOrder?: DashboardPurchaseOrder;
  supplier?: DashboardSupplier;
  newExpense?: DashboardExpense;
  updatedProducts?: DashboardProduct[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = recordPurchaseOrderPaymentSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);

    const result = await withTransaction(async (dbSession) => {
      // Find purchase order
      const query = Types.ObjectId.isValid(input.purchaseOrderId)
        ? {
          tenantId: tenantObjectId,
          $or: [
            { _id: new Types.ObjectId(input.purchaseOrderId) },
            { purchaseOrderNumber: input.purchaseOrderId },
          ],
        }
        : {
          tenantId: tenantObjectId,
          purchaseOrderNumber: input.purchaseOrderId,
        };

      const po = await PurchaseOrder.findOne(query).session(dbSession);
      if (!po) {
        throw new Error("Purchase order not found");
      }

      // Check if already fully settled
      if (
        (po.paymentStatus === "paid" || po.amountPending <= 0) &&
        po.stockAllocated
      ) {
        throw new Error("Purchase order is already fully paid and settled");
      }

      if (input.amount < 0) {
        throw new Error("Payment amount cannot be negative");
      }

      let supplierDoc: any = null;
      if (po.supplierId) {
        supplierDoc = await Supplier.findOne({
          _id: po.supplierId,
          tenantId: tenantObjectId,
        }).session(dbSession);
      }

      const requestedCredit = input.creditUsed || 0;
      if (requestedCredit > 0) {
        const availableCredit = supplierDoc?.totalCredit || 0;
        if (requestedCredit > availableCredit) {
          throw new Error(
            `Requested credit (₹${requestedCredit}) exceeds available supplier credit (₹${availableCredit})`,
          );
        }
      }

      const totalPayment = input.amount + requestedCredit;

      if (totalPayment === 0 && (po.amountPending > 0 || po.stockAllocated)) {
        throw new Error("Payment amount must be greater than 0");
      }

      if (totalPayment > po.amountPending) {
        throw new Error(
          `Total settlement payment (₹${totalPayment}) exceeds current pending balance (₹${po.amountPending})`,
        );
      }

      // Update PurchaseOrder
      const priorPaid = po.amountPaid;
      if (totalPayment > 0) {
        po.amountPaid += input.amount;
        if (requestedCredit > 0) {
          po.ledgerAdjustment = (po.ledgerAdjustment || 0) + requestedCredit;
        }
        po.amountPending = Math.max(0, po.amountPending - totalPayment);

        if (!po.payments) po.payments = [];
        if (po.payments.length === 0 && priorPaid > 0) {
          po.payments.push({
            amount: priorPaid,
            paymentMode:
              po.paymentMode !== "credit" ? (po.paymentMode as any) : "cash",
            notes: po.notes,
            recordedBy: po.recordedBy || "owner",
            type: "initial",
          });
        }

        if (requestedCredit > 0) {
          po.payments.push({
            amount: requestedCredit,
            paymentMode: "credit" as any,
            notes: `[Supplier Credit Applied] ₹${requestedCredit} used from supplier credit balance`,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "supplier_credit_applied",
            recordedAt: new Date(),
          });
        }

        if (input.amount > 0) {
          po.payments.push({
            amount: input.amount,
            paymentMode: input.paymentMode,
            notes: input.notes?.trim() || undefined,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "settlement",
            recordedAt: new Date(),
          });
        }
      } else if (input.notes?.trim()) {
        if (!po.payments) po.payments = [];
        po.payments.push({
          amount: 0,
          paymentMode: input.paymentMode,
          notes: `Settled: ${input.notes.trim()}`,
          recordedBy: userRole === "staff" ? "staff" : "owner",
          type: "settlement",
          recordedAt: new Date(),
        });
      }

      // Recalculate paymentStatus using the same rule:
      // if (amountPaid >= totalAmount) → "paid"
      // else if (amountPaid <= 0) → "unpaid"
      // else → "partial"
      const effectiveTotalCovered = po.amountPaid + (po.ledgerAdjustment || 0);
      if (effectiveTotalCovered >= po.totalAmount || po.amountPending <= 0) {
        po.paymentStatus = "paid";
      } else if (effectiveTotalCovered <= 0) {
        po.paymentStatus = "unpaid";
      } else {
        po.paymentStatus = "partial";
      }

      // If purchase order is now fully paid (or 0-due settlement) and stock hasn't been allocated yet, allocate stock
      const updatedProductsList: DashboardProduct[] = [];
      if (
        (po.paymentStatus === "paid" || input.amount === 0) &&
        !po.stockAllocated
      ) {
        for (const item of po.items || []) {
          if (!item.productId) continue;
          let prod = null;
          if (Types.ObjectId.isValid(item.productId)) {
            prod = await Product.findOne({
              _id: new Types.ObjectId(item.productId),
              tenantId: tenantObjectId,
            }).session(dbSession);
          }
          if (!prod && item.productName) {
            prod = await Product.findOne({
              tenantId: tenantObjectId,
              name: item.productName.trim(),
            }).session(dbSession);
          }
          if (prod) {
            const addedQty = typeof item.quantity === "number" && item.quantity > 0
              ? item.quantity
              : ((item.quantityForSell || 0) + (item.quantityForUse || 0));
            prod.stock = (prod.stock || 0) + addedQty;
            if (prod.isActive === false) prod.isActive = true;
            await prod.save({ session: dbSession });
            updatedProductsList.push({
              id: prod._id.toString(),
              name: prod.name,
              category: prod.category,
              stock: prod.stock,
              sell: prod.stock,
              use: prod.inUseUnitsCount || 0,
              defectiveStock: prod.defectiveStock || 0,
              price: prod.expectedSellPrice,
              purchaseCost: prod.purchaseCost,
              lowStockThreshold: prod.lowStockThreshold,
              description: prod.description,
              barcode: prod.barcode,
              isActive: prod.isActive,
            });
          }
        }
        po.stockAllocated = true;
        po.settlementMode = "completed";
      }

      await po.save({ session: dbSession });

      // Update linked Supplier in the same transaction (if cash payment or credit used)
      let updatedSupplierDoc = null;
      if (po.supplierId && totalPayment > 0) {
        const supplier = supplierDoc || await Supplier.findOne({
          _id: po.supplierId,
          tenantId: tenantObjectId,
        }).session(dbSession);
        if (supplier) {
          if (input.amount > 0) {
            supplier.totalPaid = (supplier.totalPaid || 0) + input.amount;
          }
          if (requestedCredit > 0) {
            supplier.totalCredit = Math.max(0, (supplier.totalCredit || 0) - requestedCredit);
          }
          supplier.totalPending = Math.max(0, (supplier.totalPending || 0) - totalPayment);
          await supplier.save({ session: dbSession });
          updatedSupplierDoc = supplier;
        }
      }

      // Record Expense for this payment (only if payment > 0)
      let createdExpDoc: any = null;
      if (input.amount > 0) {
        const { fullNumber: expenseNumber } = await Counter.getNextSequence({
          tenantId: tenantObjectId,
          type: "expense",
          session: dbSession,
        });

        const [createdExp] = await Expense.create(
          [
            {
              tenantId: tenantObjectId,
              expenseNumber,
              title: `PO Payment (${formatDisplayNumber(po.purchaseOrderNumber)}) — ${po.supplierSnapshot?.name || "Supplier"}`,
              category: "inventory_purchase",
              amount: input.amount,
              paymentMode: input.paymentMode,
              linkedPurchaseOrderId: po._id,
              expenseDate: new Date(),
              notes: input.notes?.trim() || undefined,
              recordedBy: userRole === "staff" ? "staff" : "owner",
            },
          ],
          { session: dbSession },
        );
        createdExpDoc = createdExp;
      }

      return {
        po,
        supplier: updatedSupplierDoc,
        createdExp: createdExpDoc,
        updatedProductsList,
      };
    });

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "purchase_order_updated");
    if (result.updatedProductsList && result.updatedProductsList.length > 0) {
      broadcastUpdate(tenantId, "inventory_updated");
    }
    if (result.createdExp) {
      await triggerLiveRollupSync(tenantId, [result.createdExp.expenseDate]);
    }

    return {
      success: true,
      purchaseOrder: {
        id: result.po._id.toString(),
        purchaseOrderNumber: result.po.purchaseOrderNumber,
        supplierId: result.po.supplierId?.toString() || "",
        supplierName: result.po.supplierSnapshot?.name || "Supplier",
        supplierPhone: result.po.supplierSnapshot?.phone || undefined,
        supplierCompany: result.po.supplierSnapshot?.companyName || undefined,
        supplierGstin: result.po.supplierSnapshot?.gstin || undefined,
        itemsCount: result.po.items?.length || 0,
        items: resolvePurchaseOrderItems(result.po.items, result.po.returns),
        gstBreakdown: resolvePurchaseOrderGstBreakdown(result.po.gstBreakdown),
        payments: (result.po.payments || []).map((p: any) => ({
          amount: p.amount,
          paymentMode: p.paymentMode,
          notes: p.notes,
          recordedBy: p.recordedBy,
          type: p.type || "settlement",
          recordedAt: p.recordedAt
            ? new Date(p.recordedAt).toISOString()
            : new Date().toISOString(),
        })),
        totalAmount: result.po.totalAmount,
        amountPaid: result.po.amountPaid,
        ledgerAdjustment: result.po.ledgerAdjustment,
        amountPending: result.po.amountPending,
        paymentMode: result.po.paymentMode,
        paymentStatus: result.po.paymentStatus,
        settlementMode: result.po.settlementMode,
        stockAllocated: result.po.stockAllocated,
        dueDate: result.po.dueDate
          ? new Date(result.po.dueDate).toISOString()
          : undefined,
        expectedDeliveryDate: result.po.expectedDeliveryDate
          ? new Date(result.po.expectedDeliveryDate).toISOString()
          : undefined,
        deliveryTime: result.po.deliveryTime,
        invoiceDate: result.po.invoiceDate
          ? new Date(result.po.invoiceDate).toISOString()
          : new Date().toISOString(),
        dealerInvoiceNumber: result.po.dealerInvoiceNumber,
        notes: result.po.notes,
        createdAt: result.po.createdAt
          ? new Date(result.po.createdAt).toISOString()
          : new Date().toISOString(),
        updatedAt: result.po.updatedAt
          ? new Date(result.po.updatedAt).toISOString()
          : new Date().toISOString(),
        lastUpdatedTime: "Today, Just now",
      },
      supplier: result.supplier
        ? {
          id: result.supplier._id.toString(),
          name: result.supplier.name,
          companyName: result.supplier.companyName,
          phone: result.supplier.phone || "",
          email: result.supplier.email,
          address: result.supplier.address,
          gstin: result.supplier.gstin,
          notes: result.supplier.notes,
          totalPurchases: result.supplier.totalPurchases ?? 0,
          totalPaid: result.supplier.totalPaid ?? 0,
          totalPending: result.supplier.totalPending ?? 0,
          totalCredit: result.supplier.totalCredit ?? 0,
          isActive: result.supplier.isActive !== false,
        }
        : undefined,
      newExpense: result.createdExp
        ? {
          id: result.createdExp._id.toString(),
          expenseNumber: result.createdExp.expenseNumber,
          desc: result.createdExp.title,
          amount: result.createdExp.amount,
          category: "Inventory purchase",
          time: "Today, Just now",
          isToday: true,
          createdAt: new Date().toISOString(),
          paymentMode: result.createdExp.paymentMode,
          recordedBy: result.createdExp.recordedBy,
          linkedPurchaseOrderId: (
            result.createdExp.linkedPurchaseOrderId || result.po._id
          ).toString(),
        }
        : undefined,
      updatedProducts: result.updatedProductsList,
    };
  } catch (error) {
    const errorMsg =
      "Failed to record purchase order payment";
    return { success: false, error: errorMsg };
  }
}

export async function reschedulePurchaseOrderAction(
  rawInput: unknown,
): Promise<{
  success: boolean;
  purchaseOrder?: DashboardPurchaseOrder;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = reschedulePurchaseOrderSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);
    const query = Types.ObjectId.isValid(input.purchaseOrderId)
      ? {
        tenantId: tenantObjectId,
        $or: [
          { _id: new Types.ObjectId(input.purchaseOrderId) },
          { purchaseOrderNumber: input.purchaseOrderId },
        ],
      }
      : {
        tenantId: tenantObjectId,
        purchaseOrderNumber: input.purchaseOrderId,
      };

    const po = await PurchaseOrder.findOne(query);
    if (!po) {
      return { success: false, error: "Purchase order not found" };
    }

    if (input.expectedDeliveryDate !== undefined) {
      po.expectedDeliveryDate = input.expectedDeliveryDate
        ? new Date(input.expectedDeliveryDate)
        : undefined;
    }
    if (input.deliveryTime !== undefined) {
      po.deliveryTime = input.deliveryTime?.trim() || undefined;
    }
    if (input.dueDate !== undefined) {
      po.dueDate = input.dueDate ? new Date(input.dueDate) : undefined;
    }
    if (
      po.expectedDeliveryDate &&
      (!po.settlementMode || po.settlementMode === "completed")
    ) {
      if (
        po.paymentStatus === "partial" ||
        po.notes?.toLowerCase().includes("advance")
      ) {
        po.settlementMode = "advance";
      }
    }

    await po.save();

    broadcastUpdate(tenantId, "purchase_order_updated");

    const refreshed = await getPurchaseOrdersAction();
    const updatedPO = refreshed.purchaseOrders?.find(
      (p) => p.id === po._id.toString(),
    );

    return {
      success: true,
      purchaseOrder: updatedPO,
    };
  } catch (error) {
    const errorMsg =
      "Failed to reschedule purchase order";
    return { success: false, error: errorMsg };
  }
}

export async function getPurchaseOrdersAction(options?: {
  pendingOnly?: boolean;
  supplierId?: string;
}): Promise<{
  success: boolean;
  purchaseOrders: DashboardPurchaseOrder[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return {
        success: false,
        purchaseOrders: [],
        error: "Unauthorized session",
      };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, purchaseOrders: [], error: "Tenant not found" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);
    const filter: Record<string, unknown> = { tenantId: tenantObjectId };

    if (options?.pendingOnly) {
      filter.paymentStatus = { $ne: "paid" };
    }

    if (options?.supplierId && Types.ObjectId.isValid(options.supplierId)) {
      filter.supplierId = new Types.ObjectId(options.supplierId);
    }

    const sortOrder: Record<string, 1 | -1> = options?.pendingOnly
      ? { invoiceDate: 1 }
      : { invoiceDate: -1, createdAt: -1 };

    const rawOrders = await PurchaseOrder.find(filter).sort(sortOrder).lean();

    const poIds = rawOrders.map((po) => po._id);
    const linkedExpenses = await Expense.find({
      tenantId: tenantObjectId,
      linkedPurchaseOrderId: { $in: poIds },
    })
      .sort({ createdAt: 1 })
      .lean();

    const expensesByPoId = new Map<string, typeof linkedExpenses>();
    for (const exp of linkedExpenses) {
      if (exp.linkedPurchaseOrderId) {
        const key = exp.linkedPurchaseOrderId.toString();
        const list = expensesByPoId.get(key) || [];
        list.push(exp);
        expensesByPoId.set(key, list);
      }
    }

    // Lookup linked suppliers so bills always display the latest live supplier phone, name, and company
    const supplierIds = Array.from(
      new Set(
        rawOrders
          .map((po) => po.supplierId?.toString())
          .filter(
            (id): id is string => Boolean(id) && Types.ObjectId.isValid(id),
          ),
      ),
    ).map((id) => new Types.ObjectId(id));

    const suppliersList =
      supplierIds.length > 0
        ? await Supplier.find({
          _id: { $in: supplierIds },
          tenantId: tenantObjectId,
        }).lean()
        : [];

    const suppliersById = new Map(
      suppliersList.map((s) => [s._id.toString(), s]),
    );

    const purchaseOrders: DashboardPurchaseOrder[] = rawOrders.map((po) => {
      let payments: DashboardPurchaseOrderPayment[] = [];
      if (po.payments && po.payments.length > 0) {
        payments = po.payments.map((p: any) => ({
          amount: p.amount,
          paymentMode: p.paymentMode,
          notes: p.notes,
          recordedBy: p.recordedBy,
          type: p.type || "settlement",
          recordedAt: p.recordedAt
            ? new Date(p.recordedAt).toISOString()
            : po.createdAt
              ? new Date(po.createdAt).toISOString()
              : undefined,
        }));
      } else {
        const poExps = expensesByPoId.get(po._id.toString()) || [];
        if (poExps.length > 0) {
          payments = poExps.map((e, idx) => ({
            amount: e.amount,
            paymentMode: e.paymentMode as any,
            notes: e.notes,
            recordedBy: e.recordedBy,
            type:
              idx === 0 && poExps.length > 1
                ? "initial"
                : e.title?.toLowerCase().includes("stock in")
                  ? "initial"
                  : "settlement",
            recordedAt: e.expenseDate
              ? new Date(e.expenseDate).toISOString()
              : e.createdAt
                ? new Date(e.createdAt).toISOString()
                : undefined,
          }));
        } else if (po.amountPaid > 0) {
          payments = [
            {
              amount: po.amountPaid,
              paymentMode:
                po.paymentMode !== "credit" ? (po.paymentMode as any) : "cash",
              notes: po.notes,
              recordedBy: po.recordedBy || "owner",
              type:
                po.amountPaid >= po.totalAmount ? "full_payment" : "initial",
              recordedAt: po.createdAt
                ? new Date(po.createdAt).toISOString()
                : undefined,
            },
          ];
        }
      }

      const liveSupplier = po.supplierId
        ? suppliersById.get(po.supplierId.toString())
        : null;
      const supplierName =
        liveSupplier?.name || po.supplierSnapshot?.name || "Unknown Supplier";
      const supplierPhone = liveSupplier?.phone || po.supplierSnapshot?.phone;
      const supplierCompany =
        liveSupplier?.companyName || po.supplierSnapshot?.companyName;

      return {
        id: po._id.toString(),
        purchaseOrderNumber: po.purchaseOrderNumber,
        supplierId: po.supplierId?.toString() || "",
        supplierName,
        supplierPhone: supplierPhone || undefined,
        supplierCompany,
        supplierGstin: po.supplierSnapshot?.gstin || liveSupplier?.gstin || undefined,
        itemsCount: po.items?.length || 0,
        items: resolvePurchaseOrderItems(po.items, po.returns),
        gstBreakdown: resolvePurchaseOrderGstBreakdown(po.gstBreakdown),
        payments,
        returns: (() => {
          const mappedReturns: DashboardPurchaseOrderReturn[] = (
            po.returns || []
          ).map((r: any) => ({
            returnNumber: r.returnNumber || `RET-${formatDisplayNumber(po.purchaseOrderNumber)}`,
            productId: r.productId?.toString() || "",
            productName: r.productName || "Product",
            quantity: r.quantity || 0,
            stockType: r.stockType || "sell",
            unitCost: r.unitCost || 0,
            totalRefundAmount: r.totalRefundAmount || 0,
            refundMode: r.refundMode || "reduce_due",
            amountDeductedFromDue: r.amountDeductedFromDue || 0,
            replacementStatus: r.replacementStatus,
            notes: r.notes,
            recordedBy: r.recordedBy,
            returnedAt: r.returnedAt
              ? new Date(r.returnedAt).toISOString()
              : undefined,
          }));

          if (
            po.notes &&
            /\[Defective Credit Settle\]|\[Return Due Deduction\]/i.test(po.notes)
          ) {
            const regex1 =
              /\[Defective Credit Settle\]\s*Deducted\s*₹?([0-9,]+(?:\.[0-9]+)?)\s*(?:from due\s*)?for\s*(\d+)x\s*([^.\n]+)/gi;
            let match;
            while ((match = regex1.exec(po.notes)) !== null) {
              const amt = parseFloat(match[1].replace(/,/g, ""));
              const q = parseInt(match[2], 10) || 1;
              const pName = match[3].trim();
              if (
                !mappedReturns.some(
                  (r) =>
                    r.productName.toLowerCase().includes(pName.toLowerCase()) ||
                    r.amountDeductedFromDue === amt,
                )
              ) {
                mappedReturns.push({
                  returnNumber: `RET-${formatDisplayNumber(po.purchaseOrderNumber)}`,
                  productId: "",
                  productName: pName,
                  quantity: q,
                  stockType: "defective",
                  unitCost: amt / q,
                  totalRefundAmount: amt,
                  refundMode: "reduce_due",
                  amountDeductedFromDue: amt,
                  notes: `[Defective Credit Settle] Deducted ₹${amt} from due for ${q}x ${pName}`,
                  recordedBy: "owner",
                  returnedAt: po.createdAt
                    ? new Date(po.createdAt).toISOString()
                    : undefined,
                });
                if (
                  !payments.some(
                    (p) =>
                      (p.type === "return_due_deduction" ||
                        p.paymentMode === "reduce_due") &&
                      Math.abs(p.amount) === amt,
                  )
                ) {
                  payments.push({
                    amount: -amt,
                    paymentMode: "reduce_due",
                    notes: `[Defective Credit Settle] Deducted ₹${amt} from due for ${q}x ${pName}`,
                    recordedBy: "owner",
                    type: "return_due_deduction",
                    recordedAt: po.createdAt
                      ? new Date(po.createdAt).toISOString()
                      : undefined,
                  });
                }
              }
            }
          }

          return mappedReturns;
        })(),
        totalAmount: po.totalAmount,
        amountPaid: po.amountPaid,
        ledgerAdjustment: po.ledgerAdjustment,
        amountPending: po.amountPending,
        paymentMode: po.paymentMode,
        paymentStatus: po.paymentStatus,
        settlementMode: po.settlementMode,
        stockAllocated:
          po.stockAllocated ??
          (po.settlementMode === "completed" ||
            po.settlementMode === "pending"),
        dueDate: po.dueDate ? new Date(po.dueDate).toISOString() : undefined,
        expectedDeliveryDate: po.expectedDeliveryDate
          ? new Date(po.expectedDeliveryDate).toISOString()
          : undefined,
        deliveryTime: po.deliveryTime,
        invoiceDate: po.invoiceDate
          ? new Date(po.invoiceDate).toISOString()
          : new Date().toISOString(),
        dealerInvoiceNumber: po.dealerInvoiceNumber,
        notes: po.notes,
        recordedBy: po.recordedBy || undefined,
        createdAt: po.createdAt
          ? new Date(po.createdAt).toISOString()
          : new Date().toISOString(),
        updatedAt: po.updatedAt
          ? new Date(po.updatedAt).toISOString()
          : undefined,
        lastUpdatedTime: getBillLastUpdatedTime({ ...po, payments }),
      };
    });

    return { success: true, purchaseOrders };
  } catch (error) {
    console.error("Failed to get purchase orders:", error);
    return {
      success: false,
      purchaseOrders: [],
      error: "Failed to get purchase orders",
    };
  }
}

export async function getSuppliersAction(): Promise<{
  success: boolean;
  suppliers: DashboardSupplier[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, suppliers: [], error: "Unauthorized session" };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, suppliers: [], error: "Tenant not found" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);
    const docs = await Supplier.find({
      tenantId: tenantObjectId,
      isActive: true,
    })
      .sort({ updatedAt: -1 })
      .lean();

    const suppliers: DashboardSupplier[] = docs.map((doc) => ({
      id: doc._id.toString(),
      name: doc.name,
      companyName: doc.companyName,
      phone: doc.phone,
      email: doc.email,
      address: doc.address,
      gstin: doc.gstin,
      notes: doc.notes,
      totalPurchases: doc.totalPurchases ?? 0,
      totalPaid: doc.totalPaid ?? 0,
      totalPending: Math.max(0, doc.totalPending ?? 0),
      totalCredit: Math.max(0, doc.totalCredit ?? (doc.totalPending < 0 ? Math.abs(doc.totalPending) : 0)),
      isActive: doc.isActive,
    }));

    return { success: true, suppliers };
  } catch {
    return {
      success: false,
      suppliers: [],
      error: "Failed to fetch suppliers",
    };
  }
}

export async function updateSalonProfileAction(rawInput: unknown): Promise<{
  success: boolean;
  profile?: DashboardSalonProfile;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only the shop owner or admin can edit the salon profile",
      };
    }

    const parseResult = updateSalonProfileSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const normalizedGstin = input.gstin?.trim().toUpperCase() || null;
    const derivedStateCode =
      extractGstStateCode(normalizedGstin) ||
      getGstStateInfo(input.stateCode)?.code ||
      null;

    const updatedTenant = await Tenant.findByIdAndUpdate(
      tenantId,
      {
        $set: {
          name: input.name,
          phone: input.phone?.trim()
            ? formatPhoneNumber(input.phone) || input.phone.trim()
            : null,
          address: input.address || null,
          gstin: normalizedGstin,
          stateCode: derivedStateCode,
          profileImageUrl: input.profileImageUrl || null,
        },
      },
      { new: true },
    ).lean();

    if (!updatedTenant) {
      return { success: false, error: "Failed to find tenant to update" };
    }

    let resolvedEmail = input.email || "";
    if (input.email) {
      await User.findOneAndUpdate(
        { tenantId },
        { $set: { ownerEmail: input.email.trim().toLowerCase() } },
      );
    } else {
      const existingOwner = await User.findOne({ tenantId })
        .select("ownerEmail")
        .lean();
      resolvedEmail = existingOwner?.ownerEmail || "";
    }

    revalidatePath("/dashboard");
    revalidatePath("/academy");
    broadcastUpdate(tenantId, "profile_updated");

    return {
      success: true,
      profile: {
        id: updatedTenant._id.toString(),
        tenantCode: updatedTenant.tenantCode || "",
        name: updatedTenant.name,
        slug: updatedTenant.slug,
        email: resolvedEmail,
        phone: updatedTenant.phone || "",
        address: updatedTenant.address || "",
        gstin: updatedTenant.gstin || "",
        stateCode: updatedTenant.stateCode || "",
        profileImageUrl: updatedTenant.profileImageUrl || "",
        profileImagePublicId: updatedTenant.profileImagePublicId || "",
        googleReviewUrl: updatedTenant.googleReviewUrl || "",
        status: updatedTenant.status,
        currency: updatedTenant.settings?.currency || "INR",
        ownerName: input.ownerName || updatedTenant.name || "Owner",
      },
    };
  } catch (error) {
    console.error("Failed to update salon profile:", error);
    return { success: false, error: "Failed to update salon profile" };
  }
}

export async function uploadSalonProfileImageAction(
  formData: FormData,
): Promise<{
  success: boolean;
  profileImageUrl?: string;
  profileImagePublicId?: string;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Forbidden: Only owners can update salon profile image.",
      };
    }

    const file = formData.get("file") as File | null;
    if (!file || !(file instanceof File)) {
      return { success: false, error: "No image file provided" };
    }

    // Validate image format
    if (!file.type.startsWith("image/")) {
      return {
        success: false,
        error: "Please upload an image file (PNG, JPG, or WEBP)",
      };
    }

    // Max 5MB file size limit
    if (file.size > 5 * 1024 * 1024) {
      const fileSizeMB = (file.size / (1024 * 1024)).toFixed(1);
      return {
        success: false,
        error: `Image size is ${fileSizeMB} MB. Please upload a file smaller than 5 MB.`,
      };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenant = await Tenant.findById(tenantId);
    if (!tenant) {
      return { success: false, error: "Tenant record not found" };
    }

    // Convert file to base64 Data URI
    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);
    const base64Uri = `data:${file.type};base64,${buffer.toString("base64")}`;

    // Upload to Cloudinary & auto-delete previous image if present
    const { uploadSalonImage } = await import("@/lib/cloudinary");
    const result = await uploadSalonImage(
      base64Uri,
      tenant.profileImagePublicId,
    );

    // Persist new Cloudinary details to tenant in MongoDB
    tenant.profileImageUrl = result.url;
    tenant.profileImagePublicId = result.publicId;
    await tenant.save();

    revalidatePath("/dashboard");
    revalidatePath("/academy");

    return {
      success: true,
      profileImageUrl: result.url,
      profileImagePublicId: result.publicId,
    };
  } catch (error) {
    console.error("Failed to upload salon image to Cloudinary:", error);
    const message =
      "Failed to upload image";
    return { success: false, error: message };
  }
}

export async function createServiceAction(rawInput: unknown): Promise<{
  success: boolean;
  service?: DashboardService;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only salon owners and platform administrators can manage services and packages",
      };
    }

    const parseResult = createServiceSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const mappedProducts = (input.products || []).map((p) => ({
      productId: new Types.ObjectId(p.productId),
      name: p.name,
      quantity: p.quantity,
      unitCost: p.unitCost ?? 0,
      usageType: p.usageType || "one_time",
    }));

    const newDoc = (await Service.create({
      tenantId: new Types.ObjectId(tenantId),
      name: input.name,
      category: input.category,
      price: input.price,
      description: input.description || undefined,
      products: mappedProducts,
      isActive: true,
    })) as unknown as IService;

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "service_created");

    return {
      success: true,
      service: {
        id: newDoc._id.toString(),
        name: newDoc.name,
        category: newDoc.category,
        price: newDoc.price,
        description: newDoc.description || "",
        isActive: newDoc.isActive,
        products: (newDoc.products || []).map((p) => ({
          productId: p.productId.toString(),
          name: p.name,
          quantity: p.quantity,
          unitCost: p.unitCost,
          usageType: p.usageType || "one_time",
        })),
      },
    };
  } catch (error) {
    console.error("Failed to create service:", error);
    return { success: false, error: "Failed to persist service in database" };
  }
}

export async function updateServiceAction(rawInput: unknown): Promise<{
  success: boolean;
  service?: DashboardService;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only salon owners and platform administrators can manage services and packages",
      };
    }

    const parseResult = updateServiceSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const descriptionToSet =
      input.description !== undefined ? input.description.trim() : undefined;

    const updateDoc: any = {
      $set: {
        name: input.name,
        category: input.category,
        price: input.price,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    };

    if (input.products !== undefined) {
      updateDoc.$set.products = input.products.map((p) => ({
        productId: new Types.ObjectId(p.productId),
        name: p.name,
        quantity: p.quantity,
        unitCost: p.unitCost ?? 0,
        usageType: p.usageType || "one_time",
      }));
    }

    if (descriptionToSet !== undefined) {
      if (descriptionToSet.length > 0) {
        updateDoc.$set.description = descriptionToSet;
      } else {
        updateDoc.$unset = { description: 1 };
      }
    }

    const updated = (await Service.findOneAndUpdate(
      {
        _id: new Types.ObjectId(input.id),
        tenantId: new Types.ObjectId(tenantId),
      },
      updateDoc,
      { new: true },
    ).lean()) as IService | null;

    if (!updated) {
      return {
        success: false,
        error: "Service not found or permission denied",
      };
    }

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "service_updated");

    return {
      success: true,
      service: {
        id: updated._id.toString(),
        name: updated.name,
        category: updated.category,
        price: updated.price,
        description: updated.description || "",
        isActive: updated.isActive,
        products: (updated.products || []).map((p) => ({
          productId: p.productId.toString(),
          name: p.name,
          quantity: p.quantity,
          unitCost: p.unitCost,
          usageType: p.usageType || "one_time",
        })),
      },
    };
  } catch (error) {
    console.error("Failed to update service:", error);
    return { success: false, error: "Failed to update service in database" };
  }
}

export async function toggleServiceStatusAction(serviceId: string): Promise<{
  success: boolean;
  isActive?: boolean;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only salon owners and platform administrators can manage services and packages",
      };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found" };
    }

    const parsedId = objectIdStrSchema.safeParse(serviceId);
    if (!parsedId.success) {
      return { success: false, error: "Invalid service ID" };
    }

    const doc = await Service.findOne({
      _id: new Types.ObjectId(parsedId.data),
      tenantId: new Types.ObjectId(tenantId),
    });
    if (!doc) {
      return { success: false, error: "Service not found" };
    }

    doc.isActive = !doc.isActive;
    await doc.save();

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "service_updated");

    return { success: true, isActive: doc.isActive };
  } catch (error) {
    console.error("Failed to toggle service status:", error);
    return { success: false, error: "Failed to toggle service status" };
  }
}

export async function deleteServiceAction(serviceId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only salon owners and platform administrators can manage services and packages",
      };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found" };
    }

    const parsedId = objectIdStrSchema.safeParse(serviceId);
    if (!parsedId.success) {
      return { success: false, error: "Invalid service ID" };
    }

    const tenantObjId = new Types.ObjectId(tenantId);
    const serviceObjId = new Types.ObjectId(parsedId.data);
    const [hasActiveOrders, linkedPackage] = await Promise.all([
      Order.exists({
        tenantId: tenantObjId,
        isDeleted: { $ne: true },
        "lineItems.itemId": serviceObjId,
        status: { $in: ["created", "advance_paid"] },
      }),
      PackageTemplate.findOne({
        tenantId: tenantObjId,
        "services.serviceId": serviceObjId,
      }).select("name").lean(),
    ]);
    if (hasActiveOrders) {
      return {
        success: false,
        error: "Cannot delete service: Active customer appointments or bookings reference this service.",
      };
    }
    if (linkedPackage) {
      return {
        success: false,
        error: `Cannot delete service: Bundled inside package "${linkedPackage.name}". Remove it from the package first.`,
      };
    }

    const deleted = await Service.findOneAndDelete({
      _id: new Types.ObjectId(parsedId.data),
      tenantId: new Types.ObjectId(tenantId),
    });
    if (!deleted) {
      return {
        success: false,
        error: "Service not found or permission denied",
      };
    }

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "service_deleted");

    return { success: true };
  } catch (error) {
    console.error("Failed to delete service:", error);
    return { success: false, error: "Failed to delete service" };
  }
}

export async function createPackageAction(rawInput: unknown): Promise<{
  success: boolean;
  package?: DashboardPackage;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only salon owners and platform administrators can manage services and packages",
      };
    }

    const parseResult = createPackageSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const services = input.services.map((s) => ({
      serviceId: new Types.ObjectId(s.serviceId),
      name: s.name,
      componentPrice: s.componentPrice,
    }));

    const products = input.products.map((p) => ({
      productId: new Types.ObjectId(p.productId),
      name: p.name,
      quantity: p.quantity,
      componentPrice: p.componentPrice,
    }));

    const newDoc = (await PackageTemplate.create({
      tenantId: new Types.ObjectId(tenantId),
      name: input.name,
      description: input.description || undefined,
      pricingType: input.pricingType,
      packagePrice: input.packagePrice,
      services,
      products,
      isActive: true,
    })) as unknown as IPackageTemplate;

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "package_created");

    return {
      success: true,
      package: {
        id: newDoc._id.toString(),
        name: newDoc.name,
        description: newDoc.description || "",
        pricingType: newDoc.pricingType,
        packagePrice: newDoc.packagePrice,
        services: input.services,
        products: input.products,
        isActive: newDoc.isActive,
      },
    };
  } catch (error) {
    console.error("Failed to create package:", error);
    return { success: false, error: "Failed to persist package in database" };
  }
}

export async function updatePackageAction(rawInput: unknown): Promise<{
  success: boolean;
  package?: DashboardPackage;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only salon owners and platform administrators can manage services and packages",
      };
    }

    const parseResult = updatePackageSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const services = input.services.map((s) => ({
      serviceId: new Types.ObjectId(s.serviceId),
      name: s.name,
      componentPrice: s.componentPrice,
    }));

    const products = input.products.map((p) => ({
      productId: new Types.ObjectId(p.productId),
      name: p.name,
      quantity: p.quantity,
      componentPrice: p.componentPrice,
    }));

    const descriptionToSet =
      input.description !== undefined ? input.description.trim() : undefined;

    const updateDoc: any = {
      $set: {
        name: input.name,
        pricingType: input.pricingType,
        packagePrice: input.packagePrice,
        services,
        products,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    };

    if (descriptionToSet !== undefined) {
      if (descriptionToSet.length > 0) {
        updateDoc.$set.description = descriptionToSet;
      } else {
        updateDoc.$unset = { description: 1 };
      }
    }

    const updated = (await PackageTemplate.findOneAndUpdate(
      {
        _id: new Types.ObjectId(input.id),
        tenantId: new Types.ObjectId(tenantId),
      },
      updateDoc,
      { new: true },
    ).lean()) as IPackageTemplate | null;

    if (!updated) {
      return {
        success: false,
        error: "Package not found or permission denied",
      };
    }

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "package_updated");

    return {
      success: true,
      package: {
        id: updated._id.toString(),
        name: updated.name,
        description: updated.description || "",
        pricingType: updated.pricingType,
        packagePrice: updated.packagePrice,
        services: input.services,
        products: input.products,
        isActive: updated.isActive,
      },
    };
  } catch (error) {
    console.error("Failed to update package:", error);
    return { success: false, error: "Failed to update package in database" };
  }
}

export async function togglePackageStatusAction(packageId: string): Promise<{
  success: boolean;
  isActive?: boolean;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only salon owners and platform administrators can manage services and packages",
      };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found" };
    }

    const parsedId = objectIdStrSchema.safeParse(packageId);
    if (!parsedId.success) {
      return { success: false, error: "Invalid package ID" };
    }

    const doc = await PackageTemplate.findOne({
      _id: new Types.ObjectId(parsedId.data),
      tenantId: new Types.ObjectId(tenantId),
    });
    if (!doc) {
      return { success: false, error: "Package not found" };
    }

    doc.isActive = !doc.isActive;
    await doc.save();

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "package_updated");

    return { success: true, isActive: doc.isActive };
  } catch (error) {
    console.error("Failed to toggle package status:", error);
    return { success: false, error: "Failed to toggle package status" };
  }
}

export async function deletePackageAction(packageId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    if (userRole !== "owner" && userRole !== "admin") {
      return {
        success: false,
        error: "Only salon owners and platform administrators can manage services and packages",
      };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found" };
    }

    const parsedId = objectIdStrSchema.safeParse(packageId);
    if (!parsedId.success) {
      return { success: false, error: "Invalid package ID" };
    }

    const hasActiveOrders = await Order.exists({
      tenantId: new Types.ObjectId(tenantId),
      isDeleted: { $ne: true },
      "lineItems.itemId": new Types.ObjectId(parsedId.data),
      status: { $in: ["created", "advance_paid"] },
    });
    if (hasActiveOrders) {
      return {
        success: false,
        error: "Cannot delete package: Active customer appointments or bookings reference this package.",
      };
    }

    const deleted = await PackageTemplate.findOneAndDelete({
      _id: new Types.ObjectId(parsedId.data),
      tenantId: new Types.ObjectId(tenantId),
    });
    if (!deleted) {
      return {
        success: false,
        error: "Package not found or permission denied",
      };
    }

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "package_deleted");

    return { success: true };
  } catch (error) {
    console.error("Failed to delete package:", error);
    return { success: false, error: "Failed to delete package" };
  }
}

function extractStaffNamesFromLineItems(lineItems: any[]): string[] {
  const rawNames: string[] = [];
  const pushName = (val?: string | null) => {
    if (!val || typeof val !== "string") return;
    for (const part of val.split(",")) {
      const cleaned = part.trim();
      if (cleaned && cleaned.length <= 60) {
        rawNames.push(cleaned);
      }
    }
  };

  for (const li of lineItems) {
    if (!li) continue;
    pushName(li.staffName);
    if (Array.isArray(li.packageDetails?.components)) {
      for (const comp of li.packageDetails.components) {
        pushName(comp?.staffName);
      }
    }
    if (Array.isArray(li.selectedUnits)) {
      for (const unit of li.selectedUnits) {
        pushName(unit?.staffName);
      }
    }
  }
  return rawNames;
}

async function saveTenantStaffNames(
  tenantId: Types.ObjectId | string,
  candidateNames: string[],
): Promise<void> {
  if (!candidateNames || candidateNames.length === 0) return;
  try {
    const tenantDoc = await Tenant.findById(tenantId)
      .select("staffNames")
      .lean();
    const existing = Array.isArray(tenantDoc?.staffNames)
      ? tenantDoc.staffNames
      : [];
    const seenLower = new Set(
      existing.map((n) => n.trim().toLowerCase()).filter(Boolean),
    );

    const toAdd: string[] = [];
    for (const raw of candidateNames) {
      const cleaned = raw.trim();
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (!seenLower.has(lower)) {
        seenLower.add(lower);
        toAdd.push(cleaned);
      }
    }

    if (toAdd.length > 0) {
      await Tenant.updateOne(
        { _id: tenantId },
        { $addToSet: { staffNames: { $each: toAdd } } },
      );
    }
  } catch (err) {
    console.warn("Failed to persist tenant staff names:", err);
  }
}

export async function getLiveProductsAction(): Promise<{
  success: boolean;
  products?: DashboardProduct[];
  staffNames?: string[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession(session);
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session, roleSession);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const [rawProducts, rawOpenUnits, tenantDoc] = await Promise.all([
      Product.find({ tenantId, isActive: true }).sort({ name: 1 }).lean(),
      ProductUnit.find({ tenantId, status: "open" }).sort({ unitNumber: 1 }).lean(),
      Tenant.findById(tenantId).select("staffNames").lean(),
    ]);

    const openUnitsByProduct = new Map<string, any[]>();
    for (const u of rawOpenUnits) {
      const pid = u.productId.toString();
      if (!openUnitsByProduct.has(pid)) openUnitsByProduct.set(pid, []);
      openUnitsByProduct.get(pid)!.push({
        id: u._id.toString(),
        unitNumber: u.unitNumber,
        openedAt: u.openedAt ? new Date(u.openedAt).toISOString() : new Date().toISOString(),
        purchaseCost: u.purchaseCost || 0,
        customerCount: u.customerCount || 0,
      });
    }

    const products: DashboardProduct[] = rawProducts
      .map((p) => {
        const pid = p._id.toString();
        const units = openUnitsByProduct.get(pid) || [];
        const stock = typeof p.stock === "number" ? p.stock : (p.sellStock || 0);
        const inUse = typeof p.inUseUnitsCount === "number" ? p.inUseUnitsCount : units.length;

        return {
          id: pid,
          name: p.name,
          category: p.category,
          stock,
          inUse,
          openUnits: units,
          sell: stock,
          use: inUse,
          defectiveStock: p.defectiveStock || 0,
          price: p.expectedSellPrice,
          purchaseCost: p.purchaseCost,
          lowStockThreshold: p.lowStockThreshold,
          description: p.description,
          barcode: p.barcode,
          isActive: p.isActive,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

    const staffNames = Array.isArray(tenantDoc?.staffNames)
      ? tenantDoc.staffNames
          .map((n) => (typeof n === "string" ? n.trim() : ""))
          .filter(Boolean)
          .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
      : [];

    return { success: true, products, staffNames };
  } catch (error) {
    console.error("Failed to fetch live products:", error);
    return { success: false, error: "Failed to fetch live products" };
  }
}

export async function getCustomerOrdersAction(input: {
  phone: string;
  name?: string;
  customerId?: string;
}): Promise<{
  success: boolean;
  orders?: DashboardOrder[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession(session);
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session, roleSession);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);
    // ponytail: Extracts last 10 digits for Indian mobile numbers with flexible delimiter matching. Upgrade path: Pass tenant country code if expanding internationally.
    const rawDigits = (input.phone || "").replace(/\D/g, "").slice(-10);
    const flexiblePhoneRegex = rawDigits
      ? rawDigits.split("").join("[\\s\\-\\(\\)]*")
      : "";

    const orConditions: any[] = [];
    if (input.customerId && Types.ObjectId.isValid(input.customerId)) {
      orConditions.push({ customerId: new Types.ObjectId(input.customerId) });
    }
    if (flexiblePhoneRegex) {
      orConditions.push({
        "customerSnapshot.phone": { $regex: flexiblePhoneRegex },
      });
    }
    if (input.phone && input.phone.trim()) {
      orConditions.push({ "customerSnapshot.phone": input.phone.trim() });
    }
    // Only fallback to name matching if neither customerId nor valid phone was provided
    if (
      orConditions.length === 0 &&
      input.name &&
      input.name.trim() &&
      input.name.trim().toLowerCase() !== "walk-in customer" &&
      input.name.trim().toLowerCase() !== "walk-in guest"
    ) {
      orConditions.push({
        "customerSnapshot.name": {
          $regex: `^${input.name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          $options: "i",
        },
      });
    }

    if (orConditions.length === 0) {
      return { success: true, orders: [] };
    }

    const query: any = {
      tenantId: tenantObjectId,
      $or: orConditions,
    };

    const rawOrders = await Order.find(query).sort({ createdAt: -1 }).lean();

    const mappedOrders: DashboardOrder[] = rawOrders.map((o: any) => {
      const effectiveOrderDate = o.orderDate || o.createdAt;
      const isToday =
        checkIsToday(effectiveOrderDate) ||
        Boolean(o.refundDetails?.refundedAt && checkIsToday(o.refundDetails.refundedAt)) ||
        Boolean(o.payments?.some((p: any) => p.recordedAt && checkIsToday(p.recordedAt)));
      const isLast24Hours =
        checkIsLast24Hours(o.createdAt) ||
        Boolean(o.refundDetails?.refundedAt && checkIsLast24Hours(o.refundDetails.refundedAt)) ||
        Boolean(o.payments?.some((p: any) => p.recordedAt && checkIsLast24Hours(p.recordedAt)));

      const latestPaymentDate =
        o.payments && Array.isArray(o.payments) && o.payments.length > 0
          ? o.payments[o.payments.length - 1]?.recordedAt
          : null;
      const refundedDate = o.refundDetails?.refundedAt || null;
      const candidateTimestamps = [
        o.createdAt ? new Date(o.createdAt).getTime() : 0,
        o.completedAt ? new Date(o.completedAt).getTime() : 0,
        latestPaymentDate ? new Date(latestPaymentDate).getTime() : 0,
        refundedDate ? new Date(refundedDate).getTime() : 0,
      ].filter(Boolean);

      const latestActivityDate =
        candidateTimestamps.length > 0
          ? new Date(Math.max(...candidateTimestamps))
          : o.createdAt
            ? new Date(o.createdAt)
            : new Date();

      const createdTime = o.createdAt ? new Date(o.createdAt).getTime() : 0;
      const latestTime = latestActivityDate.getTime();
      const hasMultiplePayments = o.payments && o.payments.length > 1;
      const isMeaningfullyUpdated =
        (createdTime > 0 && latestTime - createdTime > 5000) ||
        hasMultiplePayments ||
        Boolean(o.refundDetails?.refundedAt) ||
        (o.lineItems &&
          o.lineItems.some(
            (li: any) => li.returnedQuantity && li.returnedQuantity > 0,
          ));

      const lastUpdatedTime = isMeaningfullyUpdated
        ? formatOrderTime(new Date(latestTime))
        : undefined;

      return {
        id: o.orderNumber,
        customer: o.customerSnapshot?.name || "Customer",
        customerPhone: o.customerSnapshot?.phone || undefined,
        type: mapOrderType(o.orderType),
        itemsSummary:
          o.lineItems && Array.isArray(o.lineItems)
            ? o.lineItems
              .map((li: any) => li.name)
              .filter(Boolean)
              .join(", ")
            : undefined,
        amount:
          typeof o.totalAmount === "number" && !isNaN(o.totalAmount)
            ? o.totalAmount
            : 0,
        paid:
          typeof o.amountPaid === "number" && !isNaN(o.amountPaid)
            ? o.amountPaid
            : 0,
        todayPaid: computeOrderTodayPaid(o),
        status: o.status,
        time: formatOrderTime(effectiveOrderDate),
        lastUpdatedTime,
        isToday,
        isLast24Hours,
        createdAt: o.createdAt
          ? new Date(o.createdAt).toISOString()
          : undefined,
        orderDate: effectiveOrderDate
          ? new Date(effectiveOrderDate).toISOString()
          : undefined,
        completedAt: o.completedAt
          ? new Date(o.completedAt).toISOString()
          : undefined,
        refundedAt: o.refundDetails?.refundedAt
          ? new Date(o.refundDetails.refundedAt).toISOString()
          : undefined,
        latestActivityAt: latestActivityDate
          ? new Date(latestActivityDate).toISOString()
          : undefined,
        scheduledFor: o.scheduledFor
          ? new Date(o.scheduledFor).toISOString()
          : undefined,
        scheduledTime: o.scheduledTime || undefined,
        refundAmount: o.refundDetails?.refundAmount,
        refundReason: o.refundDetails?.refundReason,
        refundMode: o.refundDetails?.refundMode,
        paymentMode:
          o.paymentMode ||
          o.payments?.[o.payments.length - 1]?.mode ||
          o.payments?.[0]?.mode,
        advanceAmount: o.status === "advance_paid" ? o.amountPaid : undefined,
        subtotal: o.subtotal,
        discountType: o.discountType,
        discountValue: o.discountValue,
        discountAmount: o.discountAmount,
        notes: o.notes || undefined,
        lineItems: resolveOrderLineItems(o.lineItems, o.returns),
        payments: o.payments?.map((p: any) => ({
          amount: p.amount,
          mode: p.mode,
          recordedAt: p.recordedAt
            ? new Date(p.recordedAt).toISOString()
            : new Date().toISOString(),
          recordedBy: p.recordedBy,
          type: p.type,
          notes: p.notes,
        })),
        returns: (o.returns || []).map((ret: any) => ({
          returnNumber: ret.returnNumber,
          lineItemId: ret.lineItemId ? ret.lineItemId.toString() : undefined,
          lineItemIndex: ret.lineItemIndex,
          productId: ret.productId ? ret.productId.toString() : undefined,
          productName: ret.productName,
          quantity: ret.quantity,
          unitPrice: ret.unitPrice,
          refundAmount: ret.refundAmount,
          dueDeduction: ret.dueDeduction,
          cashRefund: ret.cashRefund,
          returnCondition: ret.returnCondition,
          customerResolution: ret.customerResolution,
          refundMode: ret.refundMode,
          supplierClaim: ret.supplierClaim,
          customerReplacementId: ret.customerReplacementId ? ret.customerReplacementId.toString() : undefined,
          expectedPickupDate: ret.expectedPickupDate ? new Date(ret.expectedPickupDate).toISOString() : undefined,
          restockLocation: ret.restockLocation,
          notes: ret.notes,
          recordedBy: ret.recordedBy,
          returnedAt: ret.returnedAt ? new Date(ret.returnedAt).toISOString() : undefined,
        })),
      };
    });

    return { success: true, orders: mappedOrders };
  } catch (error) {
    console.error("Failed to fetch customer orders:", error);
    return { success: false, error: "Failed to fetch customer orders" };
  }
}

export async function createSupplierAction(rawInput: unknown): Promise<{
  success: boolean;
  supplier?: DashboardSupplier;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = createSupplierSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);
    const normalizedPhone = formatPhoneNumber(input.phone);
    const rawDigits = normalizedPhone.replace(/\D/g, "").slice(-10);

    let existingSupplier = null;
    if (normalizedPhone) {
      existingSupplier = await Supplier.findOne({
        tenantId: tenantObjectId,
        $or: [
          { phone: normalizedPhone },
          ...(rawDigits.length === 10
            ? [
              { phone: rawDigits },
              { phone: `+91${rawDigits}` },
              { phone: `0${rawDigits}` },
            ]
            : []),
        ],
      });
    }

    if (existingSupplier) {
      const oldName = existingSupplier.name;
      const newName = input.name.trim();
      existingSupplier.name = newName;
      existingSupplier.phone = normalizedPhone;
      if (input.companyName !== undefined)
        existingSupplier.companyName = input.companyName?.trim() || undefined;
      if (input.email !== undefined)
        existingSupplier.email = input.email?.trim() || undefined;
      if (input.address !== undefined)
        existingSupplier.address = input.address?.trim() || undefined;
      if (input.gstin !== undefined)
        existingSupplier.gstin = input.gstin?.trim() || undefined;
      if (input.notes !== undefined)
        existingSupplier.notes = input.notes?.trim() || undefined;
      await existingSupplier.save();

      if (newName !== oldName) {
        await PurchaseOrder.updateMany(
          {
            tenantId: tenantObjectId,
            $or: [
              { supplierId: existingSupplier._id },
              { "supplierSnapshot.phone": normalizedPhone },
              ...(rawDigits.length === 10
                ? [
                  { "supplierSnapshot.phone": rawDigits },
                  { "supplierSnapshot.phone": `+91${rawDigits}` },
                  {
                    "supplierSnapshot.phone": `+91 ${rawDigits.slice(0, 5)} ${rawDigits.slice(5)}`,
                  },
                  { "supplierSnapshot.phone": `0${rawDigits}` },
                ]
                : []),
            ],
          },
          {
            $set: {
              "supplierSnapshot.name": newName,
              "supplierSnapshot.phone": normalizedPhone,
              ...(existingSupplier.companyName
                ? {
                  "supplierSnapshot.companyName":
                    existingSupplier.companyName,
                }
                : {}),
            },
          },
        );
      }

      revalidatePath("/dashboard");
      broadcastUpdate(tenantId, "supplier_updated");

      return {
        success: true,
        supplier: {
          id: existingSupplier._id.toString(),
          name: existingSupplier.name,
          companyName: existingSupplier.companyName,
          phone: existingSupplier.phone,
          email: existingSupplier.email,
          address: existingSupplier.address,
          gstin: existingSupplier.gstin,
          notes: existingSupplier.notes,
          totalPurchases: existingSupplier.totalPurchases || 0,
          totalPaid: existingSupplier.totalPaid || 0,
          totalPending: existingSupplier.totalPending || 0,
          totalCredit: (existingSupplier as any).totalCredit || 0,
          isActive: existingSupplier.isActive !== false,
        },
      };
    }

    const newDoc = await Supplier.create({
      tenantId: tenantObjectId,
      name: input.name.trim(),
      companyName: input.companyName?.trim() || undefined,
      phone: normalizedPhone,
      email: input.email?.trim() || undefined,
      address: input.address?.trim() || undefined,
      gstin: input.gstin?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      totalPurchases: 0,
      totalPaid: 0,
      totalPending: 0,
      totalCredit: 0,
      isActive: true,
    });

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "supplier_created");

    return {
      success: true,
      supplier: {
        id: newDoc._id.toString(),
        name: newDoc.name,
        companyName: newDoc.companyName,
        phone: newDoc.phone,
        email: newDoc.email,
        address: newDoc.address,
        gstin: newDoc.gstin,
        notes: newDoc.notes,
        totalPurchases: newDoc.totalPurchases || 0,
        totalPaid: newDoc.totalPaid || 0,
        totalPending: newDoc.totalPending || 0,
        totalCredit: (newDoc as any).totalCredit || 0,
        isActive: newDoc.isActive !== false,
      },
    };
  } catch (error) {
    console.error("Failed to create supplier:", error);
    return { success: false, error: "Failed to persist supplier to database" };
  }
}

export async function updateSupplierAction(rawInput: unknown): Promise<{
  success: boolean;
  supplier?: DashboardSupplier;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = updateSupplierSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);
    const supplier = await withTransaction(async (dbSession) => {
      const supDoc = await Supplier.findOne({
        _id: new Types.ObjectId(input.id),
        tenantId: tenantObjectId,
      }).session(dbSession);

      if (!supDoc) {
        throw new Error("Supplier not found");
      }

      const oldName = supDoc.name;
      const oldPhone = supDoc.phone;
      const oldCompany = supDoc.companyName;

      supDoc.name = input.name.trim();
      supDoc.companyName = input.companyName?.trim() || undefined;
      if (input.phone) {
        supDoc.phone = formatPhoneNumber(input.phone);
      }
      supDoc.email = input.email?.trim() || undefined;
      supDoc.address = input.address?.trim() || undefined;
      supDoc.gstin = input.gstin?.trim() || undefined;
      supDoc.notes = input.notes?.trim() || undefined;
      if (input.isActive !== undefined) {
        supDoc.isActive = input.isActive;
      }

      await supDoc.save({ session: dbSession });

      // Sync supplierSnapshot atomically in all purchase orders linked to this supplier
      if (
        supDoc.phone !== oldPhone ||
        supDoc.name !== oldName ||
        supDoc.companyName !== oldCompany
      ) {
        await PurchaseOrder.updateMany(
          {
            tenantId: tenantObjectId,
            $or: [
              { supplierId: supDoc._id },
              ...(oldPhone ? [{ "supplierSnapshot.phone": oldPhone }] : []),
              { "supplierSnapshot.name": oldName },
            ],
          },
          {
            $set: {
              "supplierSnapshot.name": supDoc.name,
              "supplierSnapshot.phone": supDoc.phone,
              "supplierSnapshot.companyName": supDoc.companyName,
            },
          },
          { session: dbSession },
        );
      }

      return supDoc;
    });

    broadcastUpdate(tenantId, "supplier_updated");

    return {
      success: true,
      supplier: {
        id: supplier._id.toString(),
        name: supplier.name,
        companyName: supplier.companyName,
        phone: supplier.phone,
        email: supplier.email,
        address: supplier.address,
        gstin: supplier.gstin,
        notes: supplier.notes,
        totalPurchases: supplier.totalPurchases || 0,
        totalPaid: supplier.totalPaid || 0,
        totalPending: supplier.totalPending || 0,
        totalCredit: (supplier as any).totalCredit || 0,
        isActive: supplier.isActive !== false,
      },
    };
  } catch (error) {
    console.error("Failed to update supplier:", error);
    return { success: false, error: "Failed to update supplier in database" };
  }
}

function mapCustomerToDashboard(customer: any): DashboardCustomer {
  return {
    id: customer._id.toString(),
    phone: customer.phone,
    name: customer.name,
    email: customer.email || undefined,
    gender: customer.gender || undefined,
    address: customer.address || undefined,
    notes: customer.notes || undefined,
    visits: customer.stats?.totalVisits ?? 0,
    lastVisit: customer.stats?.lastVisitAt
      ? new Date(customer.stats.lastVisitAt).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
        })
      : "Never",
    lastVisitRaw: customer.stats?.lastVisitAt
      ? new Date(customer.stats.lastVisitAt).toISOString()
      : customer.updatedAt
        ? new Date(customer.updatedAt).toISOString()
        : undefined,
    totalSpent:
      typeof customer.stats?.totalSpend === "number"
        ? customer.stats.totalSpend
        : 0,
    outstandingDue:
      typeof customer.stats?.outstandingBalance === "number"
        ? customer.stats.outstandingBalance
        : 0,
    isFavorite: Boolean(customer.isFavorite),
    createdAt: customer.createdAt
      ? new Date(customer.createdAt).toISOString()
      : undefined,
  };
}

export async function createCustomerAction(rawInput: unknown): Promise<{
  success: boolean;
  customer?: DashboardCustomer;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = createCustomerSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    const normalizedPhone = formatPhoneNumber(input.phone);
    const rawDigits = normalizedPhone.replace(/\D/g, "").slice(-10);
    if (rawDigits.length < 10) {
      return {
        success: false,
        error: "Please enter a valid 10-digit mobile number.",
      };
    }

    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);
    const existingCustomer = await Customer.findOne({
      tenantId: tenantObjectId,
      $or: [
        { phone: normalizedPhone },
        { phone: rawDigits },
        { phone: `+91${rawDigits}` },
        { phone: `0${rawDigits}` },
      ],
    });

    if (existingCustomer) {
      return {
        success: false,
        error: `A customer with phone ${normalizedPhone} (${existingCustomer.name}) already exists.`,
      };
    }

    const customer = await Customer.create({
      tenantId: tenantObjectId,
      name: formatCustomerName(input.name),
      phone: normalizedPhone,
      email: input.email?.trim() || undefined,
      gender: input.gender || undefined,
      address: input.address?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      isFavorite: Boolean(input.isFavorite),
      isActive: true,
      stats: {
        totalVisits: 0,
        totalSpend: 0,
        outstandingBalance: 0,
      },
    });

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "customer_updated");

    return {
      success: true,
      customer: mapCustomerToDashboard(customer),
    };
  } catch (error: any) {
    if (error?.code === 11000) {
      return {
        success: false,
        error: "A customer with this phone number already exists.",
      };
    }
    console.error("Failed to create customer:", error);
    return { success: false, error: "Failed to create customer" };
  }
}

export async function updateCustomerAction(rawInput: unknown): Promise<{
  success: boolean;
  customer?: DashboardCustomer;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }

    const parseResult = updateCustomerSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return { success: false, error: parseResult.error.issues[0].message };
    }

    const input = parseResult.data;
    await connectToDatabase();

    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const tenantObjectId = new Types.ObjectId(tenantId);

    // Locate existing customer by ID or phone
    const normalizedNewPhone = formatPhoneNumber(input.phone);
    let customer = null;
    if (input.id && Types.ObjectId.isValid(input.id)) {
      customer = await Customer.findOne({
        _id: new Types.ObjectId(input.id),
        tenantId: tenantObjectId,
      });
    }
    if (!customer && input.originalPhone) {
      const origPhone = formatPhoneNumber(input.originalPhone);
      customer = await Customer.findOne({
        phone: origPhone,
        tenantId: tenantObjectId,
      });
    }
    if (!customer) {
      customer = await Customer.findOne({
        phone: normalizedNewPhone,
        tenantId: tenantObjectId,
      });
    }

    if (!customer) {
      return { success: false, error: "Customer profile not found" };
    }

    const oldPhone = customer.phone;
    const oldName = customer.name;

    // If phone number is changing, verify no other customer has this phone
    if (normalizedNewPhone !== customer.phone) {
      const existingWithPhone = await Customer.findOne({
        tenantId: tenantObjectId,
        phone: normalizedNewPhone,
        _id: { $ne: customer._id },
      });
      if (existingWithPhone) {
        return {
          success: false,
          error: `Another customer with phone ${normalizedNewPhone} already exists.`,
        };
      }
      customer.phone = normalizedNewPhone;
    }

    customer.name = formatCustomerName(input.name);
    customer.email = input.email?.trim() || undefined;
    customer.gender = input.gender || undefined;
    customer.address = input.address?.trim() || undefined;
    customer.notes = input.notes?.trim() || undefined;
    if (typeof input.isFavorite === "boolean") {
      customer.isFavorite = input.isFavorite;
    }

    await customer.save();

    // Sync order snapshots if name or phone changed
    if (customer.name !== oldName || customer.phone !== oldPhone) {
      await Order.updateMany(
        {
          tenantId: tenantObjectId,
          $or: [
            { customerId: customer._id },
            { "customerSnapshot.phone": oldPhone },
          ],
        },
        {
          $set: {
            "customerSnapshot.name": customer.name,
            "customerSnapshot.phone": customer.phone,
          },
        },
        { timestamps: false },
      );
    }

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "customer_updated");

    return {
      success: true,
      customer: mapCustomerToDashboard(customer),
    };
  } catch (error) {
    console.error("Failed to update customer:", error);
    return { success: false, error: "Failed to update customer" };
  }
}

export async function toggleCustomerFavoriteAction(rawInput: unknown): Promise<{
  success: boolean;
  customer?: DashboardCustomer;
  error?: string;
}> {
  try {
    const roleCheck = await requireRoleSession();
    if (!roleCheck.ok) {
      return { success: false, error: roleCheck.error };
    }

    const parseResult = toggleCustomerFavoriteSchema.safeParse(rawInput);
    if (!parseResult.success) {
      return {
        success: false,
        error: parseResult.error.issues[0]?.message || "Invalid favourite request",
      };
    }

    const input = parseResult.data;
    await connectToDatabase();

    let filter: Record<string, unknown> | null = null;
    if (input.id && Types.ObjectId.isValid(input.id)) {
      filter = {
        _id: new Types.ObjectId(input.id),
        tenantId: roleCheck.tenantObjectId,
        isActive: true,
      };
    } else if (input.phone) {
      const normalizedPhone = formatPhoneNumber(input.phone);
      filter = {
        phone: normalizedPhone || input.phone,
        tenantId: roleCheck.tenantObjectId,
        isActive: true,
      };
    }

    if (!filter) {
      return { success: false, error: "Customer identifier is required" };
    }

    const updatedCustomer = await Customer.findOneAndUpdate(
      filter,
      { $set: { isFavorite: input.isFavorite } },
      { returnDocument: "after" },
    );

    if (!updatedCustomer) {
      return { success: false, error: "Customer profile not found" };
    }

    revalidatePath("/dashboard");
    broadcastUpdate(roleCheck.tenantId, "customer_updated");

    return {
      success: true,
      customer: mapCustomerToDashboard(updatedCustomer),
    };
  } catch (error) {
    console.error("Failed to toggle customer favourite:", error);
    return { success: false, error: "Failed to update favourite status" };
  }
}

export async function getPurchaseOrderByIdAction(idOrNumber: string): Promise<{
  success: boolean;
  purchaseOrder?: DashboardPurchaseOrder;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user)
      return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    await connectToDatabase();
    const cleanQuery = idOrNumber.trim();
    let po: any = null;

    if (Types.ObjectId.isValid(cleanQuery)) {
      po = await PurchaseOrder.findOne({ _id: cleanQuery, tenantId }).lean();
    }
    if (!po) {
      po = await PurchaseOrder.findOne({
        purchaseOrderNumber: cleanQuery,
        tenantId,
      }).lean();
    }
    if (!po) {
      const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      po = await PurchaseOrder.findOne({
        tenantId,
        purchaseOrderNumber: new RegExp(escaped, "i"),
      }).lean();
    }
    if (!po) return { success: false, error: "Purchase order not found" };

    return {
      success: true,
      purchaseOrder: {
        id: po._id.toString(),
        purchaseOrderNumber: po.purchaseOrderNumber,
        supplierId: po.supplierId?.toString() || "",
        supplierName: po.supplierSnapshot?.name || "Supplier",
        supplierPhone: po.supplierSnapshot?.phone || undefined,
        supplierCompany: po.supplierSnapshot?.companyName,
        supplierGstin: po.supplierSnapshot?.gstin || undefined,
        itemsCount: po.items?.length || 0,
        items: resolvePurchaseOrderItems(po.items, po.returns),
        gstBreakdown: resolvePurchaseOrderGstBreakdown(po.gstBreakdown),
        payments: (po.payments || []).map((p: any) => ({
          amount: p.amount,
          paymentMode: p.paymentMode,
          notes: p.notes,
          recordedBy: p.recordedBy,
          type: p.type || "settlement",
          recordedAt: p.recordedAt
            ? new Date(p.recordedAt).toISOString()
            : undefined,
        })),
        returns: (po.returns || []).map((r: any) => ({
          returnNumber: r.returnNumber,
          productId: r.productId?.toString(),
          productName: r.productName,
          quantity: r.quantity,
          stockType: r.stockType,
          unitCost: r.unitCost,
          totalRefundAmount: r.totalRefundAmount,
          refundMode: r.refundMode,
          amountDeductedFromDue: r.amountDeductedFromDue,
          notes: r.notes,
          recordedBy: r.recordedBy,
          returnedAt: r.returnedAt
            ? new Date(r.returnedAt).toISOString()
            : undefined,
        })),
        totalAmount: po.totalAmount,
        amountPaid: po.amountPaid,
        amountPending: po.amountPending,
        paymentMode: po.paymentMode,
        paymentStatus: po.paymentStatus,
        settlementMode: po.settlementMode,
        stockAllocated:
          po.stockAllocated ??
          (po.settlementMode === "completed" ||
            po.settlementMode === "pending"),
        dueDate: po.dueDate ? new Date(po.dueDate).toISOString() : undefined,
        expectedDeliveryDate: po.expectedDeliveryDate
          ? new Date(po.expectedDeliveryDate).toISOString()
          : undefined,
        deliveryTime: po.deliveryTime,
        invoiceDate: po.invoiceDate
          ? new Date(po.invoiceDate).toISOString()
          : new Date().toISOString(),
        dealerInvoiceNumber: po.dealerInvoiceNumber,
        notes: po.notes,
        recordedBy: po.recordedBy || undefined,
        createdAt: po.createdAt
          ? new Date(po.createdAt).toISOString()
          : new Date().toISOString(),
        updatedAt: po.updatedAt
          ? new Date(po.updatedAt).toISOString()
          : undefined,
        lastUpdatedTime: getBillLastUpdatedTime(po),
      },
    };
  } catch (err) {
    console.error("Failed to fetch purchase order:", err);
    return { success: false, error: "Failed to fetch purchase order" };
  }
}

export async function getOrderByIdAction(idOrNumber: string): Promise<{
  success: boolean;
  order?: DashboardOrder;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user)
      return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    await connectToDatabase();
    const cleanQuery = idOrNumber.trim();
    let order: any = null;

    if (Types.ObjectId.isValid(cleanQuery)) {
      order = await Order.findOne({ _id: cleanQuery, tenantId }).lean();
    }
    if (!order) {
      order = await Order.findOne({
        orderNumber: cleanQuery.replace(/^#/, ""),
        tenantId,
      }).lean();
    }
    if (!order) {
      const escaped = cleanQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      order = await Order.findOne({
        tenantId,
        orderNumber: new RegExp(escaped, "i"),
      }).lean();
    }
    if (!order) return { success: false, error: "Order not found" };

    return {
      success: true,
      order: {
        id: String(order.orderNumber),
        customer: order.customerSnapshot?.name || "Walk-in Guest",
        type: mapOrderType(order.orderType),
        amount: order.totalAmount,
        paid: order.amountPaid,
        status: order.status,
        time: formatOrderTime(order.orderDate || order.createdAt),
        orderDate: (order.orderDate || order.createdAt)
          ? new Date(order.orderDate || order.createdAt).toISOString()
          : undefined,
        itemsSummary: (order.lineItems || [])
          .map((li: any) => li.name)
          .join(", "),
        lineItems: resolveOrderLineItems(order.lineItems, order.returns),
        payments: (order.payments || []).map((p: any) => ({
          amount: p.amount,
          mode: p.mode || p.paymentMode || "cash",
          recordedAt: p.recordedAt
            ? new Date(p.recordedAt).toISOString()
            : new Date().toISOString(),
          recordedBy: p.recordedBy,
          type: p.type || undefined,
        })),
        refundAmount: order.refundDetails?.refundAmount,
        refundMode: order.refundDetails?.refundMode,
        refundReason: order.refundDetails?.refundReason,
        refundedAt: order.refundDetails?.refundedAt
          ? new Date(order.refundDetails.refundedAt).toISOString()
          : undefined,
        scheduledFor: order.scheduledFor
          ? new Date(order.scheduledFor).toISOString()
          : undefined,
        scheduledTime:
          order.scheduledTime || order.appointmentTime || undefined,
        notes: order.notes,
        customerPhone: order.customerSnapshot?.phone || undefined,
        createdAt: order.createdAt
          ? new Date(order.createdAt).toISOString()
          : undefined,
        returns: (order.returns || []).map((ret: any) => ({
          returnNumber: ret.returnNumber,
          lineItemId: ret.lineItemId ? ret.lineItemId.toString() : undefined,
          lineItemIndex: ret.lineItemIndex,
          productId: ret.productId ? ret.productId.toString() : undefined,
          productName: ret.productName,
          quantity: ret.quantity,
          unitPrice: ret.unitPrice,
          refundAmount: ret.refundAmount,
          dueDeduction: ret.dueDeduction,
          cashRefund: ret.cashRefund,
          returnCondition: ret.returnCondition,
          customerResolution: ret.customerResolution,
          refundMode: ret.refundMode,
          supplierClaim: ret.supplierClaim,
          customerReplacementId: ret.customerReplacementId ? ret.customerReplacementId.toString() : undefined,
          expectedPickupDate: ret.expectedPickupDate ? new Date(ret.expectedPickupDate).toISOString() : undefined,
          restockLocation: ret.restockLocation,
          notes: ret.notes,
          recordedBy: ret.recordedBy,
          returnedAt: ret.returnedAt ? new Date(ret.returnedAt).toISOString() : undefined,
        })),
      },
    };
  } catch (err) {
    console.error("Failed to fetch order:", err);
    return { success: false, error: "Failed to fetch order" };
  }
}

async function processSupplierReturn(
  tenantId: string | Types.ObjectId,
  poId: string,
  productId: string,
  quantityToReturn: number,
  refundMode: "reduce_due" | "replacement_pending" | "return" | "replacement",
  notes: string | undefined,
  userRole: string,
  dbSession: ClientSession,
  productName?: string,
  stockType: "sell" | "use" | "defective" | "mixed" = "sell",
  options?: {
    resolution?: "return" | "replacement";
    deductFromDue?: boolean;
    paymentMode?: "cash" | "upi" | "card" | "bank_transfer" | "credit";
  }
) {
  const tenantObj = Types.ObjectId.isValid(tenantId)
    ? new Types.ObjectId(tenantId)
    : tenantId;

  const po = await PurchaseOrder.findOne({
    tenantId: tenantObj,
    $or: [
      ...(poId.length === 24 && Types.ObjectId.isValid(poId) ? [{ _id: new Types.ObjectId(poId) }] : []),
      { purchaseOrderNumber: poId },
    ],
  }).session(dbSession);
  if (!po) throw new Error("Purchase Order not found for supplier return");

  const item = po.items.find(
    (i: any) =>
      (productId && (i.productId === productId || i.productId?.toString() === productId)) ||
      (productName && i.productName && i.productName.trim().toLowerCase() === productName.trim().toLowerCase())
  );
  if (!item) throw new Error("Product not found in this Purchase Order");

  const previouslyReturned = item.returnedQuantity || 0;
  const previouslyReplaced = item.replacedQuantity || 0;
  const totalPurchased = item.quantityForSell + item.quantityForUse;
  if (quantityToReturn <= 0 || quantityToReturn > totalPurchased - (previouslyReturned + previouslyReplaced)) {
    throw new Error(`Invalid supplier return quantity. You can only return up to ${totalPurchased - (previouslyReturned + previouslyReplaced)} items for this PO.`);
  }

  const isReplacement =
    refundMode === "replacement_pending" ||
    refundMode === "replacement" ||
    options?.resolution === "replacement";

  const returnValue = quantityToReturn * item.purchaseCost;
  if (isReplacement) {
    item.replacedQuantity = previouslyReplaced + quantityToReturn;
  } else {
    item.returnedQuantity = previouslyReturned + quantityToReturn;
    // Note: Do not reduce item.itemTotalCost or po.totalAmount. The purchase bill total represents what was originally purchased.
  }

  let amountDeductedFromDue = 0;
  let creditAmount = 0;
  let cashRefundReceived = 0;

  if (!isReplacement) {
    const currentDue = Math.max(0, po.amountPending || 0);
    const shouldDeduct =
      options?.deductFromDue !== undefined
        ? Boolean(options.deductFromDue)
        : currentDue > 0;

    if (shouldDeduct && currentDue > 0) {
      amountDeductedFromDue = Math.min(currentDue, returnValue);
    } else {
      amountDeductedFromDue = 0;
    }

    const excessOrDirectRefund = Math.max(0, returnValue - amountDeductedFromDue);
    const chosenMode = options?.paymentMode || "cash";

    if (amountDeductedFromDue > 0) {
      po.amountPending = Math.max(0, currentDue - amountDeductedFromDue);
    }

    const supplier = await Supplier.findOne({ _id: po.supplierId, tenantId: tenantObj }).session(dbSession);

    if (excessOrDirectRefund > 0) {
      if (chosenMode === "credit") {
        creditAmount = excessOrDirectRefund;
        if (supplier) {
          if (amountDeductedFromDue > 0) {
            supplier.totalPending = Math.max(0, (supplier.totalPending || 0) - amountDeductedFromDue);
          }
          supplier.totalCredit = (supplier.totalCredit || 0) + creditAmount;
          await supplier.save({ session: dbSession });
        }
      } else {
        cashRefundReceived = excessOrDirectRefund;
        if (supplier && amountDeductedFromDue > 0) {
          supplier.totalPending = Math.max(0, (supplier.totalPending || 0) - amountDeductedFromDue);
          await supplier.save({ session: dbSession });
        }
      }
    } else {
      if (supplier && amountDeductedFromDue > 0) {
        supplier.totalPending = Math.max(0, (supplier.totalPending || 0) - amountDeductedFromDue);
        await supplier.save({ session: dbSession });
      }
    }

    if (!po.payments) po.payments = [];
    if (amountDeductedFromDue > 0) {
      po.payments.push({
        amount: -amountDeductedFromDue,
        paymentMode: "reduce_due",
        notes: notes || undefined,
        recordedBy: userRole === "staff" ? "staff" : "owner",
        type: "return_due_deduction",
        recordedAt: new Date(),
      });
    }
    if (creditAmount > 0) {
      po.payments.push({
        amount: -creditAmount,
        paymentMode: "reduce_due",
        notes: `[Supplier Credit] ₹${creditAmount} credited to supplier balance (${quantityToReturn}x ${item.productName}${notes ? ` - ${notes}` : ""})`,
        recordedBy: userRole === "staff" ? "staff" : "owner",
        type: "supplier_credit",
        recordedAt: new Date(),
      });
    }
    if (cashRefundReceived > 0) {
      po.payments.push({
        amount: -cashRefundReceived,
        paymentMode: chosenMode,
        notes: `[Supplier Refund Received] ₹${cashRefundReceived} received via ${chosenMode.toUpperCase()} (${quantityToReturn}x ${item.productName}${notes ? ` - ${notes}` : ""})`,
        recordedBy: userRole === "staff" ? "staff" : "owner",
        type: "refund",
        recordedAt: new Date(),
      });
    }
  }

  const creditSuffix = creditAmount > 0 ? ` (₹${creditAmount} credited to supplier balance)` : "";
  const cashSuffix =
    cashRefundReceived > 0
      ? ` (₹${cashRefundReceived} received via ${(options?.paymentMode || "cash").toUpperCase()})`
      : "";
  const finalNote = notes
    ? `[${isReplacement ? "Replacement Pending" : "Refund"}] ${isReplacement ? "Sent for replacement" : "Returned"} ${quantityToReturn}x ${item.productName}${creditSuffix}${cashSuffix}. Note: ${notes}`
    : `[${isReplacement ? "Replacement Pending" : "Refund"}] ${isReplacement ? "Sent for replacement" : "Returned"} ${quantityToReturn}x ${item.productName}${creditSuffix}${cashSuffix}.`;
  po.notes = po.notes ? `${po.notes}\n${finalNote}` : finalNote;

  po.returns = po.returns || [];

  const chosenMode = options?.paymentMode || "cash";
  const returnRefundMode = isReplacement
    ? "replacement_pending"
    : amountDeductedFromDue > 0 && cashRefundReceived === 0 && creditAmount === 0
      ? "reduce_due"
      : chosenMode;

  po.returns.push({
    returnNumber: `RET-${Date.now()}`,
    productId: item.productId,
    productName: item.productName,
    quantity: quantityToReturn,
    stockType,
    unitCost: item.purchaseCost,
    totalRefundAmount: isReplacement ? 0 : returnValue,
    refundMode: returnRefundMode,
    amountDeductedFromDue,
    replacementStatus: isReplacement ? "pending" : undefined,
    notes: notes?.trim() || undefined,
    returnedAt: new Date(),
    recordedBy: userRole === "staff" ? "staff" : "owner",
  });

  if (po.amountPending <= 0) {
    po.paymentStatus = "paid";
    po.settlementMode = "completed";
  } else if (po.amountPaid > 0) {
    po.paymentStatus = "partial";
  } else {
    po.paymentStatus = "unpaid";
  }

  po.markModified("items");
  po.markModified("returns");
  po.markModified("payments");
  po.markModified("notes");
  await po.save({ session: dbSession });

  return {
    amountDeductedFromDue,
    cashRefundReceived,
    creditAmount,
  };
}

const returnPurchaseOrderItemSchema = z.object({
  purchaseOrderId: z.string().trim().min(1, "Purchase order is required"),
  productId: z.string().trim().min(1, "Product is required"),
  quantityToReturn: z.number().int("Return quantity must be a whole number").positive("Invalid return quantity"),
  stockSource: z.enum(["sellStock", "useStock", "defectiveStock"]),
  refundMode: z.enum(["reduce_due", "replacement_pending"]),
  notes: z.string().max(500).optional(),
  options: z
    .object({
      deductFromDue: z.boolean().optional(),
      paymentMode: z.enum(["cash", "upi", "card", "bank_transfer", "credit"]).optional(),
    })
    .optional(),
});

export async function returnPurchaseOrderItemAction(
  purchaseOrderId: string,
  productId: string,
  quantityToReturn: number,
  stockSource: "sellStock" | "useStock" | "defectiveStock",
  refundMode: "reduce_due" | "replacement_pending",
  notes?: string,
  options?: {
    deductFromDue?: boolean;
    paymentMode?: "cash" | "upi" | "card" | "bank_transfer" | "credit";
  },
): Promise<{
  success: boolean;
  error?: string;
  expenseId?: string;
  updatedProduct?: DashboardProduct;
}> {
  try {
    const parsedInput = returnPurchaseOrderItemSchema.safeParse({
      purchaseOrderId,
      productId,
      quantityToReturn,
      stockSource,
      refundMode,
      notes,
      options,
    });
    if (!parsedInput.success) {
      return { success: false, error: parsedInput.error.issues[0].message };
    }

    const session = await auth();
    const roleSession = await getRoleSession(session);
    const userRole = roleSession.role;
    if (!session?.user)
      return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session, roleSession);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    const txResult = await withTransaction(async (dbSession) => {
      const poQuery = {
        tenantId,
        $or: [
          ...(Types.ObjectId.isValid(purchaseOrderId) ? [{ _id: new Types.ObjectId(purchaseOrderId) }] : []),
          { purchaseOrderNumber: purchaseOrderId },
        ],
      };
      const po = await PurchaseOrder.findOne(poQuery).session(dbSession);
      if (!po) throw new Error("Purchase Order not found");
      if (po.stockAllocated === false) {
        throw new Error("Cannot return stock on an undelivered advance bill. Complete delivery first.");
      }

      const item = po.items.find(
        (i: any) => i.productId?.toString() === productId,
      );
      if (!item) throw new Error("Product not found in this Purchase Order");
      if ((item as { isReplacement?: boolean }).isReplacement) {
        throw new Error("Replacement items cannot be returned directly.");
      }

      if (!Types.ObjectId.isValid(productId)) {
        throw new Error("Invalid product identifier");
      }

      const product = await Product.findOne({
        _id: new Types.ObjectId(productId),
        tenantId,
      }).session(dbSession);
      if (!product) throw new Error("Product no longer exists in catalog");

      if (stockSource === "sellStock") {
        if ((product.stock ?? 0) < quantityToReturn) {
          throw new Error(`Insufficient retail stock to return (${product.stock ?? 0} available, ${quantityToReturn} requested)`);
        }
        product.stock = (product.stock ?? 0) - quantityToReturn;
      } else if (stockSource === "useStock") {
        if ((product.inUseUnitsCount ?? 0) < quantityToReturn) {
          throw new Error(`Insufficient salon use stock to return (${product.inUseUnitsCount ?? 0} available)`);
        }
        product.inUseUnitsCount = (product.inUseUnitsCount ?? 0) - quantityToReturn;
      } else if (stockSource === "defectiveStock") {
        if ((product.defectiveStock ?? 0) < quantityToReturn) {
          throw new Error(`Insufficient defective stock to return (${product.defectiveStock ?? 0} available)`);
        }
        product.defectiveStock = (product.defectiveStock ?? 0) - quantityToReturn;
      }

      if (refundMode === "replacement_pending" && stockSource !== "defectiveStock") {
        product.defectiveStock = (product.defectiveStock || 0) + quantityToReturn;
      }
      await product.save({ session: dbSession });
      await cleanupProductBatchNames(tenantId, product.name, dbSession);

      const stockTypeMapped: "sell" | "use" | "defective" =
        stockSource === "sellStock"
          ? "sell"
          : stockSource === "useStock"
            ? "use"
            : "defective";

      await processSupplierReturn(
        tenantId,
        po._id.toString(),
        product._id.toString(),
        quantityToReturn,
        refundMode,
        notes,
        userRole || "owner",
        dbSession,
        product.name,
        stockTypeMapped,
        {
          resolution: refundMode === "replacement_pending" ? "replacement" : "return",
          deductFromDue: parsedInput.data.options?.deductFromDue,
          paymentMode: parsedInput.data.options?.paymentMode || "credit",
        },
      );

      return {
        poDate: po.invoiceDate || po.createdAt,
        updatedProduct: mapStockProductToDashboard(product),
      };
    });

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "purchase_order_updated");
    broadcastUpdate(tenantId, "product_updated");
    broadcastUpdate(tenantId, "supplier_updated");
    await triggerLiveRollupSync(tenantId, [txResult.poDate, new Date()]);

    return {
      success: true,
      updatedProduct: txResult.updatedProduct,
    };
  } catch (error: unknown) {
    console.error("Return PO Item Error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to process return",
    };
  }
}

async function adjustCustomerReturnStats(
  order: { customerId?: unknown; customerSnapshot?: { phone?: string } },
  tenantId: string | Types.ObjectId,
  dbSession: ClientSession,
  deltas: { spendDelta?: number; balanceDelta?: number }
) {
  const spendDelta = deltas.spendDelta || 0;
  const balanceDelta = deltas.balanceDelta || 0;
  if (spendDelta === 0 && balanceDelta === 0) return;

  let customer = order.customerId
    ? await Customer.findOne({ _id: order.customerId, tenantId }).session(dbSession)
    : null;

  if (!customer && order.customerSnapshot?.phone) {
    const cleanPhone = formatPhoneNumber(order.customerSnapshot.phone);
    const rawDigits = cleanPhone.replace(/\D/g, "").slice(-10);
    customer = await Customer.findOne({
      tenantId,
      $or: [
        { phone: cleanPhone },
        ...(rawDigits.length === 10
          ? [{ phone: rawDigits }, { phone: order.customerSnapshot.phone }]
          : [{ phone: order.customerSnapshot.phone }]),
      ],
    }).session(dbSession);
  }

  if (!customer) return;
  customer.stats = customer.stats || { totalVisits: 0, totalSpend: 0, outstandingBalance: 0 };
  if (spendDelta !== 0) {
    customer.stats.totalSpend = Math.max(0, (customer.stats.totalSpend || 0) + spendDelta);
  }
  if (balanceDelta !== 0) {
    customer.stats.outstandingBalance = Math.max(0, (customer.stats.outstandingBalance || 0) + balanceDelta);
  }
  await customer.save({ session: dbSession });
}

export async function returnCustomerOrderItemAction(
  orderId: string,
  lineItemIndex: number,
  quantityToReturn: number,
  returnCondition: "restocked" | "defective_dealer_claim",
  refundMode: "cash" | "upi" | "card" | "reduce_due",
  notes?: string,
  overrideRefundAmount?: number,
  customerResolution: "refund" | "replacement" = "refund",
  options?: {
    returnDate?: string;
    restockLocation?: "sellStock" | "useStock";
    replaceFromUseStock?: boolean;
    replacementOption?: "immediate_full" | "immediate_partial" | "wait_all";
    handedQuantity?: number;
    expectedPickupDate?: string;
    supplierReturnDetails?: {
      poId: string;
      refundMode: "reduce_due" | "replacement_pending";
    };
    replacementProductId?: string;
    replacementProductPrice?: number;
    priceDifference?: number;
    priceDifferencePaymentMode?: "cash" | "upi" | "card";
  }
): Promise<{ success: boolean; customerReplacementId?: string; error?: string }> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user)
      return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    const result = await withTransaction(async (dbSession) => {
      const query = buildOrderLookupQuery(tenantId, orderId);
      const order = await Order.findOne(query).session(dbSession);
      if (!order) throw new Error("Order not found");

      if (
        order.status === "cancelled_refunded" ||
        order.status === "cancelled_converted"
      ) {
        throw new Error(
          "Cannot return items from a cancelled or fully refunded order.",
        );
      }

      if (lineItemIndex < 0 || lineItemIndex >= order.lineItems.length) {
        throw new Error("Invalid line item index");
      }

      const item = order.lineItems[lineItemIndex];
      if (item.itemType !== "product") {
        throw new Error("Only product line items can be returned");
      }

      const previouslyReturned = item.returnedQuantity || 0;
      const previouslyReplaced = item.replacedQuantity || 0;
      const totalHandled = previouslyReturned + previouslyReplaced;
      if (
        quantityToReturn <= 0 ||
        quantityToReturn > item.quantity - totalHandled
      ) {
        throw new Error("Invalid return quantity");
      }

      const isReplacementStatus =
        order.status === "replacement_pending" ||
        order.status === "replacement" ||
        order.status === "replacement_completed";
      const unitFinalPrice =
        !isReplacementStatus &&
        typeof item.finalPrice === "number" &&
        item.finalPrice >= 0 &&
        item.quantity > 0
          ? Math.floor(item.finalPrice / item.quantity)
          : Math.floor(item.unitPrice || 0);
      const refundAmount = Math.floor(
        overrideRefundAmount !== undefined && !isNaN(overrideRefundAmount)
          ? overrideRefundAmount
          : unitFinalPrice * quantityToReturn
      );

      const purchaseDate = order.orderDate || order.createdAt;
      const returnDateCheck = options?.returnDate
        ? validateBoundedRefundTimestamp(options.returnDate, purchaseDate, { futureToleranceMs: 5_000 })
        : { valid: true, clampedDate: new Date() };
      if (!returnDateCheck.valid || !returnDateCheck.clampedDate) {
        throw new Error(returnDateCheck.reason || "Invalid Return / refund date & time.");
      }
      const effectiveReturnDate = returnDateCheck.clampedDate;
      const isSameDay = isSameCalendarDayIST(purchaseDate, effectiveReturnDate);
      let customerReplacementId: Types.ObjectId | undefined = undefined;

      let product = await Product.findOne({
        _id: item.itemId,
        tenantId,
      }).session(dbSession);

      if (!product && item.name) {
        // ponytail: Heuristic regex baseName matching assumes batches share prefix followed by (Old)/(New)/(Batch). Upgrade path: add dedicated masterProductId relationship field to Product model.
        const cleanBase = item.name.replace(/\s*\((Old|New|Batch[^\)]*)\)$/i, "").trim();
        const escapedBase = cleanBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        product = await Product.findOne({
          tenantId,
          isActive: true,
          name: new RegExp(`^${escapedBase}(\\s*\\((Old|New|Batch[^\)]*)\\))?$`, "i"),
        }).session(dbSession);
      }

      let actualDueDeduction = 0;
      let actualCashRefund = 0;
      let targetReplacementProduct: any = product;
      let targetItemId: Types.ObjectId | undefined = undefined;
      let priceDiff = 0;

      if (returnCondition === "restocked") {
        // Good condition: add to sellStock or useStock
        if (product) {
          product.stock = (product.stock || 0) + quantityToReturn;
          await product.save({ session: dbSession });
          await cleanupProductBatchNames(tenantId, product.name, dbSession);
        }
      } else {
        // Defective item: taken back by salon into defectiveStock
        if (product) {
          product.defectiveStock = (product.defectiveStock || 0) + quantityToReturn;
        }
      }

      if (customerResolution === "refund") {
        const originalPending = typeof order.amountPending === "number" ? order.amountPending : Math.max(0, (order.totalAmount || 0) - (order.amountPaid || 0));
        const priorDueDeductions = order.returns ? order.returns.reduce((sum: number, r: any) => sum + (r.dueDeduction || 0), 0) : 0;
        const settlementsPaid = order.payments ? order.payments.filter((p: any) => p.type === "settlement" && p.amount > 0).reduce((sum: number, p: any) => sum + p.amount, 0) : 0;
        const currentPending = Math.max(0, originalPending - priorDueDeductions - settlementsPaid);

        actualDueDeduction = Math.min(currentPending, refundAmount);
        actualCashRefund = Math.max(0, refundAmount - actualDueDeduction);

        if (!order.payments) order.payments = [];

        await adjustCustomerReturnStats(order, tenantId, dbSession, {
          spendDelta: -actualCashRefund,
          balanceDelta: -actualDueDeduction,
        });

        if (actualCashRefund > 0) {
          const actualMode = refundMode === "reduce_due" ? "cash" : refundMode;

          // Always record an Expense entry so it is visible in the Expenses tab under Refunds
          const { fullNumber: expenseNumber } = await Counter.getNextSequence({
            tenantId: new Types.ObjectId(tenantId),
            type: "expense",
            date: effectiveReturnDate,
            session: dbSession,
          });

          const restockNote =
            returnCondition === "restocked"
              ? `Restocked in ${(options?.restockLocation || "sellStock") === "sellStock" ? "retail" : "salon use"}.`
              : "Piece held in defective stock.";

          await Expense.create(
            [
              {
                tenantId: new Types.ObjectId(tenantId),
                expenseNumber,
                title: `Customer Return${returnCondition === "defective_dealer_claim" ? " (Defective)" : ""}: ${quantityToReturn}x ${item.name}`,
                category: "refund",
                amount: actualCashRefund,
                paymentMode: actualMode,
                linkedOrderId: order._id,
                recipient: order.customerSnapshot?.name || undefined,
                notes: `Refunded customer for returned product. ${restockNote} ${notes || ""}`.trim(),
                recordedBy: userRole === "staff" ? "staff" : "owner",
                expenseDate: effectiveReturnDate,
                isSameDay,
              },
            ],
            { session: dbSession }
          );

          order.payments.push({
            amount: -actualCashRefund,
            mode: actualMode as any,
            notes: `Return refund: ${quantityToReturn}x ${item.name}`,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "refund",
            recordedAt: effectiveReturnDate,
          });
        }

        // ponytail: Settles order at source when due deduction clears remaining debt and all items are fulfilled. Upgrade path: configurable settlement workflow if owner confirmation is required.
        const remainingPendingDue = Math.max(0, currentPending - actualDueDeduction);
        order.amountPending = remainingPendingDue;

        if (remainingPendingDue === 0) {
          const hasUnfulfilledItems = order.lineItems && order.lineItems.some((li: any) => {
            const unhandledQty = (li.quantity || 1) - ((li.returnedQuantity || 0) + (li.replacedQuantity || 0));
            return unhandledQty > 0 && !li.fulfilled;
          });

          if (!hasUnfulfilledItems) {
            order.status = "completed";
            order.completedAt = order.completedAt || new Date();
          } else {
            order.status = "advance_paid";
          }
        }

        if (returnCondition === "defective_dealer_claim" && product) {
          await product.save({ session: dbSession });
          await cleanupProductBatchNames(tenantId, product.name, dbSession);
        }
      } else {
        // Customer wants replacement
        let replacementProductDoc: any = null;
        if (options?.replacementProductId && Types.ObjectId.isValid(options.replacementProductId)) {
          if (product && product._id.equals(new Types.ObjectId(options.replacementProductId))) {
            replacementProductDoc = product;
          } else {
            replacementProductDoc = await Product.findOne({
              _id: new Types.ObjectId(options.replacementProductId),
              tenantId,
            }).session(dbSession);
          }
        }

        if (!replacementProductDoc && product) {
          replacementProductDoc = product;
        }

        if (!replacementProductDoc && item.name) {
          // ponytail: Fallback to active batch by base name if original purchased batch was deleted from inventory.
          const cleanBase = item.name.replace(/\s*\((Old|New|Batch[^\)]*)\)$/i, "").trim();
          const escapedBase = cleanBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          replacementProductDoc = await Product.findOne({
            tenantId,
            isActive: true,
            name: new RegExp(`^${escapedBase}(\\s*\\((Old|New|Batch[^\)]*)\\))?$`, "i"),
          }).session(dbSession);
        }

        const isAlternateProduct = Boolean(
          replacementProductDoc && (!product || !replacementProductDoc._id.equals(product._id))
        );
        targetReplacementProduct = replacementProductDoc || product;

        targetItemId =
          targetReplacementProduct?._id ||
          (item.itemId && Types.ObjectId.isValid(item.itemId)
            ? new Types.ObjectId(item.itemId)
            : new Types.ObjectId());

        const availableStock = targetReplacementProduct ? resolveProductStock(targetReplacementProduct).stock : 0;
        let handedQty = 0;

        if (options?.replacementOption === "immediate_partial") {
          handedQty = Math.min(availableStock, options.handedQuantity ?? availableStock);
        } else if (options?.replacementOption === "immediate_full") {
          handedQty = quantityToReturn;
        } else if (options?.replacementOption === "wait_all") {
          handedQty = 0;
        } else {
          handedQty = availableStock >= quantityToReturn ? quantityToReturn : availableStock;
        }

        const pendingQty = Math.max(0, quantityToReturn - handedQty);

        if (handedQty > 0 && targetReplacementProduct) {
          if (availableStock < handedQty) {
            throw new Error(`Insufficient stock in ${targetReplacementProduct.name} to hand over ${handedQty} items.`);
          }
          targetReplacementProduct.stock = availableStock - handedQty;
        }

        // Handle price difference between old purchased price and replacement unit price
        priceDiff = typeof options?.priceDifference === "number" ? Math.floor(options.priceDifference) : 0;
        if (priceDiff > 0) {
          const payMode = (options?.priceDifferencePaymentMode || "cash") as any;
          if (!order.payments) order.payments = [];
          order.payments.push({
            amount: priceDiff,
            mode: payMode,
            notes: `Replacement price difference (${targetReplacementProduct?.name || item.name} @ ₹${targetReplacementProduct?.expectedSellPrice || 0} vs ${item.name} @ ₹${unitFinalPrice})`,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "settlement",
            recordedAt: new Date(),
          });
          order.totalAmount = (order.totalAmount || 0) + priceDiff;
          order.amountPaid = (order.amountPaid || 0) + priceDiff;
          await adjustCustomerReturnStats(order, tenantId, dbSession, { spendDelta: priceDiff });
        } else if (priceDiff < 0) {
          const refundDiff = Math.abs(priceDiff);
          const payMode = (options?.priceDifferencePaymentMode || "cash") as any;
          if (!order.payments) order.payments = [];
          order.payments.push({
            amount: -refundDiff,
            mode: payMode,
            notes: `Replacement price difference refund (${targetReplacementProduct?.name || item.name} vs ${item.name})`,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "refund",
            recordedAt: effectiveReturnDate,
          });
          if (!isSameDay) {
            const { fullNumber: diffExpenseNumber } = await Counter.getNextSequence({
              tenantId: new Types.ObjectId(tenantId),
              type: "expense",
              date: effectiveReturnDate,
              session: dbSession,
            });
            await Expense.create(
              [
                {
                  tenantId: new Types.ObjectId(tenantId),
                  expenseNumber: diffExpenseNumber,
                  title: `Replacement Refund Difference — Order ${formatDisplayNumber(order.orderNumber)}`,
                  category: "refund",
                  amount: refundDiff,
                  paymentMode: payMode,
                  linkedOrderId: order._id,
                  recipient: order.customerSnapshot?.name || undefined,
                  notes: `Price difference refunded on item replacement (${targetReplacementProduct?.name || item.name} vs ${item.name}).`,
                  recordedBy: userRole === "staff" ? "staff" : "owner",
                  expenseDate: effectiveReturnDate,
                  isSameDay: false,
                },
              ],
              { session: dbSession }
            );
          } else {
            order.totalAmount = Math.max(0, (order.totalAmount || 0) - refundDiff);
            order.amountPaid = Math.max(0, (order.amountPaid || 0) - refundDiff);
          }
          await adjustCustomerReturnStats(order, tenantId, dbSession, { spendDelta: -refundDiff });
        }

        const replacementUnitPrice =
          typeof options?.replacementProductPrice === "number"
            ? options.replacementProductPrice
            : targetReplacementProduct?.expectedSellPrice || unitFinalPrice;
        const replacementPurchaseCost =
          typeof targetReplacementProduct?.purchaseCost === "number"
            ? targetReplacementProduct.purchaseCost
            : item.purchaseCost || 0;
        const replacementProductName = targetReplacementProduct?.name || item.name;

        if (pendingQty > 0) {
          const expectedDate = options?.expectedPickupDate
            ? new Date(options.expectedPickupDate)
            : new Date(Date.now() + 2 * 86400000);

          // Generate atomic sequence number for the separate replacement order
          const { fullNumber: replacementOrderNumber } = await Counter.getNextSequence({
            tenantId,
            type: "product_sale",
            session: dbSession,
          });

          // Create separate replacement order doc
          const rawRepPhone =
            order.customerSnapshot?.phone || (order as any).customerPhone || "";
          const repPhone = rawRepPhone
            ? formatPhoneNumber(rawRepPhone) || rawRepPhone
            : "";
          const repSnapshot = {
            name:
              order.customerSnapshot?.name ||
              (order as any).customer ||
              "Walk-in Customer",
            phone: repPhone,
            ...(order.customerSnapshot?.address
              ? { address: order.customerSnapshot.address }
              : {}),
          };

          const [newRepOrder] = await Order.create(
            [
              {
                tenantId: new Types.ObjectId(tenantId),
                orderNumber: replacementOrderNumber,
                customerId: order.customerId,
                customerSnapshot: repSnapshot,
                orderType: "product_sale",
                status: "replacement_pending",
                lineItems: [
                  {
                    itemType: "product",
                    itemId: targetItemId,
                    name: replacementProductName,
                    unitPrice: replacementUnitPrice,
                    quantity: pendingQty,
                    discount: 0,
                    finalPrice: 0,
                    fulfilled: false,
                    purchaseCost: replacementPurchaseCost,
                  },
                ],
                subtotal: replacementUnitPrice * pendingQty,
                discountType: "flat",
                discountValue: replacementUnitPrice * pendingQty,
                discountAmount: replacementUnitPrice * pendingQty,
                totalAmount: 0,
                amountPaid: 0,
                amountPending: 0,
                paymentMode: order.paymentMode || "cash",
                payments: [],
                scheduledFor: expectedDate,
                notes: `Replacement order for ${pendingQty}x ${replacementProductName} (Original Order #${formatDisplayNumber(order.orderNumber)}).${notes ? ` ${notes}` : ""}`,
                recordedBy: userRole === "staff" ? "staff" : "owner",
              },
            ],
            { session: dbSession }
          );

          const [newCR] = await CustomerReplacement.create(
            [
              {
                tenantId: new Types.ObjectId(tenantId),
                orderId: newRepOrder._id,
                orderNumber: replacementOrderNumber,
                customerId:
                  order.customerId && Types.ObjectId.isValid(order.customerId)
                    ? new Types.ObjectId(order.customerId)
                    : undefined,
                customerName: repSnapshot.name,
                customerPhone: repPhone || undefined,
                productId: targetItemId,
                productName: replacementProductName,
                totalQuantity: quantityToReturn,
                handedQuantity: handedQty,
                pendingQuantity: pendingQty,
                expectedDate,
                status: "pending_dealer",
                notes: notes?.trim() || undefined,
                recordedBy: userRole === "staff" ? "staff" : "owner",
              },
            ],
            { session: dbSession }
          );
          customerReplacementId = newCR._id as Types.ObjectId;

          const repNote = `[Replacement Order #${formatDisplayNumber(replacementOrderNumber)} Created] ${quantityToReturn}x ${replacementProductName}`;
          order.notes = order.notes ? `${order.notes}\n${repNote}` : repNote;
        } else {
          // Immediate full replacement from shelf stock: also create completed replacement order
          const { fullNumber: replacementOrderNumber } = await Counter.getNextSequence({
            tenantId,
            type: "product_sale",
            session: dbSession,
          });

          const rawImmediatePhone =
            order.customerSnapshot?.phone || (order as any).customerPhone || "";
          const immediatePhone = rawImmediatePhone
            ? formatPhoneNumber(rawImmediatePhone) || rawImmediatePhone
            : "";

          await Order.create(
            [
              {
                tenantId: new Types.ObjectId(tenantId),
                orderNumber: replacementOrderNumber,
                customerId: order.customerId,
                customerSnapshot: {
                  name:
                    order.customerSnapshot?.name ||
                    (order as any).customer ||
                    "Walk-in Customer",
                  phone: immediatePhone,
                  ...(order.customerSnapshot?.address
                    ? { address: order.customerSnapshot.address }
                    : {}),
                },
                orderType: "product_sale",
                status: "replacement_completed",
                lineItems: [
                  {
                    itemType: "product",
                    itemId: targetItemId,
                    name: replacementProductName,
                    unitPrice: replacementUnitPrice,
                    quantity: quantityToReturn,
                    discount: 0,
                    finalPrice: 0,
                    fulfilled: true,
                    purchaseCost: replacementPurchaseCost,
                  },
                ],
                subtotal: replacementUnitPrice * quantityToReturn,
                discountType: "flat",
                discountValue: replacementUnitPrice * quantityToReturn,
                discountAmount: replacementUnitPrice * quantityToReturn,
                totalAmount: 0,
                amountPaid: 0,
                amountPending: 0,
                paymentMode: order.paymentMode || "cash",
                payments: [],
                notes: `Immediate replacement for ${quantityToReturn}x ${replacementProductName} handed from inventory stock (Original Order #${formatDisplayNumber(order.orderNumber)}).${priceDiff !== 0 ? ` Price difference: ${priceDiff > 0 ? `+₹${priceDiff} paid` : `-₹${Math.abs(priceDiff)} refunded`}.` : ""}${notes ? ` ${notes}` : ""}`,
                recordedBy: userRole === "staff" ? "staff" : "owner",
                completedAt: new Date(),
              },
            ],
            { session: dbSession }
          );

          const repNote = `[Replacement Order #${formatDisplayNumber(replacementOrderNumber)} Handed] ${quantityToReturn}x ${replacementProductName}`;
          order.notes = order.notes ? `${order.notes}\n${repNote}` : repNote;
        }

        if (targetReplacementProduct) {
          await targetReplacementProduct.save({ session: dbSession });
          await cleanupProductBatchNames(tenantId, targetReplacementProduct.name, dbSession);
        }
        if (product && isAlternateProduct) {
          await product.save({ session: dbSession });
          await cleanupProductBatchNames(tenantId, product.name, dbSession);
        }
      }

      if (customerResolution === "replacement") {
        item.replacedQuantity = (item.replacedQuantity || 0) + quantityToReturn;
      } else {
        item.returnedQuantity = (item.returnedQuantity || 0) + quantityToReturn;
      }
      item.returnCondition = returnCondition;

      let supplierClaimData: any = undefined;
      const supplierReturnDetails = options?.supplierReturnDetails;
      if (supplierReturnDetails && product) {
        await processSupplierReturn(
          tenantId,
          supplierReturnDetails.poId,
          product._id.toString(),
          quantityToReturn,
          supplierReturnDetails.refundMode,
          notes,
          userRole || "owner",
          dbSession,
          product.name
        );

        let poNumber = undefined;
        let sName = undefined;
        try {
          const po = await PurchaseOrder.findOne({
            tenantId: new Types.ObjectId(tenantId),
            $or: [
              ...(supplierReturnDetails.poId.length === 24 && Types.ObjectId.isValid(supplierReturnDetails.poId)
                ? [{ _id: new Types.ObjectId(supplierReturnDetails.poId) }]
                : []),
              { purchaseOrderNumber: supplierReturnDetails.poId },
            ],
          }).select("purchaseOrderNumber supplierSnapshot").session(dbSession);
          if (po) {
            poNumber = po.purchaseOrderNumber;
            sName = po.supplierSnapshot?.name;
          }
        } catch (e) {
          // ignore po lookup error
        }
        supplierClaimData = {
          poId: supplierReturnDetails.poId,
          purchaseOrderNumber: poNumber,
          supplierName: sName,
          refundMode: supplierReturnDetails.refundMode,
        };
      }

      order.returns = order.returns || [];
      order.returns.push({
        returnNumber: `CRET-${Date.now()}`,
        lineItemId: item._id,
        lineItemIndex,
        productId: product?._id,
        productName: item.name,
        quantity: quantityToReturn,
        unitPrice: unitFinalPrice,
        refundAmount: customerResolution === "refund" ? refundAmount : 0,
        dueDeduction: customerResolution === "refund" ? actualDueDeduction : 0,
        cashRefund: customerResolution === "refund" ? actualCashRefund : 0,
        returnCondition,
        customerResolution,
        replacementProductId: customerResolution === "replacement" ? targetItemId : undefined,
        replacementProductName: (targetReplacementProduct as any)?.name,
        replacementProductPrice:
          typeof options?.replacementProductPrice === "number"
            ? options.replacementProductPrice
            : (targetReplacementProduct as any)?.expectedSellPrice,
        priceDifference: priceDiff,
        priceDifferencePaymentMode: priceDiff !== 0 ? (options?.priceDifferencePaymentMode || "cash") : undefined,
        refundMode:
          customerResolution === "refund"
            ? actualCashRefund > 0
              ? refundMode === "reduce_due"
                ? "cash"
                : refundMode
              : "reduce_due"
            : undefined,
        supplierClaim: supplierClaimData,
        customerReplacementId,
        expectedPickupDate: options?.expectedPickupDate ? new Date(options.expectedPickupDate) : undefined,
        restockLocation: returnCondition === "restocked" ? (options?.restockLocation || "sellStock") : undefined,
        isSameDayReturn: isSameDay,
        notes: notes?.trim() || undefined,
        recordedBy: userRole === "staff" ? "staff" : "owner",
        returnedAt: effectiveReturnDate,
      });

      // If all items in the order have been refunded or remaining amount is 0, mark order as cancelled_refunded
      const totalRefundedSum = (order.returns || [])
        .filter((r: any) => r.customerResolution === "refund")
        .reduce((sum: number, r: any) => sum + (r.refundAmount || 0), 0);
      const allItemsReturned = (order.lineItems || []).length > 0 && (order.lineItems || []).every(
        (li: any) => (li.returnedQuantity || 0) >= (li.quantity || 1)
      );

      if ((allItemsReturned || (order.totalAmount - totalRefundedSum <= 0)) && totalRefundedSum > 0) {
        order.status = "cancelled_refunded";
        order.refundDetails = {
          refundAmount: totalRefundedSum,
          refundMode: (refundMode === "reduce_due" ? "cash" : refundMode) as any,
          refundReason: notes?.trim() || "All items returned",
          refundedAt: effectiveReturnDate,
          refundedBy: userRole === "staff" ? "staff" : "owner",
        };
        order.markModified("status");
        order.markModified("refundDetails");
      }

      order.markModified("lineItems");
      order.markModified("returns");
      if (order.payments) order.markModified("payments");
      await order.save({ session: dbSession });

      return {
        success: true,
        customerReplacementId: customerReplacementId?.toString(),
        affectedDates: [
          order.orderDate || order.createdAt,
          effectiveReturnDate,
          ...(order.payments || []).map((p: any) => p.recordedAt),
        ],
      };
    });

    if (result.success) {
      await triggerLiveRollupSync(tenantId, (result as any).affectedDates);
      revalidatePath("/dashboard");
      broadcastUpdate(tenantId, "order_returned");
      broadcastUpdate(tenantId, "inventory_updated");
      if (result.customerReplacementId) {
        broadcastUpdate(tenantId, "customer_replacement_updated");
      }
    }

    return result;
  } catch (error: any) {
    console.error("Failed to return order item:", error);
    return {
      success: false,
      error: error instanceof Error && error.message ? error.message : "An unexpected error occurred. Please try again.",
    };
  }
}


export async function getPurchaseOrdersForProductAction(
  productId?: string,
  productName?: string
) {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "No tenant" };

    const orConditions: any[] = [];
    if (productId && productId.trim()) {
      const trimmedId = productId.trim();
      if (Types.ObjectId.isValid(trimmedId)) {
        orConditions.push({ "items.productId": new Types.ObjectId(trimmedId) });
      }
    }
    if (productName && productName.trim()) {
      const trimmedName = productName.trim();
      // ponytail: Case-insensitive regex fallback assumes product names are unique within a tenant. Upgrade path: enforce unique names per tenant in schema or require itemId.
      orConditions.push({ "items.productName": trimmedName });
      orConditions.push({
        "items.productName": {
          $regex: `^${trimmedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          $options: "i",
        },
      });
    }

    if (orConditions.length === 0) {
      return { success: true, pos: [] };
    }

    const tenantObj = Types.ObjectId.isValid(tenantId)
      ? new Types.ObjectId(tenantId)
      : tenantId;

    const pos = await PurchaseOrder.find({
      tenantId: tenantObj,
      $or: orConditions,
    })
      .sort({ createdAt: -1 })
      .lean();

    const formatted = pos.map((po) => ({
      id: po._id.toString(),
      purchaseOrderNumber: po.purchaseOrderNumber,
      supplierName:
        (po as any).supplierSnapshot?.name ||
        (po as any).supplierName ||
        "Supplier",
      createdAt: po.createdAt.toISOString(),
      amountPending: typeof (po as any).amountPending === "number" ? (po as any).amountPending : 0,
      totalAmount: typeof (po as any).totalAmount === "number" ? (po as any).totalAmount : 0,
      amountPaid: typeof (po as any).amountPaid === "number" ? (po as any).amountPaid : 0,
      paymentStatus: (po as any).paymentStatus || "unpaid",
      items: resolvePurchaseOrderItems(po.items, po.returns),
    }));

    return { success: true, pos: formatted };
  } catch (error: any) {
    console.error("Failed to fetch pos:", error);
    return { success: false, error: "An unexpected error occurred. Please try again." };
  }
}

export async function settleSupplierReplacementAction(
  productId: string,
  quantity: number,
  resolutionType: "replace_stock" | "credit_refund",
  options?: {
    targetStock?: "sellStock" | "useStock";
    refundMode?: "cash" | "upi" | "card" | "reduce_due" | "bank_transfer" | "credit";
    supplierId?: string;
    poId?: string;
    notes?: string;
    deductFromDue?: boolean;
    paymentMode?: "cash" | "upi" | "card" | "bank_transfer" | "credit";
    customReturnValue?: number;
  }
): Promise<{
  success: boolean;
  updatedProduct?: DashboardProduct;
  updatedSupplier?: DashboardSupplier;
  updatedPO?: DashboardPurchaseOrder;
  refundAmount?: number;
  refundMode?: string;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    if (!quantity || quantity <= 0 || !Number.isInteger(quantity)) {
      return { success: false, error: "Please enter a valid whole quantity" };
    }

    if (!options?.poId) {
      return {
        success: false,
        error: "Supplier purchase bill link is mandatory for defective product settlement.",
      };
    }

    const result = await withTransaction(async (dbSession) => {
      const product = await Product.findOne({ _id: productId, tenantId }).session(dbSession);
      if (!product) throw new Error("Product not found");

      if ((product.defectiveStock || 0) < quantity) {
        throw new Error(`Cannot settle more than available defective stock (${product.defectiveStock || 0} pcs)`);
      }

      product.defectiveStock -= quantity;

      if (options.poId === "no_bill") {
        const unitCost = product.purchaseCost || 0;
        const totalWriteoffAmount =
          typeof options?.customReturnValue === "number" && options.customReturnValue >= 0
            ? options.customReturnValue
            : quantity * unitCost;

        if (resolutionType === "replace_stock") {
          product.stock = (product.stock || 0) + quantity;
        } else {
          // credit_refund: write-off to salon expenses
          if (totalWriteoffAmount > 0) {
            const expenseDate = new Date();
            const { fullNumber: expenseNumber } = await Counter.getNextSequence({
              tenantId: new Types.ObjectId(tenantId),
              type: "expense",
              session: dbSession,
            });

            await Expense.create(
              [
                {
                  tenantId: new Types.ObjectId(tenantId),
                  expenseNumber,
                  title: `Defective Stock Write-off: ${quantity}x ${product.name}`,
                  category: "other",
                  amount: totalWriteoffAmount,
                  paymentMode:
                    options?.paymentMode === "credit"
                      ? "cash"
                      : options?.paymentMode || "cash",
                  notes: `Defective stock write-off without supplier bill. ${options?.notes || ""}`.trim(),
                  recordedBy: userRole === "staff" ? "staff" : "owner",
                  expenseDate,
                },
              ],
              { session: dbSession }
            );
          }
        }

        await product.save({ session: dbSession });
        await cleanupProductBatchNames(tenantId, product.name, dbSession);

        // Transition matching CustomerReplacements in pending_dealer to arrived_call_client if replace_stock
        if (resolutionType === "replace_stock") {
          const pendingCustomerReplacements = await CustomerReplacement.find({
            tenantId,
            productId: product._id,
            status: "pending_dealer",
          }).session(dbSession);

          let remStock = quantity;
          for (const cr of pendingCustomerReplacements) {
            if (remStock <= 0) break;
            cr.status = "arrived_call_client";
            const noteMsg = `[Dealer Replaced] Stock received on ${new Date().toLocaleDateString("en-IN")}. Call client to collect.`;
            cr.notes = cr.notes ? `${cr.notes}\n${noteMsg}` : noteMsg;
            await cr.save({ session: dbSession });
            remStock -= cr.pendingQuantity;
          }
        }

        const updatedProduct: DashboardProduct = {
          id: product._id.toString(),
          name: product.name,
          category: product.category,
          sell: product.sellStock,
          use: product.useStock,
          defectiveStock: product.defectiveStock,
          price: product.expectedSellPrice,
          purchaseCost: product.purchaseCost,
          lowStockThreshold: product.lowStockThreshold,
          description: product.description,
          barcode: product.barcode,
          isActive: product.isActive,
        };

        return {
          success: true,
          updatedProduct,
          updatedSupplier: undefined,
          updatedPO: undefined,
          refundAmount: resolutionType === "credit_refund" ? totalWriteoffAmount : 0,
        };
      }

      // Find linked purchase order (mandatory when bill linked)
      const po = await PurchaseOrder.findOne({
        tenantId,
        $or: [
          ...(options.poId!.length === 24 && Types.ObjectId.isValid(options.poId!)
            ? [{ _id: new Types.ObjectId(options.poId!) }]
            : []),
          { purchaseOrderNumber: options.poId },
        ],
      }).session(dbSession);
      if (!po) throw new Error("Linked supplier purchase bill not found");

      const poItem = po.items.find(
        (i: any) =>
          (i.productId && i.productId.toString() === product._id.toString()) ||
          (i.productName && i.productName.trim().toLowerCase() === product.name.trim().toLowerCase())
      );
      const unitCost = poItem?.purchaseCost || product.purchaseCost || 0;
      const totalCreditAmount =
        typeof options?.customReturnValue === "number" && options.customReturnValue >= 0
          ? options.customReturnValue
          : quantity * unitCost;

      let updatedSupplierDoc: any = null;
      let cashRefundReceived = 0;

      if (resolutionType === "replace_stock") {
        product.stock = (product.stock || 0) + quantity;

        if (poItem) {
          poItem.replacedQuantity = (poItem.replacedQuantity || 0) + quantity;
          po.markModified("items");
        }

        // Close matching pending replacement return or record fulfillment on PO returns
        po.returns = po.returns || [];
        let remainingToFulfill = quantity;
        for (const ret of po.returns) {
          if (
            (ret.productId?.toString() === product._id.toString() ||
              ret.productName?.trim().toLowerCase() === product.name?.trim().toLowerCase()) &&
            ret.replacementStatus === "pending"
          ) {
            if (ret.quantity <= remainingToFulfill) {
              ret.replacementStatus = "fulfilled";
              remainingToFulfill -= ret.quantity;
            } else {
              ret.quantity -= remainingToFulfill;
              po.returns.push({
                ...((ret as any).toObject ? (ret as any).toObject() : ret),
                returnNumber: `RET-${Date.now()}`,
                quantity: remainingToFulfill,
                replacementStatus: "fulfilled",
                returnedAt: new Date(),
                notes: options?.notes?.trim() || undefined,
              });
              remainingToFulfill = 0;
            }
            if (remainingToFulfill <= 0) break;
          }
        }
        if (remainingToFulfill > 0) {
          po.returns.push({
            returnNumber: `RET-${Date.now()}`,
            productId: product._id,
            productName: product.name,
            quantity: remainingToFulfill,
            stockType: "defective",
            unitCost,
            totalRefundAmount: 0,
            refundMode: "replacement_pending",
            replacementStatus: "fulfilled",
            amountDeductedFromDue: 0,
            notes: options?.notes?.trim() || undefined,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            returnedAt: new Date(),
          });
        }

        const noteText = `[Replacement Received] Received ${quantity}x ${product.name} into sealed inventory.${options.notes ? ` Note: ${options.notes}` : ""}`;
        po.notes = po.notes ? `${po.notes}\n${noteText}` : noteText;
        po.markModified("notes");
        po.markModified("returns");
        await po.save({ session: dbSession });

        // Transition matching CustomerReplacements in pending_dealer to arrived_call_client
        const pendingCustomerReplacements = await CustomerReplacement.find({
          tenantId,
          productId: product._id,
          status: "pending_dealer",
        }).session(dbSession);

        let remStock = quantity;
        for (const cr of pendingCustomerReplacements) {
          if (remStock <= 0) break;
          cr.status = "arrived_call_client";
          const noteMsg = `[Dealer Replaced] Stock received on ${new Date().toLocaleDateString("en-IN")}. Call client to collect.`;
          cr.notes = cr.notes ? `${cr.notes}\n${noteMsg}` : noteMsg;
          await cr.save({ session: dbSession });
          remStock -= cr.pendingQuantity;
        }
      } else {
        // Dealer cannot replace, gave credit / refund
        const currentDue = Math.max(0, po.amountPending || 0);
        const shouldDeduct =
          options?.deductFromDue !== undefined
            ? Boolean(options.deductFromDue)
            : options?.refundMode === "reduce_due"
              ? true
              : currentDue > 0;

        let amountDeductedFromDue = 0;
        if (shouldDeduct && currentDue > 0) {
          amountDeductedFromDue = Math.min(currentDue, totalCreditAmount);
        } else {
          amountDeductedFromDue = 0;
        }

        const excessOrDirectRefund = Math.max(0, totalCreditAmount - amountDeductedFromDue);
        const chosenMode =
          options?.paymentMode ||
          (options?.refundMode !== "reduce_due" ? options?.refundMode : "cash") ||
          "cash";

        let creditAmount = 0;
        cashRefundReceived = 0;

        if (amountDeductedFromDue > 0) {
          po.amountPending = Math.max(0, currentDue - amountDeductedFromDue);
        }

        const supplier = await Supplier.findOne({ _id: po.supplierId, tenantId }).session(dbSession);

        if (excessOrDirectRefund > 0) {
          if (chosenMode === "credit") {
            creditAmount = excessOrDirectRefund;
            if (supplier) {
              if (amountDeductedFromDue > 0) {
                supplier.totalPending = Math.max(0, (supplier.totalPending || 0) - amountDeductedFromDue);
              }
              supplier.totalCredit = (supplier.totalCredit || 0) + creditAmount;
              await supplier.save({ session: dbSession });
              updatedSupplierDoc = supplier;
            }
          } else {
            cashRefundReceived = excessOrDirectRefund;
            if (supplier && amountDeductedFromDue > 0) {
              supplier.totalPending = Math.max(0, (supplier.totalPending || 0) - amountDeductedFromDue);
              await supplier.save({ session: dbSession });
              updatedSupplierDoc = supplier;
            }
          }
        } else {
          if (supplier && amountDeductedFromDue > 0) {
            supplier.totalPending = Math.max(0, (supplier.totalPending || 0) - amountDeductedFromDue);
            await supplier.save({ session: dbSession });
            updatedSupplierDoc = supplier;
          }
        }

        // Record in PO payment history
        po.payments = po.payments || [];
        if (amountDeductedFromDue > 0) {
          po.payments.push({
            amount: -amountDeductedFromDue,
            paymentMode: "reduce_due",
            notes: options?.notes || `[Defective Credit Settle] Deducted ₹${amountDeductedFromDue} from due for ${quantity}x ${product.name}`,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "return_due_deduction",
            recordedAt: new Date(),
          });
        }
        if (creditAmount > 0) {
          po.payments.push({
            amount: -creditAmount,
            paymentMode: "reduce_due",
            notes: `[Supplier Credit] ₹${creditAmount} credited to supplier balance (${quantity}x ${product.name}${options?.notes ? ` - ${options.notes}` : ""})`,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "supplier_credit",
            recordedAt: new Date(),
          });
        }
        if (cashRefundReceived > 0) {
          po.payments.push({
            amount: -cashRefundReceived,
            paymentMode: chosenMode as any,
            notes: options?.notes || `[Supplier Refund Received] ₹${cashRefundReceived} received via ${chosenMode.toUpperCase()} (${quantity}x ${product.name})`,
            recordedBy: userRole === "staff" ? "staff" : "owner",
            type: "refund",
            recordedAt: new Date(),
          });
        }

        // Record in PO returns
        po.returns = po.returns || [];
        const returnRefundMode =
          amountDeductedFromDue > 0 && cashRefundReceived === 0 && creditAmount === 0
            ? "reduce_due"
            : chosenMode;

        po.returns.push({
          returnNumber: `RET-${Date.now()}`,
          productId: product._id,
          productName: product.name,
          quantity,
          stockType: "defective",
          unitCost,
          totalRefundAmount: totalCreditAmount,
          refundMode: returnRefundMode as any,
          amountDeductedFromDue,
          notes: options?.notes?.trim() || undefined,
          recordedBy: userRole === "staff" ? "staff" : "owner",
          returnedAt: new Date(),
        });

        // Close matching pending replacement return when converted to credit/refund
        let remainingToClose = quantity;
        for (const ret of po.returns) {
          if (
            (ret.productId?.toString() === product._id.toString() ||
              ret.productName?.trim().toLowerCase() === product.name?.trim().toLowerCase()) &&
            ret.replacementStatus === "pending"
          ) {
            if (ret.quantity <= remainingToClose) {
              ret.replacementStatus = "fulfilled";
              remainingToClose -= ret.quantity;
            } else {
              ret.quantity -= remainingToClose;
              remainingToClose = 0;
            }
            if (remainingToClose <= 0) break;
          }
        }

        if (poItem) {
          poItem.returnedQuantity = (poItem.returnedQuantity || 0) + quantity;
          if (poItem.replacedQuantity && poItem.replacedQuantity > 0) {
            poItem.replacedQuantity = Math.max(0, poItem.replacedQuantity - quantity);
          }
          po.markModified("items");
        }

        if (po.amountPending <= 0) {
          po.paymentStatus = "paid";
          po.settlementMode = "completed";
        } else if (po.amountPaid > 0) {
          po.paymentStatus = "partial";
        } else {
          po.paymentStatus = "unpaid";
        }

        const creditSuffix = creditAmount > 0 ? ` (₹${creditAmount} credited to supplier balance)` : "";
        const noteText = `[Defective Credit Settle] ${amountDeductedFromDue > 0 ? `Deducted ₹${amountDeductedFromDue} from due` : "Recorded return"}${creditSuffix} for ${quantity}x ${product.name}.${options.notes ? ` Note: ${options.notes}` : ""}`;
        po.notes = po.notes ? `${po.notes}\n${noteText}` : noteText;
        po.markModified("notes");
        po.markModified("returns");
        po.markModified("payments");
        await po.save({ session: dbSession });
      }

      await product.save({ session: dbSession });
      await cleanupProductBatchNames(tenantId, product.name, dbSession);

      const updatedProduct: DashboardProduct = {
        id: product._id.toString(),
        name: product.name,
        category: product.category,
        sell: product.sellStock,
        use: product.useStock,
        defectiveStock: product.defectiveStock,
        price: product.expectedSellPrice,
        purchaseCost: product.purchaseCost,
        lowStockThreshold: product.lowStockThreshold,
        description: product.description,
        barcode: product.barcode,
        isActive: product.isActive,
      };

      const updatedSupplier: DashboardSupplier | undefined = updatedSupplierDoc
        ? {
          id: updatedSupplierDoc._id.toString(),
          name: updatedSupplierDoc.name,
          companyName: updatedSupplierDoc.companyName,
          phone: updatedSupplierDoc.phone || "",
          email: updatedSupplierDoc.email,
          address: updatedSupplierDoc.address,
          gstin: updatedSupplierDoc.gstin,
          notes: updatedSupplierDoc.notes,
          totalPurchases: updatedSupplierDoc.totalPurchases ?? 0,
          totalPaid: updatedSupplierDoc.totalPaid ?? 0,
          totalPending: updatedSupplierDoc.totalPending ?? 0,
          totalCredit: updatedSupplierDoc.totalCredit ?? 0,
          isActive: updatedSupplierDoc.isActive !== false,
        }
        : undefined;

      let updatedPO: DashboardPurchaseOrder | undefined = undefined;
      if (po) {
        updatedPO = {
          id: po._id.toString(),
          purchaseOrderNumber: po.purchaseOrderNumber,
          supplierId: po.supplierId?.toString() || "",
          supplierName: updatedSupplier?.name || po.supplierSnapshot?.name || "Unknown Supplier",
          supplierPhone: updatedSupplier?.phone || po.supplierSnapshot?.phone,
          supplierCompany: updatedSupplier?.companyName || po.supplierSnapshot?.companyName,
          supplierGstin: po.supplierSnapshot?.gstin || updatedSupplier?.gstin || undefined,
          itemsCount: po.items?.length || 0,
          items: resolvePurchaseOrderItems(po.items, po.returns),
          gstBreakdown: resolvePurchaseOrderGstBreakdown(po.gstBreakdown),
          payments: (po.payments || []).map((p: any) => ({
            amount: p.amount,
            paymentMode: p.paymentMode,
            notes: p.notes,
            recordedBy: p.recordedBy,
            type: p.type || "settlement",
            recordedAt: p.recordedAt ? new Date(p.recordedAt).toISOString() : undefined,
          })),
          returns: (po.returns || []).map((r: any) => ({
            returnNumber: r.returnNumber || `RET-${po.purchaseOrderNumber}`,
            productId: r.productId?.toString() || "",
            productName: r.productName || "Product",
            quantity: r.quantity || 0,
            stockType: r.stockType || "sell",
            unitCost: r.unitCost || 0,
            totalRefundAmount: r.totalRefundAmount || 0,
            refundMode: r.refundMode || "reduce_due",
            amountDeductedFromDue: r.amountDeductedFromDue || 0,
            replacementStatus: r.replacementStatus,
            notes: r.notes,
            recordedBy: r.recordedBy,
            returnedAt: r.returnedAt ? new Date(r.returnedAt).toISOString() : undefined,
          })),
          totalAmount: po.totalAmount,
          amountPaid: po.amountPaid,
          amountPending: po.amountPending,
          paymentMode: po.paymentMode,
          paymentStatus: po.paymentStatus,
          settlementMode: po.settlementMode,
          invoiceDate: po.invoiceDate ? new Date(po.invoiceDate).toISOString() : new Date().toISOString(),
          createdAt: (po as any).createdAt ? new Date((po as any).createdAt).toISOString() : new Date().toISOString(),
          updatedAt: (po as any).updatedAt ? new Date((po as any).updatedAt).toISOString() : new Date().toISOString(),
        };
      }

      const refundAmount =
        resolutionType === "credit_refund" ? cashRefundReceived : 0;

      return {
        success: true,
        updatedProduct,
        updatedSupplier,
        updatedPO,
        refundAmount,
        refundMode: options?.refundMode,
      };
    });

    if (result.success) {
      if (result.refundAmount && result.refundAmount > 0) {
        await triggerLiveRollupSync(tenantId);
      }
      revalidatePath("/dashboard");
      broadcastUpdate(tenantId, "inventory_updated");
      broadcastUpdate(tenantId, "supplier_updated");
      broadcastUpdate(tenantId, "purchase_order_updated");
      broadcastUpdate(tenantId, "supplier_replacement_settled");
      if (resolutionType === "replace_stock") {
        broadcastUpdate(tenantId, "customer_replacement_updated");
      }
    }

    return result;
  } catch (error: any) {
    console.error("Failed to settle supplier replacement:", error);
    return { success: false, error: "An unexpected error occurred. Please try again." };
  }
}

export async function updateCustomerReplacementDateAction(
  replacementId: string,
  newExpectedDate: string,
  notes?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    const parsedRep = replacementDateUpdateSchema.safeParse({
      replacementId,
      newExpectedDate,
      notes,
    });
    if (!parsedRep.success) {
      return { success: false, error: parsedRep.error.issues[0]?.message || "Invalid replacement update" };
    }

    const cr = await CustomerReplacement.findOne({
      _id: parsedRep.data.replacementId,
      tenantId,
    });
    if (!cr) return { success: false, error: "Replacement record not found" };

    cr.expectedDate = new Date(newExpectedDate);
    if (notes && notes.trim()) {
      cr.notes = cr.notes ? `${cr.notes}\n${notes.trim()}` : notes.trim();
    }
    await cr.save();

    revalidatePath("/dashboard");
    broadcastUpdate(tenantId, "customer_replacement_updated");
    return { success: true };
  } catch (error: any) {
    console.error("Failed to update customer replacement date:", error);
    return { success: false, error: "An unexpected error occurred. Please try again." };
  }
}

export async function markCustomerReplacementCollectedAction(
  replacementId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    const parsedId = objectIdStrSchema.safeParse(replacementId);
    if (!parsedId.success) {
      return { success: false, error: "Invalid replacement ID" };
    }

    const result = await withTransaction(async (dbSession) => {
      const cr = await CustomerReplacement.findOne({
        _id: parsedId.data,
        tenantId,
      }).session(dbSession);
      if (!cr) throw new Error("Replacement record not found");

      if (cr.status === "completed") {
        return { success: true };
      }

      // Deduct from shelf stock (since the arrived replacement is now handed to customer)
      const product = await Product.findOne({
        _id: cr.productId,
        tenantId,
      }).session(dbSession);

      if (product) {
        const curStock = resolveProductStock(product).stock;
        product.stock = Math.max(0, curStock - cr.pendingQuantity);
        await product.save({ session: dbSession });
      }

      cr.handedQuantity = (cr.handedQuantity || 0) + cr.pendingQuantity;
      cr.pendingQuantity = 0;
      cr.status = "completed";
      cr.completedAt = new Date();
      const collectedNote = `[Handed Over] Customer collected replaced product on ${new Date().toLocaleDateString("en-IN")}.`;
      cr.notes = cr.notes ? `${cr.notes}\n${collectedNote}` : collectedNote;
      await cr.save({ session: dbSession });

      // Note on the linked order as well
      const order = await Order.findOne({
        _id: cr.orderId,
        tenantId,
      }).session(dbSession);
      if (order) {
        order.notes = order.notes ? `${order.notes}\n${collectedNote}` : collectedNote;
        if (order.status === "replacement_pending" || order.status === "replacement") {
          order.status = "replacement_completed";
          order.completedAt = new Date();
          if (order.lineItems) {
            order.lineItems.forEach((li) => {
              li.fulfilled = true;
            });
            order.markModified("lineItems");
          }
        }
        order.markModified("notes");
        await order.save({ session: dbSession });
      }

      return { success: true };
    });

    if (result.success) {
      revalidatePath("/dashboard");
      broadcastUpdate(tenantId, "customer_replacement_updated");
      broadcastUpdate(tenantId, "inventory_updated");
      broadcastUpdate(tenantId, "order_returned");
    }

    return result;
  } catch (error: any) {
    console.error("Failed to mark replacement collected:", error);
    return { success: false, error: "An unexpected error occurred. Please try again." };
  }
}

export async function getPendingCustomerReplacementsAction(): Promise<{
  success: boolean;
  replacements?: import("@/types/dashboard").DashboardCustomerReplacement[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized session" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "Tenant not found" };

    const records = await CustomerReplacement.find({
      tenantId,
      status: { $in: ["pending_dealer", "arrived_call_client"] },
    })
      .sort({ expectedDate: 1 })
      .lean();

    const formatted: import("@/types/dashboard").DashboardCustomerReplacement[] = records.map((r: any) => ({
      id: r._id.toString(),
      orderId: r.orderId.toString(),
      orderNumber: r.orderNumber,
      customerId: r.customerId ? r.customerId.toString() : undefined,
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      productId: r.productId.toString(),
      productName: r.productName,
      totalQuantity: r.totalQuantity,
      handedQuantity: r.handedQuantity,
      pendingQuantity: r.pendingQuantity,
      expectedDate: new Date(r.expectedDate).toISOString(),
      status: r.status,
      notes: r.notes,
      recordedBy: r.recordedBy,
      completedAt: r.completedAt ? new Date(r.completedAt).toISOString() : undefined,
      createdAt: new Date(r.createdAt).toISOString(),
      updatedAt: new Date(r.updatedAt).toISOString(),
    }));

    return { success: true, replacements: formatted };
  } catch (error: any) {
    console.error("Failed to fetch customer replacements:", error);
    return { success: false, error: "An unexpected error occurred. Please try again." };
  }
}

export async function getSupplierPendingReplacementsAction(
  supplierId?: string,
  supplierName?: string
): Promise<{
  success: boolean;
  pendingReplacements?: Array<{
    poId: string;
    purchaseOrderNumber: string;
    productId: string;
    productName: string;
    quantity: number;
    purchaseCost: number;
    returnedAt: string;
  }>;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "No tenant" };

    const orConditions: any[] = [];
    if (supplierId && Types.ObjectId.isValid(supplierId)) {
      orConditions.push({ supplierId: new Types.ObjectId(supplierId) });
    }
    if (supplierName && supplierName.trim()) {
      orConditions.push({
        "supplierSnapshot.name": {
          $regex: `^${supplierName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          $options: "i",
        },
      });
    }

    if (orConditions.length === 0) {
      return { success: true, pendingReplacements: [] };
    }

    const pos = await PurchaseOrder.find({
      tenantId: new Types.ObjectId(tenantId),
      $or: orConditions,
      "returns.refundMode": "replacement_pending",
      "returns.replacementStatus": "pending",
    }).lean();

    const pendingList: any[] = [];
    for (const po of pos) {
      if (!po.returns) continue;
      for (const ret of po.returns) {
        if (ret.refundMode === "replacement_pending" && ret.replacementStatus === "pending") {
          pendingList.push({
            poId: po._id.toString(),
            purchaseOrderNumber: po.purchaseOrderNumber,
            productId: ret.productId?.toString() || "",
            productName: ret.productName,
            quantity: ret.quantity,
            purchaseCost: ret.unitCost || 0,
            returnedAt: ret.returnedAt ? new Date(ret.returnedAt).toISOString() : new Date().toISOString(),
          });
        }
      }
    }

    return { success: true, pendingReplacements: pendingList };
  } catch (error: any) {
    console.error("Failed to fetch pending replacements for supplier:", error);
    return { success: false, error: "An unexpected error occurred. Please try again." };
  }
}

export async function getProductByIdAction(productId: string): Promise<{
  success: boolean;
  product?: DashboardProduct;
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized" };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "No tenant" };

    if (!Types.ObjectId.isValid(productId)) {
      return { success: false, error: "Invalid product identifier" };
    }
    const p = await Product.findOne({ _id: new Types.ObjectId(productId), tenantId }).lean();
    if (!p) return { success: false, error: "Product not found" };

    const { stock: stockVal, inUse: inUseVal } = resolveProductStock(p);

    return {
      success: true,
      product: {
        id: p._id.toString(),
        name: p.name,
        category: p.category,
        stock: stockVal,
        inUse: inUseVal,
        sell: stockVal,
        use: inUseVal,
        defectiveStock: p.defectiveStock || 0,
        price: p.expectedSellPrice,
        purchaseCost: p.purchaseCost,
        lowStockThreshold: p.lowStockThreshold,
        description: p.description,
        barcode: p.barcode,
        hsnCode: p.hsnCode || undefined,
        expiryDate: p.expiryDate ? new Date(p.expiryDate).toISOString() : undefined,
        expiryNotifiedAt: p.expiryNotifiedAt ? new Date(p.expiryNotifiedAt).toISOString() : undefined,
        isActive: p.isActive,
      },
    };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

export async function getProductBatchesForReturnAction(
  productId?: string,
  productName?: string,
): Promise<{
  success: boolean;
  product?: DashboardProduct;
  batches: DashboardProduct[];
  error?: string;
}> {
  try {
    const session = await auth();
    const roleSession = await getRoleSession();
    const userRole = roleSession.role;
    if (!session?.user) return { success: false, error: "Unauthorized", batches: [] };
    const tenantId = await resolveTenantId(session);
    if (!tenantId) return { success: false, error: "No tenant", batches: [] };

    await connectToDatabase();

    let productDoc: any = null;
    if (productId && Types.ObjectId.isValid(productId)) {
      productDoc = await Product.findOne({ _id: new Types.ObjectId(productId), tenantId }).lean();
    }

    if (!productDoc && productName) {
      productDoc = await Product.findOne({
        tenantId,
        name: new RegExp(`^${productName.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"),
      }).lean();
    }

    const nameToClean = productDoc?.name || productName || "";
    // ponytail: Strips suffix notation to discover all sibling batches under the same product line. Upgrade path: query by masterProductId.
    const cleanBase = nameToClean
      .replace(/\s*\((Old|New|Batch[^\)]*)\)$/i, "")
      .trim();

    let batches: DashboardProduct[] = [];
    if (cleanBase) {
      const escapedBase = cleanBase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const batchDocs = await Product.find({
        tenantId,
        isActive: true,
        name: new RegExp(`^${escapedBase}(\\s*\\((Old|New|Batch[^\)]*)\\))?$`, "i"),
      }).lean();

      batches = batchDocs.map((p) => {
        const { stock: stockVal, inUse: inUseVal } = resolveProductStock(p);
        return {
          id: p._id.toString(),
          name: p.name,
          category: p.category,
          stock: stockVal,
          inUse: inUseVal,
          sell: stockVal,
          use: inUseVal,
          defectiveStock: p.defectiveStock || 0,
          price: p.expectedSellPrice,
          purchaseCost: p.purchaseCost,
          lowStockThreshold: p.lowStockThreshold,
          description: p.description,
          barcode: p.barcode,
          isActive: p.isActive,
        };
      });
    }

    const mappedProduct: DashboardProduct | undefined = productDoc
      ? (() => {
        const { stock: stockVal, inUse: inUseVal } = resolveProductStock(productDoc);
        return {
          id: productDoc._id.toString(),
          name: productDoc.name,
          category: productDoc.category,
          stock: stockVal,
          inUse: inUseVal,
          sell: stockVal,
          use: inUseVal,
          defectiveStock: productDoc.defectiveStock || 0,
          price: productDoc.expectedSellPrice,
          purchaseCost: productDoc.purchaseCost,
          lowStockThreshold: productDoc.lowStockThreshold,
          description: productDoc.description,
          barcode: productDoc.barcode,
          isActive: productDoc.isActive,
        };
      })()
      : undefined;

    return {
      success: true,
      product: mappedProduct,
      batches,
    };
  } catch (err: any) {
    console.error("Failed to fetch product batches for return:", err);
    return { success: false, error: err.message, batches: [] };
  }
}

/**
 * Triggers an immediate expiry reminder digest email for the authenticated shop.
 * Reuses the exact same shared logic used by the daily cron job.
 */
export async function sendShopExpiryDigestAction(options?: {
  force?: boolean;
}): Promise<{
  success: boolean;
  itemsFound: number;
  emailSent: boolean;
  recipientEmail?: string;
  message?: string;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) {
      return { success: false, itemsFound: 0, emailSent: false, error: "Unauthorized session" };
    }
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, itemsFound: 0, emailSent: false, error: "Tenant not found for session" };
    }

    const { sendExpiryDigest } = await import("@/lib/services/expiry-reminder-service");
    const result = await sendExpiryDigest(tenantId, {
      force: options?.force ?? true, // Manual button click forces email even if previously notified
    });

    revalidatePath("/dashboard");
    return result;
  } catch (err: any) {
    console.error("Failed to execute shop expiry digest action:", err);
    return {
      success: false,
      itemsFound: 0,
      emailSent: false,
      error: err.message || "Failed to dispatch expiry digest",
    };
  }
}

/**
 * Fetches all advance bookings for a given month and year in IST (Asia/Kolkata).
 * Excludes cancelled orders (cancelled_refunded, cancelled_converted).
 * Returns non-cancelled orders scheduled within that calendar month.
 */
export async function getAdvanceBookingsForMonthAction(year: number, month: number): Promise<{
  success: boolean;
  orders: DashboardOrder[];
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) {
      return { success: false, orders: [], error: "Unauthorized" };
    }
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, orders: [], error: "Tenant not found for session" };
    }

    await connectToDatabase();

    // In IST (UTC+5:30):
    // Construct exact start of month: YYYY-MM-01T00:00:00+05:30 -> UTC
    // Construct end of month: next month 1st 00:00:00+05:30 -> UTC
    const startStr = `${year}-${String(month).padStart(2, "0")}-01T00:00:00+05:30`;
    const startDate = new Date(startStr);

    let nextYear = year;
    let nextMonth = month + 1;
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    const endStr = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+05:30`;
    const endDate = new Date(endStr);

    const nowFormatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
    });
    const [nowY, nowM] = nowFormatter.format(new Date()).split("-").map(Number);
    const isCurrentMonth = year === nowY && month === nowM;

    // Query non-cancelled, non-debt orders that have scheduledFor within this date range.
    // When viewing the current month, also include past uncompleted advance bookings so they can be actioned.
    const dateQuery = isCurrentMonth
      ? {
          $or: [
            {
              status: {
                $in: [
                  "advance_paid",
                  "replacement",
                  "replacement_pending",
                  "replacement_completed",
                  "completed",
                  "fulfilled",
                ],
              },
              scheduledFor: { $gte: startDate, $lt: endDate },
            },
            {
              status: {
                $in: [
                  "advance_paid",
                  "replacement",
                  "replacement_pending",
                ],
              },
              scheduledFor: { $lt: startDate },
            },
          ],
        }
      : {
          status: {
            $in: [
              "advance_paid",
              "replacement",
              "replacement_pending",
              "replacement_completed",
              "completed",
              "fulfilled",
            ],
          },
          scheduledFor: { $gte: startDate, $lt: endDate },
        };

    const orders = await Order.find({
      tenantId,
      isDeleted: { $ne: true },
      ...dateQuery,
    } as any)
      .sort({ scheduledFor: 1, scheduledTime: 1 })
      .lean();

    const advanceOrders = orders.filter((order: any) => {
      // Exclude pure debt collection orders (pay later orders created with pending balance)
      if (order.status === "created") return false;
      const isDueDebt =
        (order.amountPending || 0) > 0 &&
        order.status !== "advance_paid";
      if (isDueDebt) return false;
      return true;
    });

    const mappedOrders: DashboardOrder[] = advanceOrders.map((order: any) => ({
      id: String(order.orderNumber),
      customer: order.customerSnapshot?.name || "Walk-in Guest",
      type: (order.orderType as OrderType) || "service_booking",
      amount: order.totalAmount,
      paid: order.amountPaid,
      status: order.status,
      time: formatOrderTime(order.orderDate || order.createdAt),
      orderDate: (order.orderDate || order.createdAt)
        ? new Date(order.orderDate || order.createdAt).toISOString()
        : undefined,
      itemsSummary: (order.lineItems || []).map((li: any) => li.name).join(", "),
      lineItems: resolveOrderLineItems(order.lineItems, order.returns),
      payments: (order.payments || []).map((p: any) => ({
        amount: p.amount,
        mode: p.mode || p.paymentMode || "cash",
        recordedAt: p.recordedAt
          ? new Date(p.recordedAt).toISOString()
          : new Date().toISOString(),
        recordedBy: p.recordedBy,
        type: p.type || undefined,
      })),
      refundAmount: order.refundDetails?.refundAmount,
      refundMode: order.refundDetails?.refundMode,
      refundReason: order.refundDetails?.refundReason,
      refundedAt: order.refundDetails?.refundedAt
        ? new Date(order.refundDetails.refundedAt).toISOString()
        : undefined,
      scheduledFor: order.scheduledFor
        ? new Date(order.scheduledFor).toISOString()
        : undefined,
      scheduledTime: order.scheduledTime || order.appointmentTime || undefined,
      notes: order.notes,
      customerPhone: order.customerSnapshot?.phone || undefined,
      createdAt: order.createdAt
        ? new Date(order.createdAt).toISOString()
        : undefined,
      returns: (order.returns || []).map((ret: any) => ({
        returnNumber: ret.returnNumber,
        lineItemId: ret.lineItemId ? ret.lineItemId.toString() : undefined,
        lineItemIndex: ret.lineItemIndex,
        productId: ret.productId ? ret.productId.toString() : undefined,
        productName: ret.productName,
        quantity: ret.quantity,
        unitPrice: ret.unitPrice,
        refundAmount: ret.refundAmount,
        dueDeduction: ret.dueDeduction,
        cashRefund: ret.cashRefund,
        returnCondition: ret.returnCondition,
        customerResolution: ret.customerResolution,
        refundMode: ret.refundMode,
        supplierClaim: ret.supplierClaim,
        notes: ret.notes,
        recordedBy: ret.recordedBy,
        returnedAt: ret.returnedAt ? new Date(ret.returnedAt).toISOString() : undefined,
      })),
      recordedBy: order.recordedBy,
    }));

    return {
      success: true,
      orders: mappedOrders,
    };
  } catch (err: any) {
    console.error("Failed to fetch advance bookings for month:", err);
    return {
      success: false,
      orders: [],
      error: err.message || "Failed to fetch advance bookings",
    };
  }
}

const billTokenOrderSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required"),
});

/**
 * Generates or retrieves the signed public digital bill token for a verified tenant order.
 */
export async function getOrderBillTokenAction(rawInput: unknown): Promise<{
  success: boolean;
  billToken?: string;
  error?: string;
}> {
  try {
    const session = await auth();
    if (!session?.user) {
      return { success: false, error: "Unauthorized session" };
    }
    await getRoleSession();

    const parsed = billTokenOrderSchema.safeParse(rawInput);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0].message };
    }

    await connectToDatabase();
    const tenantId = await resolveTenantId(session);
    if (!tenantId) {
      return { success: false, error: "Tenant not found for current session" };
    }

    const orderDoc = await Order.findOne({
      ...buildOrderLookupQuery(tenantId, parsed.data.orderId),
      isDeleted: { $ne: true },
    })
      .select("orderNumber")
      .lean();

    if (!orderDoc) {
      return { success: false, error: "Order not found" };
    }

    const token = await resolveOrderBillTokenIfEnabled(
      tenantId,
      orderDoc.orderNumber,
    );
    if (!token) {
      return {
        success: false,
        error: "Digital Client Bills & Google Reviews add-on is not enabled for this salon.",
      };
    }

    return { success: true, billToken: token };
  } catch (error) {
    console.error("Failed to generate bill token:", error);
    return { success: false, error: "Failed to generate bill link" };
  }
}




