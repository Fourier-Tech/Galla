import React from "react";
import { Skeleton, ListRowSkeleton } from "@/components/ui/skeleton";

export default function HqDashboardLoading() {
  return (
    <div className="p-8 space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-4 w-72" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="bg-galla-surface border border-galla-line rounded-[10px] p-4 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-7 w-7 rounded-[6px]" />
            </div>
            <Skeleton className="h-7 w-14" />
          </div>
        ))}
      </div>

      <div className="bg-galla-surface border border-galla-line rounded-[10px] overflow-hidden">
        <div className="px-5 py-4 border-b border-galla-line">
          <Skeleton className="h-4 w-44" />
        </div>
        <ListRowSkeleton rows={4} />
      </div>
    </div>
  );
}
