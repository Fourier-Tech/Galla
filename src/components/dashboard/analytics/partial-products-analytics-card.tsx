"use client";

import React, { useState, useEffect } from "react";
import { Sparkles, Users, AlertCircle } from "lucide-react";
import { DashboardProduct } from "@/types/dashboard";
import { getProductUnitAnalyticsAction, getLiveProductsAction } from "@/app/dashboard/actions";

interface PartialProductsAnalyticsCardProps {
  products?: DashboardProduct[];
}

const EMPTY_PRODUCTS: DashboardProduct[] = [];

export function PartialProductsAnalyticsCard({ products: initialProducts = EMPTY_PRODUCTS }: PartialProductsAnalyticsCardProps) {
  const [products, setProducts] = useState<DashboardProduct[]>(initialProducts);
  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [analyticsData, setAnalyticsData] = useState<{
    count: number;
    avgCustomersPerUnit: number;
  } | null>(null);

  // Load products if not provided
  useEffect(() => {
    let isCancelled = false;
    if (initialProducts && initialProducts.length > 0) {
      setProducts(initialProducts);
      setSelectedProductId((prev) => prev || String(initialProducts[0].id));
    } else {
      getLiveProductsAction().then((res) => {
        if (isCancelled) return;
        if (res.success && res.products && res.products.length > 0) {
          setProducts(res.products);
          setSelectedProductId((prev) => prev || String(res.products![0].id));
        }
      });
    }
    return () => {
      isCancelled = true;
    };
  }, [initialProducts]);

  // Fetch unit analytics when selectedProductId changes
  useEffect(() => {
    if (!selectedProductId) return;

    let isCancelled = false;
    setIsLoading(true);

    getProductUnitAnalyticsAction({ productId: selectedProductId })
      .then((res) => {
        if (isCancelled) return;
        if (res.success) {
          setAnalyticsData({
            count: res.count ?? 0,
            avgCustomersPerUnit: res.avgCustomersPerUnit ?? 0,
          });
        }
      })
      .catch((err) => {
        console.error("Failed to load unit analytics:", err);
      })
      .finally(() => {
        if (!isCancelled) setIsLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [selectedProductId]);

  const selectedProduct = products.find((p) => String(p.id) === selectedProductId);

  return (
    <div className="bg-galla-surface border border-galla-line rounded-[8px] p-5 shadow-xs space-y-4">
      {/* Card Header & Product Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-galla-line/60">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-[6px] bg-purple-50 text-purple-700 border border-purple-200 flex items-center justify-center shrink-0">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-bold text-[15px] text-galla-ink">
              Partially Used Products Analytics
            </h3>
            <p className="text-[12px] text-galla-ink-soft">
              Average clients served across up to the last 10 finished units
            </p>
          </div>
        </div>

        {/* Product Dropdown */}
        <div className="w-full sm:w-64 shrink-0">
          <select
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            className="w-full bg-galla-paper/60 border border-galla-line rounded-[5px] px-3 py-1.5 text-[12.5px] font-medium text-galla-ink focus:outline-none focus:border-galla-teal cursor-pointer"
          >
            {products.map((p) => (
              <option key={String(p.id)} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Analytics Content */}
      {isLoading ? (
        <div className="space-y-4 animate-pulse" aria-hidden="true">
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-44 bg-galla-line/65 rounded" />
            <div className="h-5 w-32 bg-galla-line/55 rounded-full" />
          </div>
          <div className="p-4 rounded-[6px] bg-galla-paper/40 border border-galla-line space-y-2.5">
            <div className="h-3.5 w-36 bg-galla-line/65 rounded" />
            <div className="h-7 w-28 bg-galla-line/65 rounded" />
            <div className="h-3 w-72 max-w-full bg-galla-line/50 rounded" />
          </div>
        </div>
      ) : !analyticsData || analyticsData.count === 0 ? (
        <div className="py-10 text-center border border-dashed border-galla-line rounded-[6px] bg-galla-paper/30 space-y-2 p-4">
          <div className="w-10 h-10 rounded-full bg-galla-paper border border-galla-line flex items-center justify-center mx-auto text-galla-ink-soft">
            <AlertCircle className="h-5 w-5" />
          </div>
          <p className="font-medium text-[13px] text-galla-ink">
            No finished units recorded yet
          </p>
          <p className="text-[12px] text-galla-ink-soft max-w-sm mx-auto">
            Once units of {selectedProduct?.name || "this product"} are opened and marked empty after salon services, the average client count per unit will be displayed here.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Basis badge */}
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-galla-ink-soft">
              Product: <strong className="text-galla-ink font-semibold">{selectedProduct?.name}</strong>
            </span>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-800 border border-purple-200 shadow-2xs">
              Based on {analyticsData.count} finished {analyticsData.count === 1 ? "unit" : "units"}
            </span>
          </div>

          {/* Average Customers / Unit */}
          <div className="p-4 rounded-[6px] bg-galla-paper/40 border border-galla-line space-y-1">
            <div className="flex items-center justify-between text-galla-ink-soft text-[12px]">
              <span>Average Customers / Unit</span>
              <Users className="h-4 w-4 text-purple-600" />
            </div>
            <div className="text-[22px] font-bold text-galla-ink tabular-nums">
              {analyticsData.avgCustomersPerUnit}{" "}
              <span className="text-[13px] font-medium text-galla-ink-soft">
                clients / unit
              </span>
            </div>
            <p className="text-[11px] text-galla-ink-soft">
              Average number of salon clients served per container across the last {analyticsData.count} finished {analyticsData.count === 1 ? "unit" : "units"}.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
