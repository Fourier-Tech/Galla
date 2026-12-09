"use client";

import React, { createContext, useContext } from "react";

export interface SalonMetaContextValue {
  salonName?: string;
  googleReviewUrl?: string;
  digitalBillsReviewsEnabled?: boolean;
}

const SalonMetaContext = createContext<SalonMetaContextValue>({});

export function SalonMetaProvider({
  value,
  children,
}: {
  value: SalonMetaContextValue;
  children: React.ReactNode;
}) {
  return (
    <SalonMetaContext.Provider value={value}>
      {children}
    </SalonMetaContext.Provider>
  );
}

export function useSalonMeta(): SalonMetaContextValue {
  return useContext(SalonMetaContext);
}
