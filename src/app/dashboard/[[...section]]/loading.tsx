import React from "react";
import { Skeleton, ListRowSkeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <div className="flex w-full min-h-screen bg-galla-paper text-galla-ink">
      {/* Desktop Sidebar Skeleton */}
      <aside className="hidden md:flex flex-col w-[233px] shrink-0 h-screen sticky top-0 bg-galla-surface border-r border-galla-sidebar-border py-6 px-3.5 justify-between">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <Skeleton className="h-8 w-8 rounded-[6px]" />
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
          </div>
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-2.5 px-2.5 py-2">
                <Skeleton className="h-4 w-4 rounded" />
                <Skeleton className="h-3.5 w-28" />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <Skeleton className="h-8 w-full rounded-[5px]" />
          <Skeleton className="h-8 w-full rounded-[5px]" />
        </div>
      </aside>

      {/* Main Content Canvas Skeleton */}
      <main className="flex-1 min-w-0 min-h-screen px-3 sm:px-6 md:px-8 lg:px-12 pt-3 sm:pt-5 lg:pt-6 pb-24 md:pb-6">
        <div className="w-full max-w-7xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-galla-line">
            <div className="space-y-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-7 w-64" />
              <Skeleton className="h-3.5 w-48" />
            </div>
            <div className="flex items-center gap-2">
              <Skeleton className="h-9 w-28 rounded-[5px]" />
              <Skeleton className="h-9 w-32 rounded-[5px]" />
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="bg-galla-surface border border-galla-line rounded-[6px] p-4 space-y-2.5"
              >
                <Skeleton className="h-3.5 w-24" />
                <Skeleton className="h-7 w-28" />
                <Skeleton className="h-3 w-20" />
              </div>
            ))}
          </div>

          {/* Primary Table / Card Area */}
          <div className="bg-galla-surface border border-galla-line rounded-[6px] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-galla-line bg-galla-paper/50 flex items-center justify-between">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-8 w-44 rounded-[5px]" />
            </div>
            <ListRowSkeleton rows={6} />
          </div>
        </div>
      </main>
    </div>
  );
}
