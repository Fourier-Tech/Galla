import React from "react";
import { Skeleton, TableRowSkeleton } from "@/components/ui/skeleton";

export default function HqSalonsLoading() {
  return (
    <div className="p-6 md:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-28 rounded-[6px]" />
          <Skeleton className="h-9 w-36 rounded-[6px]" />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-9 w-72 rounded-[6px]" />
        <Skeleton className="h-9 w-64 rounded-[6px]" />
      </div>

      <div className="bg-galla-surface border border-galla-line rounded-[10px] overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-galla-line bg-galla-paper/60">
              {Array.from({ length: 6 }).map((_, i) => (
                <th key={i} className="px-5 py-3.5">
                  <Skeleton className="h-3.5 w-20" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-galla-line">
            <TableRowSkeleton rows={6} cols={6} />
          </tbody>
        </table>
      </div>
    </div>
  );
}
