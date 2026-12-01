/**
 * Comprehensive verification suite for 24h Order Edit & Delete flows.
 * Runs pure logic assertions + live transactional DB tests against an isolated
 * ephemeral test Tenant in galla_dummy (never touches production or existing dev tenants).
 *
 * Usage:
 *   node --env-file=.env.local scripts/test-order-edit-delete.mjs
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

// Mutable session state for multi-tenant & role testing
const testAuthState = {
  tenantId: "",
  userId: "",
  role: "owner",
};

// Stub Next.js server boundaries in memory and transpile @/ TypeScript modules via Node CJS loader
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === "next/cache") {
    return { revalidatePath: () => {}, revalidateTag: () => {} };
  }
  if (request === "@/auth") {
    return {
      auth: async () => ({
        user: {
          id: testAuthState.userId,
          tenantId: testAuthState.tenantId,
          role: testAuthState.role,
          email: "test@galla.local",
        },
      }),
    };
  }
  if (request === "@/lib/auth/role-session") {
    return {
      getRoleSession: async () => ({
        role: testAuthState.role,
        tenantId: testAuthState.tenantId,
      }),
    };
  }
  if (request === "@/lib/realtime/pusher-server") {
    return { triggerTenantEvent: async () => {} };
  }
  return originalLoad.apply(this, arguments);
};

const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function patchedResolve(request, parent, isMain, options) {
  let target = request;
  if (target.startsWith("@/")) {
    target = path.join(ROOT_DIR, "src", target.slice(2));
  } else if (target.startsWith(".") && parent?.filename) {
    target = path.resolve(path.dirname(parent.filename), target);
  }
  if (target !== request || (!fs.existsSync(target) && (fs.existsSync(`${target}.ts`) || fs.existsSync(`${target}.tsx`)))) {
    for (const candidate of [target, `${target}.ts`, `${target}.tsx`, path.join(target, "index.ts")]) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
  }
  return originalResolveFilename.call(this, target, parent, isMain, options);
};

for (const ext of [".ts", ".tsx"]) {
  require.extensions[ext] = function compileTs(mod, filename) {
    const source = fs.readFileSync(filename, "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    return mod._compile(outputText, filename);
  };
}

// Load real app modules
const mongoose = require("mongoose");
const { connectToDatabase } = require("@/lib/db/mongodb");
const { Tenant } = require("@/lib/db/models/tenant.model");
const { Counter } = require("@/lib/db/models/counter.model");
const { Product } = require("@/lib/db/models/product.model");
const { ProductUnit } = require("@/lib/db/models/product-unit.model");
const { Service } = require("@/lib/db/models/service.model");
const { PackageTemplate } = require("@/lib/db/models/package-template.model");
const { Customer } = require("@/lib/db/models/customer.model");
const { Expense } = require("@/lib/db/models/expense.model");
const { Order } = require("@/lib/db/models/order.model");
const { AnalyticsRollup } = require("@/lib/db/models/analytics-rollup.model");
const { getOrSyncTodayRollup, syncRollupForPeriod } = require("@/lib/analytics/rollup-service");
const {
  canOrderBeModified24h,
  toLocalDateTimeInputString,
  formatDisplayNumber,
  getOrderSettledDuesAmount,
  getOrderRefundBreakdown,
  buildOrderBillBreakdown,
  computeOrderTodayPaid,
} = require("@/lib/utils");
const {
  editOrderSchema,
  deleteOrderSchema,
} = require("@/lib/validations/dashboard");
const {
  createOrderAction,
  editOrderAction,
  deleteOrderAction,
  refundOrderAction,
  completeOrderAction,
} = require("@/app/dashboard/actions");

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}`);
    console.error("     ", err?.stack || err);
  }
}

async function main() {
  // Verify safe database target
  assert.ok(
    process.env.MONGODB_URI && process.env.MONGODB_DB_NAME === "galla_dummy",
    `Refusing to run against non-dummy DB: ${process.env.MONGODB_DB_NAME}`,
  );

  console.log("=== Part 1: Pure Unit & Edge Guard Tests ===");

  await runTest("1.1 canOrderBeModified24h: fresh, boundary 23h59m, backdated allowed; 24h01s, deleted, refunded, returned blocked", () => {
    const now = Date.now();
    const fresh = new Date(now - 5 * 60 * 1000).toISOString();
    const justInside = new Date(now - (24 * 60 * 60 * 1000 - 1000)).toISOString();
    const justExpired = new Date(now - (24 * 60 * 60 * 1000 + 1000)).toISOString();

    assert.equal(canOrderBeModified24h({ createdAt: fresh, status: "completed" }, now).allowed, true);
    assert.equal(canOrderBeModified24h({ createdAt: justInside, status: "created" }, now).allowed, true);
    assert.equal(canOrderBeModified24h({ createdAt: justExpired, status: "completed" }, now).allowed, false);
    assert.equal(canOrderBeModified24h({ createdAt: fresh, isDeleted: true }, now).allowed, false);

    for (const st of ["cancelled_refunded", "cancelled_converted", "replacement", "replacement_pending", "replacement_completed"]) {
      assert.equal(canOrderBeModified24h({ createdAt: fresh, status: st }, now).allowed, false, `Status ${st} must be blocked`);
    }

    assert.equal(canOrderBeModified24h({ createdAt: fresh, status: "completed", returns: [{ returnNumber: "RET-1" }] }, now).allowed, false);
    assert.equal(
      canOrderBeModified24h({ createdAt: fresh, status: "completed", lineItems: [{ returnedQuantity: 1 }] }, now).allowed,
      false,
    );
  });

  await runTest("1.2 toLocalDateTimeInputString preserves local timestamp without UTC drift", () => {
    const sample = new Date(2026, 10, 30, 17, 45, 0);
    const str = toLocalDateTimeInputString(sample);
    assert.equal(str, "2026-11-30T17:45");
    assert.equal(new Date(str).getHours(), 17);
    assert.equal(new Date(str).getMinutes(), 45);
  });

  await runTest("1.3 Zod schemas reject empty lineItems, negative totals, and accept packageDetails/clearedDueOrderIds", () => {
    assert.equal(editOrderSchema.safeParse({
      orderId: "ORD-1",
      customerName: "Riya",
      totalAmount: 100,
      paidAmount: 100,
      lineItems: [],
    }).success, false);

    assert.equal(editOrderSchema.safeParse({
      orderId: "ORD-1",
      customerName: "Riya",
      totalAmount: -10,
      paidAmount: 0,
      lineItems: [{ itemId: "1", itemType: "product", name: "Gel", unitPrice: 10, quantity: 1, finalPrice: 10 }],
    }).success, false);

    assert.equal(editOrderSchema.safeParse({
      orderId: "ORD-1",
      customerName: "Riya",
      totalAmount: 500,
      paidAmount: 200,
      status: "created",
      clearedDueOrderIds: ["S-2612-0001"],
      lineItems: [{
        itemId: "pkg1",
        itemType: "package",
        name: "Bridal",
        unitPrice: 500,
        quantity: 1,
        finalPrice: 500,
        packageDetails: { templateId: "pkg1", isCustomized: false, components: [{ name: "Facial", staffName: "Asha" }] },
      }],
    }).success, true);

    assert.equal(deleteOrderSchema.safeParse({ orderId: "" }).success, false);
    assert.equal(deleteOrderSchema.safeParse({ orderId: "P-2612-0001" }).success, true);
  });

  await runTest("1.4 Settled previous dues are NOT counted as shop-retained cancellation charge/fee after refund", () => {
    const orderFromScreenshot = {
      status: "cancelled_refunded",
      paid: 50,
      refundAmount: 100,
      notes: "Includes previous dues: #P-2611-0015 (₹50)",
      payments: [
        { amount: 150, type: "full_payment" },
        { amount: -100, type: "refund" },
      ],
      returns: [{ cashRefund: 100, refundMode: "cash", customerResolution: "refund", refundAmount: 100 }],
    };

    assert.equal(getOrderSettledDuesAmount(orderFromScreenshot), 50);
    const breakdown = getOrderRefundBreakdown(orderFromScreenshot);
    assert.equal(breakdown.totalCollected, 150);
    assert.equal(breakdown.totalRefunded, 100);
    assert.equal(breakdown.settledDuesAmount, 50);
    assert.equal(breakdown.retainedAmount, 0, "Previous due settlement must NOT be treated as retained charge/fee");
    assert.equal(breakdown.isPartialRefund, false);

    // Real partial fee + settled due should retain only the actual fee portion
    const mixedOrder = {
      ...orderFromScreenshot,
      clearedDues: [{ id: "P-2611-0015", amount: 50 }],
      refundAmount: 80,
      returns: [{ cashRefund: 80, refundMode: "cash", customerResolution: "refund", refundAmount: 80 }],
    };
    const mixedBreakdown = getOrderRefundBreakdown(mixedOrder);
    assert.equal(mixedBreakdown.retainedAmount, 20);
    assert.equal(mixedBreakdown.isPartialRefund, true);
  });

  await runTest("1.5 buildOrderBillBreakdown eliminates duplicates and covers all bill variations", () => {
    const base = {
      subtotal: 0,
      discountAmount: 0,
      previousDuesAdded: 0,
      extraPaid: 0,
      originalBillAmount: 0,
      replacementUpgrade: 0,
      replacementDowngrade: 0,
      returnDeduction: 0,
      totalCollected: 0,
      netAmountPaid: 0,
      totalRefunded: 0,
      settledDuesTotal: 0,
      retainedByShop: 0,
      netBillAmount: 0,
      dueAmount: 0,
      isDue: false,
      isRefunded: false,
      isConverted: false,
    };

    // 1. Plain completed order: ₹100 appears once as highlight, no duplicate Subtotal/Paid
    const plain = buildOrderBillBreakdown({
      ...base,
      subtotal: 100,
      originalBillAmount: 100,
      totalCollected: 100,
      netAmountPaid: 100,
      netBillAmount: 100,
    });
    assert.equal(plain.rows.length, 0);
    assert.equal(plain.highlight.label, "Total Bill");
    assert.equal(plain.highlight.value, "₹100");
    assert.equal(plain.statusNote?.text, "Settled in full");

    // 2. P-2611-0016 refunded after returning item + previous dues settled
    const prevDueRefund = buildOrderBillBreakdown({
      ...base,
      subtotal: 100,
      previousDuesAdded: 50,
      originalBillAmount: 150,
      returnDeduction: 100,
      totalCollected: 150,
      totalRefunded: 100,
      settledDuesTotal: 50,
      retainedByShop: 0,
      netBillAmount: 50,
      isRefunded: true,
    });
    assert.deepEqual(
      prevDueRefund.rows.map((r) => [r.label, r.value]),
      [
        ["Items Subtotal", "₹100"],
        ["Previous Dues Added", "+₹50"],
        ["Total Bill", "₹150"],
        ["Returned & Refunded", "- ₹100"],
      ],
    );
    assert.equal(prevDueRefund.highlight.label, "Settled on Previous Dues");
    assert.equal(prevDueRefund.highlight.value, "₹50");

    // 3. Pure Pay Later (unpaid): single Balance Due figure
    const payLater = buildOrderBillBreakdown({
      ...base,
      subtotal: 500,
      originalBillAmount: 500,
      netBillAmount: 500,
      dueAmount: 500,
      isDue: true,
    });
    assert.equal(payLater.rows.length, 0);
    assert.equal(payLater.highlight.label, "Balance Due");
    assert.equal(payLater.highlight.value, "₹500");

    // 4. Partial paid + partial item return leaving balance due
    const partialReturnDue = buildOrderBillBreakdown({
      ...base,
      subtotal: 1000,
      originalBillAmount: 1000,
      returnDeduction: 300,
      totalCollected: 200,
      netAmountPaid: 200,
      netBillAmount: 700,
      dueAmount: 500,
      isDue: true,
    });
    assert.deepEqual(
      partialReturnDue.rows.map((r) => [r.label, r.value]),
      [
        ["Original Bill", "₹1,000"],
        ["Returned Items", "- ₹300"],
        ["Net Bill", "₹700"],
        ["Amount Paid", "- ₹200"],
      ],
    );
    assert.equal(partialReturnDue.highlight.label, "Balance Due");
    assert.equal(partialReturnDue.highlight.value, "₹500");

    // 5. Partial payment cancelled & partially refunded with retained fee
    const partialCancelFee = buildOrderBillBreakdown({
      ...base,
      subtotal: 500,
      originalBillAmount: 500,
      totalCollected: 200,
      totalRefunded: 150,
      retainedByShop: 50,
      isRefunded: true,
    });
    assert.deepEqual(
      partialCancelFee.rows.map((r) => [r.label, r.value]),
      [
        ["Total Bill", "₹500"],
        ["Amount Collected", "₹200"],
        ["Refund Issued", "- ₹150"],
      ],
    );
    assert.equal(partialCancelFee.highlight.label, "Retained Charge / Fee");
    assert.equal(partialCancelFee.highlight.value, "+₹50");
  });

  console.log("\n=== Part 2: Live Transactional DB Tests (galla_dummy, isolated test tenant) ===");
  await connectToDatabase();

  const suffix = Date.now().toString(36);
  const tenantA = await Tenant.create({
    name: `__Test Salon A ${suffix}`,
    slug: `test-salon-a-${suffix}`,
    status: "active",
    planType: "active",
  });
  const tenantB = await Tenant.create({
    name: `__Test Salon B ${suffix}`,
    slug: `test-salon-b-${suffix}`,
    status: "active",
    planType: "active",
  });

  testAuthState.tenantId = tenantA._id.toString();
  testAuthState.userId = new mongoose.Types.ObjectId().toString();
  testAuthState.role = "owner";

  try {
    // Seed reusable catalog items in Tenant A
    const retailProd = await Product.create({
      tenantId: tenantA._id,
      name: "Test Hair Serum",
      category: "Hair",
      purchaseCost: 400,
      expectedSellPrice: 800,
      stock: 10,
      inUseUnitsCount: 0,
    });

    const singleUseKit = await Product.create({
      tenantId: tenantA._id,
      name: "Test Facial Kit Single",
      category: "Skin",
      purchaseCost: 150,
      expectedSellPrice: 300,
      stock: 5,
      inUseUnitsCount: 0,
    });

    const dabbaProd = await Product.create({
      tenantId: tenantA._id,
      name: "Test Cream Tub",
      category: "Skin",
      purchaseCost: 600,
      expectedSellPrice: 0,
      stock: 2,
      inUseUnitsCount: 1,
    });

    const dabbaUnit1 = await ProductUnit.create({
      tenantId: tenantA._id,
      productId: dabbaProd._id,
      unitNumber: 1,
      status: "open",
      purchaseCost: 600,
      customerCount: 0,
      attributedRevenue: 0,
      attributedOneTimeCost: 0,
    });

    const dabbaService = await Service.create({
      tenantId: tenantA._id,
      name: "Test Cream Cleanup",
      category: "Skin",
      price: 500,
      products: [
        {
          productId: dabbaProd._id,
          name: dabbaProd.name,
          quantity: 1,
          unitCost: 0,
          usageType: "partial",
        },
      ],
    });

    const singleUseService = await Service.create({
      tenantId: tenantA._id,
      name: "Test Gold Facial",
      category: "Skin",
      price: 1500,
      products: [
        {
          productId: singleUseKit._id,
          name: singleUseKit.name,
          quantity: 1,
          unitCost: 150,
          usageType: "one_time",
        },
      ],
    });

    const pkgTemplate = await PackageTemplate.create({
      tenantId: tenantA._id,
      name: "Test Bridal Glow Pack",
      pricingType: "fixed",
      packagePrice: 900,
      services: [
        {
          serviceId: dabbaService._id,
          name: dabbaService.name,
          componentPrice: 900,
        },
      ],
      products: [],
    });

    await runTest("2.1 Basic Edit: remove mistaken product -> stock restored, paid auto-adjusted, NO negative refund entry", async () => {
      const createRes = await createOrderAction({
        customerName: "Ananya Verma",
        customerPhone: "9876543210",
        orderType: "Service booking",
        totalAmount: 2300,
        paidAmount: 2300,
        status: "completed",
        paymentMode: "upi",
        subtotal: 2300,
        lineItems: [
          {
            itemId: singleUseService._id.toString(),
            itemType: "service",
            name: singleUseService.name,
            unitPrice: 1500,
            quantity: 1,
            finalPrice: 1500,
          },
          {
            itemId: retailProd._id.toString(),
            itemType: "product",
            name: retailProd.name,
            unitPrice: 800,
            quantity: 1,
            finalPrice: 800,
          },
        ],
      });
      assert.equal(createRes.success, true, createRes.error);
      assert.equal((await Product.findById(retailProd._id)).stock, 9);
      assert.equal((await Product.findById(singleUseKit._id)).stock, 4);

      const orderId = createRes.order.id;
      const editRes = await editOrderAction({
        orderId,
        customerName: "Ananya Verma",
        customerPhone: "9876543210",
        totalAmount: 1500,
        paidAmount: 1500,
        status: "completed",
        paymentMode: "upi",
        subtotal: 1500,
        lineItems: [
          {
            itemId: singleUseService._id.toString(),
            itemType: "service",
            name: singleUseService.name,
            unitPrice: 1500,
            quantity: 1,
            finalPrice: 1500,
          },
        ],
      });
      assert.equal(editRes.success, true, editRes.error);
      assert.equal(editRes.order.amount, 1500);
      assert.equal(editRes.order.paid, 1500);
      assert.equal((await Product.findById(retailProd._id)).stock, 10, "Removed retail item must restock");
      assert.equal((await Product.findById(singleUseKit._id)).stock, 4, "Kept service product must stay at 4");

      const dbOrd = await Order.findOne({ tenantId: tenantA._id, orderNumber: orderId });
      assert.equal(dbOrd.payments.length, 1);
      assert.equal(dbOrd.payments[0].amount, 1500);
      assert.equal(dbOrd.payments.some((p) => p.amount < 0 || p.type === "refund"), false, "Must NEVER create negative refund entry");
      assert.equal(dbOrd.refundDetails?.refundAmount, undefined);
      assert.equal(dbOrd.editHistory.length, 1);
      assert.equal(dbOrd.editHistory[0].previousSnapshot.totalAmount, 2300);

      const cust = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98765 43210" });
      assert.equal(cust.stats.totalSpend, 1500);
      assert.equal(cust.stats.totalVisits, 1, "Editing must not increment visit count");

      // Cleanup via delete and verify singleUseKit & internal expense also revert
      const delRes = await deleteOrderAction({ orderId });
      assert.equal(delRes.success, true, delRes.error);
      assert.equal((await Product.findById(singleUseKit._id)).stock, 5, "Deleting service order must restore single-use kit stock");
      assert.equal(await Expense.countDocuments({ tenantId: tenantA._id }), 0, "Internal consumption Expense must be removed on delete");
      const custAfterDel = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98765 43210" });
      assert.equal(custAfterDel.stats.totalSpend, 0);
      assert.equal(custAfterDel.stats.totalVisits, 0);
    });

    await runTest("2.2 Basic Delete: hard delete leaves zero ghost cancelled_refunded docs for older app versions", async () => {
      const res = await createOrderAction({
        customerName: "Ghost Check",
        customerPhone: "9811111111",
        orderType: "Product sale",
        totalAmount: 1600,
        paidAmount: 1600,
        status: "completed",
        paymentMode: "cash",
        lineItems: [
          { itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 2, finalPrice: 1600 },
        ],
      });
      assert.equal(res.success, true);
      assert.equal((await Product.findById(retailProd._id)).stock, 8);

      const del = await deleteOrderAction({ orderId: res.order.id });
      assert.equal(del.success, true, del.error);
      // Query WITHOUT isDeleted filter (exact query older app versions run)
      const ghost = await Order.findOne({ tenantId: tenantA._id, orderNumber: res.order.id });
      assert.equal(ghost, null, "Deleted order document must be completely gone from MongoDB");
      assert.equal((await Product.findById(retailProd._id)).stock, 10);
    });

    await runTest("2.3 Back-dated entry stays editable/deletable for 24h; >24h createdAt strictly blocked", async () => {
      const backdated = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
      const createRes = await createOrderAction({
        customerName: "Backdated User",
        customerPhone: "9822222222",
        orderType: "Product sale",
        orderDate: backdated,
        totalAmount: 800,
        paidAmount: 800,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(createRes.success, true);

      const editRes = await editOrderAction({
        orderId: createRes.order.id,
        customerName: "Backdated Edited",
        customerPhone: "9822222222",
        orderDate: backdated,
        totalAmount: 850,
        paidAmount: 850,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 850, quantity: 1, finalPrice: 850 }],
      });
      assert.equal(editRes.success, true, "Backdated order created within 24h must edit cleanly");

      // Push createdAt past 24h directly on collection (since Mongoose timestamps keep createdAt immutable)
      await Order.collection.updateOne(
        { tenantId: tenantA._id, orderNumber: createRes.order.id },
        { $set: { createdAt: new Date(Date.now() - (24 * 60 * 60 * 1000 + 60_000)) } },
      );

      const expiredEdit = await editOrderAction({
        orderId: createRes.order.id,
        customerName: "Should Fail",
        customerPhone: "9822222222",
        totalAmount: 850,
        paidAmount: 850,
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 850, quantity: 1, finalPrice: 850 }],
      });
      assert.equal(expiredEdit.success, false);
      assert.match(expiredEdit.error, /24-hour/i);

      const expiredDel = await deleteOrderAction({ orderId: createRes.order.id });
      assert.equal(expiredDel.success, false);
      assert.match(expiredDel.error, /24-hour/i);
      assert.equal((await Product.findById(retailProd._id)).stock, 9, "Failed expiry must keep stock intact");
    });

    await runTest("2.4 Multi-use Dabba (ProductUnit) attribution works across Service AND Package edit & delete without double-count", async () => {
      // Package with partial dabba + per-service staff
      const pkgOrder = await createOrderAction({
        customerName: "Dabba Bride",
        customerPhone: "9833333333",
        orderType: "Package sale",
        totalAmount: 900,
        paidAmount: 900,
        status: "completed",
        paymentMode: "cash",
        lineItems: [
          {
            itemId: pkgTemplate._id.toString(),
            itemType: "package",
            name: pkgTemplate.name,
            unitPrice: 900,
            quantity: 1,
            finalPrice: 900,
            staffName: "Asha",
            packageDetails: {
              templateId: pkgTemplate._id.toString(),
              isCustomized: false,
              components: [{ serviceId: dabbaService._id.toString(), name: dabbaService.name, componentPrice: 900, staffName: "Asha" }],
            },
            selectedUnits: [{ productId: dabbaProd._id.toString(), productName: dabbaProd.name, unitNumber: 1, unitId: dabbaUnit1._id.toString(), staffName: "Asha" }],
          },
        ],
      });
      assert.equal(pkgOrder.success, true);
      let unitAfterCreate = await ProductUnit.findById(dabbaUnit1._id);
      assert.equal(unitAfterCreate.customerCount, 1);
      assert.equal(unitAfterCreate.attributedRevenue, 900);

      // Edit Package order: give 100 flat discount (net 800) and change address; preserve packageDetails
      const pkgEdit = await editOrderAction({
        orderId: pkgOrder.order.id,
        customerName: "Dabba Bride",
        customerPhone: "9833333333",
        customerAddress: "Adajan, Surat",
        totalAmount: 800,
        paidAmount: 800,
        status: "completed",
        paymentMode: "cash",
        subtotal: 900,
        discountType: "flat",
        discountValue: 100,
        discountAmount: 100,
        lineItems: [
          {
            itemId: pkgTemplate._id.toString(),
            itemType: "package",
            name: pkgTemplate.name,
            unitPrice: 900,
            quantity: 1,
            discount: 100,
            finalPrice: 800,
            staffName: "Asha",
            packageDetails: {
              templateId: pkgTemplate._id.toString(),
              isCustomized: false,
              components: [{ serviceId: dabbaService._id.toString(), name: dabbaService.name, componentPrice: 900, staffName: "Asha" }],
            },
            selectedUnits: [{ productId: dabbaProd._id.toString(), productName: dabbaProd.name, unitNumber: 1, unitId: dabbaUnit1._id.toString(), staffName: "Asha" }],
          },
        ],
      });
      assert.equal(pkgEdit.success, true, pkgEdit.error);
      const unitAfterEdit = await ProductUnit.findById(dabbaUnit1._id);
      assert.equal(unitAfterEdit.customerCount, 1, "Package dabba count must NOT double-count on edit");
      assert.equal(unitAfterEdit.attributedRevenue, 800, "Package dabba revenue must reflect new net ₹800");
      assert.equal(pkgEdit.order.lineItems[0].packageDetails?.components?.[0]?.staffName, "Asha", "Package component staff must survive edit");

      // Delete Package order -> Dabba must reset cleanly to 0 / 0
      const pkgDel = await deleteOrderAction({ orderId: pkgOrder.order.id });
      assert.equal(pkgDel.success, true, pkgDel.error);
      const unitAfterDel = await ProductUnit.findById(dabbaUnit1._id);
      assert.equal(unitAfterDel.customerCount, 0);
      assert.equal(unitAfterDel.attributedRevenue, 0);
    });

    await runTest("2.5 Pay-Later (status: created) edit preserves/deducts stock properly & aborts on over-sell", async () => {
      const baseStock = (await Product.findById(retailProd._id)).stock; // 9 currently
      const dueOrd = await createOrderAction({
        customerName: "Credit Buyer",
        customerPhone: "9844444444",
        orderType: "Product sale",
        totalAmount: 800,
        paidAmount: 200,
        status: "created",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(dueOrd.success, true);
      assert.equal((await Product.findById(retailProd._id)).stock, baseStock - 1);

      // Edit Pay-Later order: qty 1 -> 2, still Pay Later (paid 200, due 1400)
      const editDue = await editOrderAction({
        orderId: dueOrd.order.id,
        customerName: "Credit Buyer",
        customerPhone: "9844444444",
        totalAmount: 1600,
        paidAmount: 200,
        status: "created",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 2, finalPrice: 1600 }],
      });
      assert.equal(editDue.success, true, editDue.error);
      assert.equal(editDue.order.status, "created");
      assert.equal((await Product.findById(retailProd._id)).stock, baseStock - 2, "Pay-Later edit MUST deduct qty=2");

      // Edit attempting qty=99 as completed -> MUST abort transaction and keep qty=2 stock intact
      const overSell = await editOrderAction({
        orderId: dueOrd.order.id,
        customerName: "Credit Buyer",
        customerPhone: "9844444444",
        totalAmount: 99 * 800,
        paidAmount: 99 * 800,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 99, finalPrice: 99 * 800 }],
      });
      assert.equal(overSell.success, false);
      assert.equal((await Product.findById(retailProd._id)).stock, baseStock - 2, "Rolled-back transaction must NOT leak stock");

      await deleteOrderAction({ orderId: dueOrd.order.id });
      assert.equal((await Product.findById(retailProd._id)).stock, baseStock);
    });

    await runTest("2.6 Advance booking neither deducts stock nor attributes dabbas until edited to completed; delete keeps unit >= 0", async () => {
      const startStock = (await Product.findById(retailProd._id)).stock;
      const adv = await createOrderAction({
        customerName: "Future Bride",
        customerPhone: "9855555555",
        orderType: "Service booking",
        totalAmount: 1300,
        paidAmount: 300,
        status: "advance_paid",
        bookingDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        bookingTime: "11:00",
        paymentMode: "upi",
        lineItems: [
          {
            itemId: dabbaService._id.toString(),
            itemType: "service",
            name: dabbaService.name,
            unitPrice: 500,
            quantity: 1,
            finalPrice: 500,
            selectedUnits: [{ productId: dabbaProd._id.toString(), productName: dabbaProd.name, unitNumber: 1, unitId: dabbaUnit1._id.toString() }],
          },
          { itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 },
        ],
      });
      assert.equal(adv.success, true);
      assert.equal((await Product.findById(retailProd._id)).stock, startStock, "Advance booking holds zero stock");
      assert.equal((await ProductUnit.findById(dabbaUnit1._id)).customerCount, 0, "Advance booking attributes zero dabbas");

      // Edit advance amount 300 -> 500 while staying advance_paid
      const advEdit = await editOrderAction({
        orderId: adv.order.id,
        customerName: "Future Bride",
        customerPhone: "9855555555",
        totalAmount: 1300,
        paidAmount: 500,
        status: "advance_paid",
        bookingDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        paymentMode: "upi",
        lineItems: [
          {
            itemId: dabbaService._id.toString(),
            itemType: "service",
            name: dabbaService.name,
            unitPrice: 500,
            quantity: 1,
            finalPrice: 500,
            selectedUnits: [{ productId: dabbaProd._id.toString(), productName: dabbaProd.name, unitNumber: 1, unitId: dabbaUnit1._id.toString() }],
          },
          { itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 },
        ],
      });
      assert.equal(advEdit.success, true);
      assert.equal((await Product.findById(retailProd._id)).stock, startStock);
      assert.equal((await ProductUnit.findById(dabbaUnit1._id)).customerCount, 0);

      // Edit switching advance -> completed: deducts stock, attributes dabba, clears scheduledFor
      const compEdit = await editOrderAction({
        orderId: adv.order.id,
        customerName: "Future Bride",
        customerPhone: "9855555555",
        totalAmount: 1300,
        paidAmount: 1300,
        status: "completed",
        paymentMode: "upi",
        lineItems: [
          {
            itemId: dabbaService._id.toString(),
            itemType: "service",
            name: dabbaService.name,
            unitPrice: 500,
            quantity: 1,
            finalPrice: 500,
            selectedUnits: [{ productId: dabbaProd._id.toString(), productName: dabbaProd.name, unitNumber: 1, unitId: dabbaUnit1._id.toString() }],
          },
          { itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 },
        ],
      });
      assert.equal(compEdit.success, true);
      assert.equal(compEdit.order.scheduledFor, undefined);
      assert.equal((await Product.findById(retailProd._id)).stock, startStock - 1);
      assert.equal((await ProductUnit.findById(dabbaUnit1._id)).customerCount, 1);

      await deleteOrderAction({ orderId: adv.order.id });
      assert.equal((await Product.findById(retailProd._id)).stock, startStock);
      assert.equal((await ProductUnit.findById(dabbaUnit1._id)).customerCount, 0);
    });

    await runTest("2.7 Niche: Clearing old due O1 inside O2 -> re-editing O2 -> unchecking O1 -> re-clearing & deleting O2", async () => {
      const o1 = await createOrderAction({
        customerName: "Khata Client",
        customerPhone: "9866666666",
        orderType: "Service booking",
        totalAmount: 350,
        paidAmount: 50,
        status: "created",
        paymentMode: "cash",
        lineItems: [{ itemId: dabbaService._id.toString(), itemType: "service", name: dabbaService.name, unitPrice: 350, quantity: 1, finalPrice: 350 }],
      });
      assert.equal(o1.success, true);

      let cust = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98666 66666" });
      assert.equal(cust.stats.outstandingBalance, 300);

      // O2 clears O1's ₹300 due + ₹800 product = ₹1100
      const o2 = await createOrderAction({
        customerName: "Khata Client",
        customerPhone: "9866666666",
        orderType: "Product sale",
        totalAmount: 1100,
        paidAmount: 1100,
        status: "completed",
        paymentMode: "cash",
        clearedDueOrderIds: [o1.order.id],
        clearedDueAmount: 300,
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(o2.success, true);
      let dbO1 = await Order.findOne({ tenantId: tenantA._id, orderNumber: o1.order.id });
      let dbO2 = await Order.findOne({ tenantId: tenantA._id, orderNumber: o2.order.id });
      assert.equal(dbO1.status, "completed");
      assert.equal(dbO1.amountPaid, 350);
      assert.match(dbO2.notes, new RegExp(`Includes previous dues:.*${formatDisplayNumber(o1.order.id)}.*300`));
      cust = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98666 66666" });
      assert.equal(cust.stats.outstandingBalance, 0);

      // Edit O2: uncheck O1 (now O2 is only ₹800) -> O1 must revert to "created" (₹300 due)!
      const uncheckEdit = await editOrderAction({
        orderId: o2.order.id,
        customerName: "Khata Client",
        customerPhone: "9866666666",
        totalAmount: 800,
        paidAmount: 800,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(uncheckEdit.success, true, uncheckEdit.error);
      assert.deepEqual(uncheckEdit.revertedClearedOrderIds, [o1.order.id]);
      dbO1 = await Order.findOne({ tenantId: tenantA._id, orderNumber: o1.order.id });
      assert.equal(dbO1.status, "created");
      assert.equal(dbO1.amountPaid, 50);
      assert.equal(dbO1.amountPending, 300);
      cust = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98666 66666" });
      assert.equal(cust.stats.outstandingBalance, 300);

      // Re-check O1 via edit on O2, then delete O2 -> O1 must cleanly revert again!
      const recheckEdit = await editOrderAction({
        orderId: o2.order.id,
        customerName: "Khata Client",
        customerPhone: "9866666666",
        totalAmount: 1100,
        paidAmount: 1100,
        status: "completed",
        paymentMode: "cash",
        clearedDueOrderIds: [o1.order.id],
        clearedDueAmount: 300,
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(recheckEdit.success, true);
      assert.equal((await Order.findOne({ tenantId: tenantA._id, orderNumber: o1.order.id })).status, "completed");

      const delO2 = await deleteOrderAction({ orderId: o2.order.id });
      assert.equal(delO2.success, true);
      assert.deepEqual(delO2.revertedClearedOrderIds, [o1.order.id]);
      dbO1 = await Order.findOne({ tenantId: tenantA._id, orderNumber: o1.order.id });
      assert.equal(dbO1.status, "created");
      assert.equal(dbO1.amountPending, 300);
      cust = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98666 66666" });
      assert.equal(cust.stats.outstandingBalance, 300);
      assert.equal(cust.stats.totalSpend, 50);

      await deleteOrderAction({ orderId: o1.order.id });
    });

    await runTest("2.8 Niche: Changing Customer on Edit transfers visits/spend cleanly from Old Customer to New Customer", async () => {
      const ord = await createOrderAction({
        customerName: "Person One",
        customerPhone: "9877777771",
        orderType: "Product sale",
        totalAmount: 800,
        paidAmount: 800,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(ord.success, true);

      const editMove = await editOrderAction({
        orderId: ord.order.id,
        customerName: "Person Two",
        customerPhone: "9877777772",
        totalAmount: 800,
        paidAmount: 800,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(editMove.success, true);

      const c1 = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98777 77771" });
      const c2 = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98777 77772" });
      assert.equal(c1.stats.totalVisits, 0);
      assert.equal(c1.stats.totalSpend, 0);
      assert.equal(c2.stats.totalVisits, 1);
      assert.equal(c2.stats.totalSpend, 800);

      await deleteOrderAction({ orderId: ord.order.id });
    });

    await runTest("2.9 Niche: Refunded order blocks Edit, allows 24h Delete without double-restock/double-spend subtraction, and cleans up Refund Expense", async () => {
      const startStock = (await Product.findById(retailProd._id)).stock;
      const ord = await createOrderAction({
        customerName: "Refund Guard",
        customerPhone: "9888888888",
        orderType: "Product sale",
        totalAmount: 800,
        paidAmount: 800,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(ord.success, true);
      assert.equal((await Product.findById(retailProd._id)).stock, startStock - 1);

      const ref = await refundOrderAction({
        orderId: ord.order.id,
        refundAmount: 800,
        refundMode: "cash",
        refundReason: "Changed mind",
      });
      assert.equal(ref.success, true, ref.error);
      assert.equal((await Product.findById(retailProd._id)).stock, startStock);

      // Edit MUST stay blocked on refunded order
      const badEdit = await editOrderAction({
        orderId: ord.order.id,
        customerName: "Refund Guard",
        customerPhone: "9888888888",
        totalAmount: 800,
        paidAmount: 800,
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(badEdit.success, false);
      assert.match(badEdit.error, /refunded/i);

      // Delete within 24h MUST succeed cleanly
      const dbOrd = await Order.findOne({ tenantId: tenantA._id, orderNumber: ord.order.id });
      const delRes = await deleteOrderAction({ orderId: ord.order.id });
      assert.equal(delRes.success, true, delRes.error);
      assert.equal(delRes.deletedExpenseIds?.length, 1, "Refund expense should be deleted");
      assert.equal((await Product.findById(retailProd._id)).stock, startStock, "Must NEVER double-restock");
      assert.equal(await Expense.findOne({ tenantId: tenantA._id, linkedOrderId: dbOrd._id }), null);
      const custAfterDel = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98888 88888" });
      assert.equal(custAfterDel.stats.totalSpend, 0, "Customer spend must return cleanly to 0 without double-subtraction");
      assert.equal(custAfterDel.stats.totalVisits, 0);

      // Expired (>24h) refunded order MUST still block deletion
      const expiredOrd = await createOrderAction({
        customerName: "Refund Guard",
        customerPhone: "9888888888",
        orderType: "Product sale",
        totalAmount: 800,
        paidAmount: 800,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      await refundOrderAction({ orderId: expiredOrd.order.id, refundAmount: 800, refundMode: "cash" });
      await Order.collection.updateOne(
        { tenantId: tenantA._id, orderNumber: expiredOrd.order.id },
        { $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } },
      );
      const expiredDel = await deleteOrderAction({ orderId: expiredOrd.order.id });
      assert.equal(expiredDel.success, false);
      assert.match(expiredDel.error, /24-hour/i);
    });

    await runTest("2.10 Security: Cross-tenant isolation prevents Tenant B from editing or deleting Tenant A's order", async () => {
      const ordA = await createOrderAction({
        customerName: "Tenant A Owner",
        customerPhone: "9899999999",
        orderType: "Product sale",
        totalAmount: 800,
        paidAmount: 800,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, finalPrice: 800 }],
      });
      assert.equal(ordA.success, true);

      // Switch session to Tenant B
      testAuthState.tenantId = tenantB._id.toString();
      const crossEdit = await editOrderAction({
        orderId: ordA.order.id,
        customerName: "Hacker",
        customerPhone: "9899999999",
        totalAmount: 1,
        paidAmount: 1,
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 1, quantity: 1, finalPrice: 1 }],
      });
      assert.equal(crossEdit.success, false);
      assert.match(crossEdit.error, /not found/i);

      const crossDel = await deleteOrderAction({ orderId: ordA.order.id });
      assert.equal(crossDel.success, false);
      assert.match(crossDel.error, /not found/i);

      // Restore session to Tenant A and verify integrity
      testAuthState.tenantId = tenantA._id.toString();
      const intact = await Order.findOne({ tenantId: tenantA._id, orderNumber: ordA.order.id });
      assert.equal(intact.totalAmount, 800);
      await deleteOrderAction({ orderId: ordA.order.id });
    });

    await runTest("2.11 Niche: Item-type swap (Service -> Product), % discount, multi-payment consolidation, and stable orderNumber", async () => {
      const startStock = (await Product.findById(retailProd._id)).stock;
      const ord = await createOrderAction({
        customerName: "Swap Tester",
        customerPhone: "9800000001",
        orderType: "Service booking",
        totalAmount: 1000,
        paidAmount: 400,
        status: "created",
        paymentMode: "cash",
        lineItems: [{ itemId: dabbaService._id.toString(), itemType: "service", name: dabbaService.name, unitPrice: 1000, quantity: 1, finalPrice: 1000 }],
      });
      assert.equal(ord.success, true);

      // Simulate a second partial payment collected earlier in the day
      await Order.updateOne(
        { tenantId: tenantA._id, orderNumber: ord.order.id },
        {
          $set: { amountPaid: 700, amountPending: 300 },
          $push: { payments: { amount: 300, mode: "upi", recordedAt: new Date(), recordedBy: "owner", type: "partial_payment" } },
        },
      );

      // Edit: replace service with Product (800) with 10% discount -> ₹720 paid in full via card
      const swapped = await editOrderAction({
        orderId: ord.order.id,
        customerName: "Swap Tester",
        customerPhone: "9800000001",
        totalAmount: 720,
        paidAmount: 720,
        status: "completed",
        paymentMode: "card",
        subtotal: 800,
        discountType: "percentage",
        discountValue: 10,
        discountAmount: 80,
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 800, quantity: 1, discount: 80, finalPrice: 720 }],
      });
      assert.equal(swapped.success, true, swapped.error);
      assert.equal(swapped.order.id, ord.order.id, "Sequential orderNumber must stay stable across edits");
      assert.equal(swapped.order.type, "Product sale");
      assert.equal(swapped.order.discountType, "percentage");
      assert.equal(swapped.order.discountAmount, 80);
      assert.equal((await Product.findById(retailProd._id)).stock, startStock - 1);

      const dbOrd = await Order.findOne({ tenantId: tenantA._id, orderNumber: ord.order.id });
      assert.equal(dbOrd.orderType, "product_sale");
      assert.equal(dbOrd.payments.length, 1);
      assert.equal(dbOrd.payments[0].amount, 720);
      assert.equal(dbOrd.payments[0].mode, "card");

      await deleteOrderAction({ orderId: ord.order.id });
      assert.equal((await Product.findById(retailProd._id)).stock, startStock);
    });

    await runTest("2.12 Advance Booking defers unit/staff capture until completion; Pay Later service marks fulfilled without double-deduct", async () => {
      const startSingleStock = (await Product.findById(singleUseKit._id)).stock;
      const startUnitCount = (await ProductUnit.findById(dabbaUnit1._id)).customerCount;
      const startUnitRev = (await ProductUnit.findById(dabbaUnit1._id)).attributedRevenue;

      // 1) Pay Later service should immediately deduct stock & mark item.fulfilled = true
      const payLaterSvc = await createOrderAction({
        customerName: "PayLater Service Client",
        customerPhone: "9899990001",
        orderType: "Service booking",
        totalAmount: 1500,
        paidAmount: 0,
        status: "created",
        paymentMode: "cash",
        lineItems: [
          {
            itemId: singleUseService._id.toString(),
            itemType: "service",
            name: singleUseService.name,
            unitPrice: 1500,
            quantity: 1,
            finalPrice: 1500,
          },
        ],
      });
      assert.equal(payLaterSvc.success, true, payLaterSvc.error);
      assert.equal((await Product.findById(singleUseKit._id)).stock, startSingleStock - 1);
      const dbPayLater = await Order.findOne({ tenantId: tenantA._id, orderNumber: payLaterSvc.order.id });
      assert.equal(dbPayLater.lineItems[0].fulfilled, true, "Pay Later service already consumed stock -> fulfilled must be true");

      // Settling Pay Later bill must NOT double-deduct stock
      const settlePayLater = await completeOrderAction({
        orderId: payLaterSvc.order.id,
        remainingAmount: 1500,
        paymentMode: "cash",
      });
      assert.equal(settlePayLater.success, true, settlePayLater.error);
      assert.equal((await Product.findById(singleUseKit._id)).stock, startSingleStock - 1, "Must not double-deduct on Pay Later settlement");

      // 2) Advance Booking with Service + 2-Service Package created WITHOUT selectedUnits (only optional preferred staff)
      const advPkg2 = await PackageTemplate.create({
        tenantId: tenantA._id,
        name: "Test Dual Bridal Pack",
        pricingType: "fixed",
        packagePrice: 900,
        services: [
          { serviceId: dabbaService._id, name: dabbaService.name, componentPrice: 400 },
          { serviceId: singleUseService._id, name: singleUseService.name, componentPrice: 500 },
        ],
        products: [],
      });

      const advBooking = await createOrderAction({
        customerName: "Advance Bride",
        customerPhone: "9899990002",
        orderType: "Package sale",
        totalAmount: 1400,
        paidAmount: 300,
        status: "advance_paid",
        paymentMode: "upi",
        bookingDate: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        lineItems: [
          {
            itemId: dabbaService._id.toString(),
            itemType: "service",
            name: dabbaService.name,
            unitPrice: 500,
            quantity: 1,
            finalPrice: 500,
            staffName: "Preferred Priya",
          },
          {
            itemId: advPkg2._id.toString(),
            itemType: "package",
            name: advPkg2.name,
            unitPrice: 900,
            quantity: 1,
            finalPrice: 900,
            packageDetails: {
              isCustomized: false,
              components: [
                { serviceId: dabbaService._id.toString(), name: dabbaService.name, componentPrice: 400 },
                { serviceId: singleUseService._id.toString(), name: singleUseService.name, componentPrice: 500 },
              ],
            },
          },
        ],
      });
      assert.equal(advBooking.success, true, advBooking.error);

      // Nothing deducted or attributed yet on advance booking
      assert.equal((await ProductUnit.findById(dabbaUnit1._id)).customerCount, startUnitCount);
      assert.equal((await Product.findById(singleUseKit._id)).stock, startSingleStock - 1);

      // Complete Advance Booking with lineItemFulfillments covering Service + Package bundled services & units
      const completedAdv = await completeOrderAction({
        orderId: advBooking.order.id,
        remainingAmount: 1100,
        paymentMode: "cash",
        lineItemFulfillments: [
          {
            lineItemIndex: 0,
            staffName: "Priya",
            selectedUnits: [
              {
                productId: dabbaProd._id.toString(),
                productName: dabbaProd.name,
                unitNumber: 1,
                unitId: dabbaUnit1._id.toString(),
                staffName: "Priya",
              },
            ],
          },
          {
            lineItemIndex: 1,
            staffName: "Priya, Sneha",
            packageStaffAssignments: {
              [dabbaService._id.toString()]: "Priya",
              [singleUseService._id.toString()]: "Sneha",
            },
            selectedUnits: [
              {
                productId: dabbaProd._id.toString(),
                productName: dabbaProd.name,
                unitNumber: 1,
                unitId: dabbaUnit1._id.toString(),
                staffName: "Priya",
                serviceId: dabbaService._id.toString(),
                serviceName: dabbaService.name,
              },
            ],
          },
        ],
      });
      assert.equal(completedAdv.success, true, completedAdv.error);

      const dbCompleted = await Order.findOne({ tenantId: tenantA._id, orderNumber: advBooking.order.id });
      assert.equal(dbCompleted.lineItems[0].staffName, "Priya");
      assert.equal(dbCompleted.lineItems[0].selectedUnits.length, 1);
      assert.equal(dbCompleted.lineItems[1].packageDetails.components[0].staffName, "Priya");
      assert.equal(dbCompleted.lineItems[1].packageDetails.components[1].staffName, "Sneha");
      assert.equal(dbCompleted.lineItems[1].selectedUnits.length, 1);

      const unitAfterAdv = await ProductUnit.findById(dabbaUnit1._id);
      assert.equal(unitAfterAdv.customerCount, startUnitCount + 2, "Both service & package unit usage attributed on completion");
      assert.equal(unitAfterAdv.attributedRevenue, startUnitRev + 1400);
      assert.equal((await Product.findById(singleUseKit._id)).stock, startSingleStock - 2, "Package bundled one-time kit deducted on completion");

      // 3) Advance booking completed WITHOUT any staff/units (100% optional) succeeds cleanly
      const advOptional = await createOrderAction({
        customerName: "Minimal Guest",
        customerPhone: "9899990003",
        orderType: "Service booking",
        totalAmount: 500,
        paidAmount: 100,
        status: "advance_paid",
        paymentMode: "cash",
        bookingDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        lineItems: [
          {
            itemId: dabbaService._id.toString(),
            itemType: "service",
            name: dabbaService.name,
            unitPrice: 500,
            quantity: 1,
            finalPrice: 500,
          },
        ],
      });
      assert.equal(advOptional.success, true, advOptional.error);
      const completedOptional = await completeOrderAction({
        orderId: advOptional.order.id,
        remainingAmount: 400,
        paymentMode: "upi",
      });
      assert.equal(completedOptional.success, true, "Completing advance booking with no units/staff must succeed");

      // Restore Expense / Orders clean state via deleteOrderAction
      await deleteOrderAction({ orderId: payLaterSvc.order.id });
      await deleteOrderAction({ orderId: advBooking.order.id });
      await deleteOrderAction({ orderId: advOptional.order.id });
    });

    await runTest("2.13 Edit previous pending: only remaining due (not full total) is added on check and restored on uncheck without double-counting income", async () => {
      const revBefore = (await syncRollupForPeriod(tenantA._id, "daily", new Date()))?.metrics?.revenue?.total || 0;
      const custPhone = "9899991111";
      const prevOrder = await createOrderAction({
        customerName: "Partial Due Tester",
        customerPhone: custPhone,
        orderType: "Product sale",
        totalAmount: 200,
        paidAmount: 100,
        status: "created",
        paymentMode: "cash",
        lineItems: [{ itemId: retailProd._id.toString(), itemType: "product", name: retailProd.name, unitPrice: 200, quantity: 1, finalPrice: 200 }],
      });
      assert.equal(prevOrder.success, true, prevOrder.error);

      const secondOrder = await createOrderAction({
        customerName: "Partial Due Tester",
        customerPhone: custPhone,
        orderType: "Service booking",
        totalAmount: 350,
        paidAmount: 350,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: dabbaService._id.toString(), itemType: "service", name: dabbaService.name, unitPrice: 350, quantity: 1, finalPrice: 350 }],
      });
      assert.equal(secondOrder.success, true, secondOrder.error);
      const revAfterTwo = (await getOrSyncTodayRollup(tenantA._id))?.metrics?.revenue?.total || 0;
      assert.equal(revAfterTwo, revBefore + 450, "₹100 from prevOrder + ₹350 from secondOrder = +₹450");

      // Edit secondOrder to check prevOrder's ₹100 remaining due
      const editAddDue = await editOrderAction({
        orderId: secondOrder.order.id,
        customerName: "Partial Due Tester",
        customerPhone: custPhone,
        totalAmount: 450,
        paidAmount: 450,
        status: "completed",
        paymentMode: "cash",
        clearedDueOrderIds: [prevOrder.order.id],
        clearedDueAmount: 100,
        lineItems: [{ itemId: dabbaService._id.toString(), itemType: "service", name: dabbaService.name, unitPrice: 350, quantity: 1, finalPrice: 350 }],
      });
      assert.equal(editAddDue.success, true, editAddDue.error);
      assert.deepEqual(editAddDue.clearedDueOrderIds, [prevOrder.order.id]);
      const dbPrevCleared = await Order.findOne({ tenantId: tenantA._id, orderNumber: prevOrder.order.id });
      assert.equal(dbPrevCleared.amountPaid, 200);
      assert.equal(dbPrevCleared.status, "completed");
      assert.equal(computeOrderTodayPaid(dbPrevCleared), 100, "prevOrder todayPaid must remain ₹100 (excluding cross-order settlement)");

      const revAfterCheck = (await getOrSyncTodayRollup(tenantA._id))?.metrics?.revenue?.total || 0;
      assert.equal(revAfterCheck, revAfterTwo + 100, "Checking ₹100 previous due must increase Today's Income by +₹100 ONLY (not +₹200)");

      // Edit secondOrder to UNCHECK prevOrder's due
      const editUncheckDue = await editOrderAction({
        orderId: secondOrder.order.id,
        customerName: "Partial Due Tester",
        customerPhone: custPhone,
        totalAmount: 350,
        paidAmount: 350,
        status: "completed",
        paymentMode: "cash",
        lineItems: [{ itemId: dabbaService._id.toString(), itemType: "service", name: dabbaService.name, unitPrice: 350, quantity: 1, finalPrice: 350 }],
      });
      assert.equal(editUncheckDue.success, true, editUncheckDue.error);
      assert.deepEqual(editUncheckDue.revertedClearedOrderIds, [prevOrder.order.id]);
      const dbPrevReverted = await Order.findOne({ tenantId: tenantA._id, orderNumber: prevOrder.order.id });
      assert.equal(dbPrevReverted.amountPaid, 100, "Must revert only the ₹100 settled amount, leaving ₹100 still paid");
      assert.equal(dbPrevReverted.status, "created");

      const revAfterUncheck = (await getOrSyncTodayRollup(tenantA._id))?.metrics?.revenue?.total || 0;
      assert.equal(revAfterUncheck, revAfterTwo, "Unchecking ₹100 previous due must restore Today's Income cleanly");

      const dbCust = await Customer.findOne({ tenantId: tenantA._id, phone: "+91 98999 91111" });
      assert.equal(dbCust.stats.totalSpend, 450, "Customer spend = ₹100 from prevOrder + ₹350 from secondOrder");

      await deleteOrderAction({ orderId: secondOrder.order.id });
      await deleteOrderAction({ orderId: prevOrder.order.id });
    });
  } finally {
    // Full cleanup of ephemeral test tenants & all seeded records
    const tenantIds = [tenantA._id, tenantB._id];
    await Promise.all([
      Order.deleteMany({ tenantId: { $in: tenantIds } }),
      Product.deleteMany({ tenantId: { $in: tenantIds } }),
      ProductUnit.deleteMany({ tenantId: { $in: tenantIds } }),
      Service.deleteMany({ tenantId: { $in: tenantIds } }),
      PackageTemplate.deleteMany({ tenantId: { $in: tenantIds } }),
      Customer.deleteMany({ tenantId: { $in: tenantIds } }),
      Expense.deleteMany({ tenantId: { $in: tenantIds } }),
      AnalyticsRollup.deleteMany({ tenantId: { $in: tenantIds } }),
      Counter.deleteMany({ tenantId: { $in: tenantIds } }),
      Tenant.deleteMany({ _id: { $in: tenantIds } }),
    ]);
    await mongoose.disconnect();
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Fatal test runner error:", err);
  process.exit(1);
});
