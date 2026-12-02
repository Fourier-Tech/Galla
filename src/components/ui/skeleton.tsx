import React from "react";
import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-[4px] bg-galla-line/65", className)}
      aria-hidden="true"
    />
  );
}

export function ListRowSkeleton({
  rows = 5,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div className={cn("divide-y divide-galla-line", className)} aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-[21px] py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0 flex-1">
            <Skeleton className="h-4 w-16 shrink-0" />
            <div className="space-y-1.5 flex-1 max-w-xs">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-28 opacity-75" />
            </div>
          </div>
          <div className="hidden sm:flex items-center gap-6 shrink-0">
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="h-4 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MobileCardSkeleton({
  cards = 4,
  className,
}: {
  cards?: number;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2.5", className)} aria-hidden="true">
      {Array.from({ length: cards }).map((_, i) => (
        <div
          key={i}
          className="bg-galla-surface border border-galla-line rounded-[10px] p-3.5 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1.5 flex-1">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-24 opacity-75" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-galla-line/50">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-4 w-16" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableRowSkeleton({
  rows = 5,
  cols = 6,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <tr key={rowIdx} aria-hidden="true">
          {Array.from({ length: cols }).map((__, colIdx) => (
            <td key={colIdx} className="px-5 py-4">
              <Skeleton
                className={cn(
                  "h-4",
                  colIdx === 0 ? "w-36" : colIdx === cols - 1 ? "w-16 ml-auto" : "w-20"
                )}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
