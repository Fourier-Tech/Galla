import React from "react";

export default function AcademyLoading() {
  return (
    <div className="min-h-screen bg-galla-paper flex">
      <div className="hidden lg:block w-[233px] shrink-0 border-r border-galla-line bg-galla-surface p-6 space-y-4">
        <div className="h-9 w-36 rounded-lg bg-galla-paper animate-pulse" />
        <div className="space-y-2 pt-4">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div
              key={idx}
              className="h-9 w-full rounded-lg bg-galla-paper animate-pulse"
            />
          ))}
        </div>
      </div>
      <div className="flex-1 p-6 space-y-6">
        <div className="h-12 w-full rounded-2xl bg-galla-surface animate-pulse" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-2xl bg-galla-surface animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-galla-surface animate-pulse" />
      </div>
    </div>
  );
}
