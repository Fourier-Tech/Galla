export interface WorkspaceModules {
  shop: boolean;
  academy: boolean;
}

export type WorkspaceModuleMode = "shop" | "academy" | "both";

export const DIGITAL_BILLS_REVIEWS_KEY = "digital_bills_reviews";
export const WHATSAPP_OFFERS_KEY = "whatsapp_offers";

/**
 * Normalizes workspace modules with backwards-compatible defaults (`shop: true, academy: false`).
 * Client-safe mirror of `resolveTenantModules` in `tenant.model.ts`.
 */
export function normalizeWorkspaceModules(raw?: {
  shop?: boolean;
  academy?: boolean;
} | null): WorkspaceModules {
  if (!raw) return { shop: true, academy: false };
  const shop = raw.shop !== false;
  const academy = Boolean(raw.academy);
  if (!shop && !academy) return { shop: true, academy: false };
  return { shop, academy };
}

export function workspaceModulesToMode(raw?: {
  shop?: boolean;
  academy?: boolean;
} | null): WorkspaceModuleMode {
  const mods = normalizeWorkspaceModules(raw);
  if (mods.shop && mods.academy) return "both";
  if (mods.academy) return "academy";
  return "shop";
}

export function modeToWorkspaceModules(mode: WorkspaceModuleMode): WorkspaceModules {
  return {
    shop: mode === "shop" || mode === "both",
    academy: mode === "academy" || mode === "both",
  };
}

/**
 * Resolves which workspace modules an add-on feature supports.
 * Digital Client Bills & Google Reviews (`digital_bills_reviews`) is Shop-only;
 * WhatsApp API (`whatsapp_offers`) supports both Shop and Academy.
 */
export function resolveFeatureSupportedModules(feature: {
  key: string;
  supportedModules?: { shop?: boolean; academy?: boolean } | null;
}): WorkspaceModules {
  if (feature.key === DIGITAL_BILLS_REVIEWS_KEY) {
    return {
      shop: feature.supportedModules?.shop !== false,
      academy: false,
    };
  }
  if (!feature.supportedModules) {
    return { shop: true, academy: true };
  }
  const shop = feature.supportedModules.shop !== false;
  const academy = feature.supportedModules.academy !== false;
  if (!shop && !academy) return { shop: true, academy: true };
  return { shop, academy };
}

/**
 * Returns true if the feature is compatible with the selected workspace modules.
 * For example, a Shop-only feature (`{ shop: true, academy: false }`) is compatible
 * with Salon Shop Only and Shop + Academy, and blocked for Academy Only.
 */
export function isFeatureCompatibleWithModules(
  feature: {
    key: string;
    supportedModules?: { shop?: boolean; academy?: boolean } | null;
  },
  enabledModules?: { shop?: boolean; academy?: boolean } | null,
): boolean {
  const mods = normalizeWorkspaceModules(enabledModules);
  const supported = resolveFeatureSupportedModules(feature);
  return (mods.shop && supported.shop) || (mods.academy && supported.academy);
}

export function formatFeatureCompatibilityLabel(feature: {
  key: string;
  supportedModules?: { shop?: boolean; academy?: boolean } | null;
}): string {
  const supported = resolveFeatureSupportedModules(feature);
  if (supported.shop && supported.academy) return "Shop & Academy";
  if (supported.shop) return "Shop Only";
  return "Academy Only";
}

export function formatWorkspaceScopeLabel(enabledModules?: {
  shop?: boolean;
  academy?: boolean;
} | null): string {
  const mods = normalizeWorkspaceModules(enabledModules);
  if (mods.shop && mods.academy) return "Salon Shop + Galla Academy";
  if (mods.academy) return "Galla Academy Only";
  return "Salon Shop Only";
}

export function buildDefaultPlanInclusions(
  enabledModules?: { shop?: boolean; academy?: boolean } | null,
  bundledAddonNames: string[] = [],
): string {
  const mods = normalizeWorkspaceModules(enabledModules);
  const parts: string[] = [];
  if (mods.shop) {
    parts.push(
      "Salon Shop (Counter Billing, Orders & Advances, Packages, Split Inventory, Expenses, Customer Khata & Dual-PIN Access)",
    );
  }
  if (mods.academy) {
    parts.push(
      "Galla Academy (Courses, Non-Overlapping Batches, Student Fee Ledger & Receipts, Tutor Payouts & Isolated Academy P&L)",
    );
  }
  if (mods.shop && mods.academy) {
    parts.push("1-Click Workspace Switch & Cross-Shop Stock Transfers");
  }
  const cleanBundled = bundledAddonNames.map((n) => n.trim()).filter(Boolean);
  if (cleanBundled.length > 0) {
    parts.push(`Bundled Add-Ons: ${cleanBundled.join(", ")}`);
  }
  return parts.join(" · ");
}

