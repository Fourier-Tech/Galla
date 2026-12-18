"use client";

import React, { useState, useMemo } from "react";
import { Search, ChevronLeft, ChevronRight, AlertCircle, Phone, MessageSquare, Plus, Star, Megaphone } from "lucide-react";
import {
  DashboardCustomer,
  DashboardOrder,
  DashboardProduct,
  DashboardWhatsappOffersConfig,
} from "@/types/dashboard";
import { formatRupee, formatNoteDisplay, getWhatsAppUrl } from "@/lib/utils";
import { toggleCustomerFavoriteAction } from "@/app/dashboard/actions";
import { markLocalMutation } from "@/lib/realtime/mutation-guard";
import { CustomerDetailsView } from "@/components/dashboard/customer-details-view";
import { CustomerModal } from "@/components/dashboard/modals/customer-modal";
import { OfferBroadcastModal } from "@/components/dashboard/modals/offer-broadcast-modal";

interface CustomersTabProps {
  customers: DashboardCustomer[];
  orders?: DashboardOrder[];
  products?: DashboardProduct[];
  salonName?: string;
  isOwner?: boolean;
  whatsappOffersConfig?: DashboardWhatsappOffersConfig;
  onOpenSettle?: (order: DashboardOrder) => void;
  onOpenRefund?: (order: DashboardOrder) => void;
  onOpenReschedule?: (order: DashboardOrder) => void;
  onAddCustomer?: (customer: DashboardCustomer) => void;
  onUpdateCustomer?: (customer: DashboardCustomer) => void;
}

export function CustomersTab({
  customers,
  orders,
  products,
  salonName,
  isOwner = false,
  whatsappOffersConfig,
  onOpenSettle,
  onOpenRefund,
  onOpenReschedule,
  onAddCustomer,
  onUpdateCustomer,
}: CustomersTabProps) {
  const [selectedCustomer, setSelectedCustomer] = useState<DashboardCustomer | null>(null);
  const [customerToEdit, setCustomerToEdit] = useState<DashboardCustomer | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isOfferModalOpen, setIsOfferModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [customerFilter, setCustomerFilter] = useState<"all" | "favorites" | "dues">("all");
  const [togglingKey, setTogglingKey] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const formattedCustomers = useMemo(() => {
    return customers.map((c) => ({
      ...c,
      phone: c.phone || "",
      outstandingDue: typeof c.outstandingDue === "number" ? c.outstandingDue : 0,
      totalSpent: typeof c.totalSpent === "number" ? c.totalSpent : 0,
      isFavorite: Boolean(c.isFavorite),
    }));
  }, [customers]);

  const filterCounts = useMemo(() => {
    const favorites = formattedCustomers.filter((c) => c.isFavorite).length;
    const dues = formattedCustomers.filter((c) => (c.outstandingDue || 0) > 0).length;
    return {
      all: formattedCustomers.length,
      favorites,
      dues,
    };
  }, [formattedCustomers]);

  const filteredCustomers = useMemo(() => {
    const term = search.toLowerCase().trim();
    const statusFiltered = formattedCustomers.filter((c) => {
      if (customerFilter === "favorites") return Boolean(c.isFavorite);
      if (customerFilter === "dues") return (c.outstandingDue || 0) > 0;
      return true;
    });

    const baseList = !term
      ? statusFiltered
      : (() => {
          const termDigits = term.replace(/\D/g, "");
          return statusFiltered.filter((c) => {
            const nameMatch = c.name.toLowerCase().includes(term);
            const phoneMatch = c.phone.toLowerCase().includes(term);
            const digitMatch = termDigits.length > 0 && c.phone.replace(/\D/g, "").includes(termDigits);
            return nameMatch || phoneMatch || digitMatch;
          });
        })();

    return [...baseList].sort((a, b) => {
      const aDue = Boolean(a.outstandingDue && a.outstandingDue > 0);
      const bDue = Boolean(b.outstandingDue && b.outstandingDue > 0);

      // Prioritize customers with pending dues first
      if (aDue && !bDue) return -1;
      if (!aDue && bDue) return 1;

      // Then sort alphabetically A-Z / a-z
      const nameComp = (a.name || "").localeCompare(b.name || "", undefined, {
        sensitivity: "base",
        numeric: true,
      });
      if (nameComp !== 0) return nameComp;
      return (a.name || "").localeCompare(b.name || "");
    });
  }, [formattedCustomers, search, customerFilter]);

  const handleToggleFavorite = async (
    customer: DashboardCustomer,
    e?: React.MouseEvent,
  ) => {
    e?.stopPropagation();
    const rowKey = customer.id || customer.phone;
    if (!rowKey || togglingKey === rowKey) return;

    const nextFavorite = !customer.isFavorite;
    setTogglingKey(rowKey);
    markLocalMutation();

    // Optimistic update in list + detail view
    const optimisticCustomer = { ...customer, isFavorite: nextFavorite };
    onUpdateCustomer?.(optimisticCustomer);
    setSelectedCustomer((prev) =>
      prev && (prev.id === customer.id || prev.phone === customer.phone)
        ? { ...prev, isFavorite: nextFavorite }
        : prev,
    );

    try {
      const res = await toggleCustomerFavoriteAction({
        id: customer.id,
        phone: customer.phone,
        isFavorite: nextFavorite,
      });
      if (res.success && res.customer) {
        onUpdateCustomer?.(res.customer);
        setSelectedCustomer((prev) =>
          prev && (prev.id === res.customer!.id || prev.phone === res.customer!.phone)
            ? { ...prev, ...res.customer! }
            : prev,
        );
      } else {
        // Revert optimistic toggle if server rejected
        onUpdateCustomer?.(customer);
        setSelectedCustomer((prev) =>
          prev && (prev.id === customer.id || prev.phone === customer.phone)
            ? { ...prev, isFavorite: Boolean(customer.isFavorite) }
            : prev,
        );
      }
    } catch {
      onUpdateCustomer?.(customer);
      setSelectedCustomer((prev) =>
        prev && (prev.id === customer.id || prev.phone === customer.phone)
          ? { ...prev, isFavorite: Boolean(customer.isFavorite) }
          : prev,
      );
    } finally {
      setTogglingKey((current) => (current === rowKey ? null : current));
    }
  };

  const totalCount = filteredCustomers.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(page, totalPages);

  const paginatedCustomers = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCustomers.slice(start, start + pageSize);
  }, [filteredCustomers, currentPage, pageSize]);

  const customerModal = (
    <CustomerModal
      isOpen={isEditModalOpen}
      onClose={() => {
        setIsEditModalOpen(false);
        setCustomerToEdit(null);
      }}
      customerToEdit={customerToEdit}
      onSaveCustomer={(saved) => {
        if (customerToEdit) {
          setSelectedCustomer(saved);
          onUpdateCustomer?.(saved);
        } else {
          onAddCustomer?.(saved);
        }
      }}
    />
  );

  // Sub-view: Customer Detail View (same pattern as Orders & Bills in Inventory tab)
  if (selectedCustomer) {
    return (
      <>
        <CustomerDetailsView
          customer={selectedCustomer}
          onBack={() => setSelectedCustomer(null)}
          salonName={salonName}
          globalOrders={orders}
          products={products}
          onOpenSettle={onOpenSettle}
          onOpenRefund={onOpenRefund}
          onOpenReschedule={onOpenReschedule}
          onToggleFavorite={() => handleToggleFavorite(selectedCustomer)}
          isTogglingFavorite={Boolean(
            togglingKey && togglingKey === (selectedCustomer.id || selectedCustomer.phone),
          )}
          onOpenEditCustomer={(c) => {
            setCustomerToEdit(c);
            setIsEditModalOpen(true);
          }}
        />

        {customerModal}
      </>
    );
  }

  return (
    <>
    <div className="space-y-6 w-full animate-in fade-in duration-150">
      {/* Header with Search & Add */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-[24px] font-bold tracking-[-0.01em] text-galla-ink">
              Customer Directory
            </h2>
            <span className="text-[11px] font-sans font-medium px-2 py-0.5 rounded-[4px] bg-galla-paper border border-galla-line text-galla-ink-soft">
              {customers.length} clients
            </span>
          </div>
          <p className="font-sans text-[13px] text-galla-ink-soft mt-0.5">
            Client visit histories, loyalty metrics &amp; purchase insights &bull; Click any client to view all orders
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
          <div className="flex items-center gap-2 px-[13px] py-[8px] rounded-[5px] bg-galla-surface border border-galla-line w-full sm:w-64 focus-within:border-galla-teal focus-within:ring-1 focus-within:ring-galla-teal transition-all">
            <Search className="h-4 w-4 text-galla-ink-soft shrink-0" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by phone or name"
              className="w-full bg-transparent font-sans text-[13px] text-galla-ink placeholder:text-galla-ink-soft/50 outline-none"
            />
          </div>

          {isOwner && whatsappOffersConfig?.featureEnabled && (
            <button
              type="button"
              onClick={() => setIsOfferModalOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 bg-galla-surface hover:bg-galla-paper text-galla-teal border border-galla-teal/40 font-sans text-[14px] font-medium px-[13px] py-[8px] rounded-[5px] shadow-2xs transition-all cursor-pointer shrink-0"
            >
              <Megaphone className="h-4 w-4" />
              <span>Send Offer / Wish</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setCustomerToEdit(null);
              setIsEditModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 bg-galla-teal hover:opacity-95 text-white font-sans text-[14px] font-medium px-[13px] py-[8px] rounded-[5px] shadow-sm transition-all cursor-pointer shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Customer</span>
          </button>
        </div>
      </div>

      {/* Group Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {[
          { id: "all" as const, label: `All Customers (${filterCounts.all})` },
          { id: "favorites" as const, label: `Favourites (${filterCounts.favorites})`, hasStar: true },
          { id: "dues" as const, label: `With Dues (${filterCounts.dues})` },
        ].map((tab) => {
          const active = customerFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setCustomerFilter(tab.id);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] font-sans text-[13px] font-medium whitespace-nowrap border transition-all cursor-pointer shrink-0 ${
                active
                  ? "bg-galla-teal text-white border-galla-teal shadow-xs"
                  : "bg-galla-surface text-galla-ink-soft border-galla-line hover:text-galla-ink hover:bg-galla-paper"
              }`}
            >
              {tab.hasStar && (
                <Star
                  className={`h-3.5 w-3.5 ${
                    active ? "fill-white text-white" : "fill-amber-400 text-amber-500"
                  }`}
                />
              )}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Customer List Container */}
      <div className="lg:bg-galla-surface lg:border lg:border-galla-line lg:rounded-[8px] lg:shadow-2xs overflow-visible lg:overflow-hidden">
        {/* Desktop Customer Table Rows */}
        <div className="hidden lg:block divide-y divide-galla-line">
          {paginatedCustomers.map((customer) => {
            const initials = customer.name
              ? customer.name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()
              : "C";

            return (
              <div
                key={`d-${customer.phone}`}
                onClick={() => setSelectedCustomer(customer)}
                className="flex items-center justify-between px-[20px] py-[15px] hover:bg-galla-paper/40 transition-all cursor-pointer group select-none"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="h-10 w-10 rounded-full bg-galla-teal/10 border border-galla-teal/20 text-galla-teal font-bold text-[13px] flex items-center justify-center shrink-0 group-hover:bg-galla-teal group-hover:text-white transition-colors">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-sans font-semibold text-[15px] text-galla-ink group-hover:text-galla-teal transition-colors">
                        {customer.name}
                      </span>
                      {customer.outstandingDue && customer.outstandingDue > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-sans px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200">
                          <AlertCircle className="h-3 w-3" />
                          <span>Due: {formatRupee(customer.outstandingDue)}</span>
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 text-[12.5px] text-galla-ink-soft mt-0.5">
                      <span className="tabular-nums text-[13px]">{customer.phone}</span>
                      {customer.totalSpent && customer.totalSpent > 0 ? (
                        <>
                          <span>&bull;</span>
                          <span>
                            Spent: <strong className="text-galla-ink font-semibold">{formatRupee(customer.totalSpent)}</strong>
                          </span>
                        </>
                      ) : null}
                    </div>
                    {customer.notes && (
                      <div
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-950 font-sans text-[11.5px] mt-1 max-w-full shadow-2xs"
                        title={`Note: ${formatNoteDisplay(customer.notes)}`}
                      >
                        <span className="font-semibold not-italic text-[10px] bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded shrink-0">
                          Note
                        </span>
                        <span className="truncate font-medium">{formatNoteDisplay(customer.notes)}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 text-right shrink-0">
                  <div>
                    <div className="font-sans font-semibold text-[14px] text-galla-ink">
                      {customer.visits} {customer.visits === 1 ? "visit" : "visits"}
                    </div>
                    <div className="font-sans text-[12px] text-galla-ink-soft mt-0.5">
                      Last visit: {customer.lastVisit}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={togglingKey === (customer.id || customer.phone)}
                    onClick={(e) => handleToggleFavorite(customer, e)}
                    aria-label={
                      customer.isFavorite
                        ? `Remove ${customer.name} from favourites`
                        : `Add ${customer.name} to favourites`
                    }
                    title={
                      customer.isFavorite ? "Remove from favourites" : "Add to favourites"
                    }
                    className={`h-8 w-8 rounded-[6px] flex items-center justify-center border transition-all cursor-pointer disabled:opacity-50 ${
                      customer.isFavorite
                        ? "bg-amber-50 border-amber-300 text-amber-500 hover:bg-amber-100"
                        : "bg-galla-surface border-galla-line text-galla-ink-soft/60 hover:text-amber-500 hover:border-amber-300"
                    }`}
                  >
                    <Star
                      className={`h-4 w-4 ${customer.isFavorite ? "fill-amber-400 text-amber-500" : ""}`}
                    />
                  </button>
                  <ChevronRight className="h-4 w-4 text-galla-ink-soft/40 group-hover:text-galla-teal group-hover:translate-x-0.5 transition-all" />
                </div>
              </div>
            );
          })}
        </div>

        {/* Mobile Customer Cards Deck (Clean Elevated Cards) */}
        <div className="block lg:hidden space-y-3 p-1 pb-4">
          {paginatedCustomers.map((customer) => {
            const initials = customer.name
              ? customer.name
                  .split(" ")
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase()
              : "C";

            const cleanedPhone = customer.phone ? customer.phone.replace(/\D/g, "") : "";
            const blankWaUrl = getWhatsAppUrl(customer.phone);

            return (
              <div
                key={`m-${customer.phone}`}
                onClick={() => setSelectedCustomer(customer)}
                className="bg-galla-surface border border-galla-line/80 rounded-[12px] p-4 shadow-xs space-y-3 active:scale-[0.99] transition-all cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-full bg-galla-teal/10 border border-galla-teal/20 text-galla-teal font-bold text-[12px] flex items-center justify-center shrink-0">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-[15px] text-galla-ink leading-tight truncate">
                          {customer.name}
                        </span>
                        {customer.outstandingDue && customer.outstandingDue > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-sans px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200 shrink-0 font-medium">
                            <AlertCircle className="h-3 w-3" />
                            <span>Due: {formatRupee(customer.outstandingDue)}</span>
                          </span>
                        ) : null}
                      </div>
                      <div className="font-sans text-[12px] text-galla-ink-soft tabular-nums mt-0.5">
                        {customer.phone}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="font-sans font-semibold text-[12.5px] text-galla-ink block">
                      {customer.visits} {customer.visits === 1 ? "visit" : "visits"}
                    </span>
                    <span className="font-sans text-[11px] text-galla-ink-soft block mt-0.5">
                      {customer.lastVisit}
                    </span>
                  </div>
                </div>

                {customer.notes && (
                  <div
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-amber-50/90 border border-amber-200 text-amber-950 font-sans text-[11.5px] max-w-full shadow-2xs"
                    title={`Note: ${formatNoteDisplay(customer.notes)}`}
                  >
                    <span className="font-semibold not-italic text-[10px] bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded shrink-0">
                      Note
                    </span>
                    <span className="truncate font-medium">{formatNoteDisplay(customer.notes)}</span>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-galla-line/50">
                  <div className="text-[12px] font-sans text-galla-ink-soft">
                    {customer.totalSpent && customer.totalSpent > 0 ? (
                      <span>Spent: <strong className="text-galla-ink font-semibold">{formatRupee(customer.totalSpent)}</strong></span>
                    ) : (
                      <span>No spend recorded</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={togglingKey === (customer.id || customer.phone)}
                      onClick={(e) => handleToggleFavorite(customer, e)}
                      aria-label={
                        customer.isFavorite
                          ? `Remove ${customer.name} from favourites`
                          : `Add ${customer.name} to favourites`
                      }
                      title={
                        customer.isFavorite ? "Remove from favourites" : "Add to favourites"
                      }
                      className={`inline-flex items-center justify-center px-2 py-1.5 rounded-[5px] border transition-colors shadow-2xs active:scale-95 cursor-pointer disabled:opacity-50 ${
                        customer.isFavorite
                          ? "bg-amber-50 border-amber-300 text-amber-600 hover:bg-amber-100"
                          : "bg-galla-surface border-galla-line text-galla-ink-soft hover:text-amber-500"
                      }`}
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${customer.isFavorite ? "fill-amber-400 text-amber-500" : ""}`}
                      />
                    </button>
                    {cleanedPhone && (
                      <a
                        href={`tel:${cleanedPhone}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2.5 py-1.5 rounded-[5px] bg-galla-surface hover:bg-galla-paper border border-galla-line text-galla-ink transition-colors shadow-2xs active:scale-95"
                        title={`Call ${customer.name}`}
                      >
                        <Phone className="h-3.5 w-3.5 text-galla-teal" />
                        <span>Call</span>
                      </a>
                    )}
                    {blankWaUrl && (
                      <a
                        href={blankWaUrl}
                        onClick={(e) => e.stopPropagation()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11.5px] font-sans font-medium px-2.5 py-1.5 rounded-[5px] bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 transition-colors shadow-2xs active:scale-95"
                        title={`Message ${customer.name} on WhatsApp`}
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-emerald-700" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {filteredCustomers.length === 0 && (
          <div className="p-12 text-center font-sans text-[13px] text-galla-ink-soft">
            {customerFilter === "favorites"
              ? "No favourite customers yet. Click the star icon on any client to add them here."
              : "No customers match your search criteria."}
          </div>
        )}

        {/* Pagination Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 bg-galla-paper/50 border-t border-galla-line">
          <div className="font-sans text-[12.5px] text-galla-ink-soft">
            {totalCount > 0 ? (
              <>
                Showing <span className="font-medium text-galla-ink">{(currentPage - 1) * pageSize + 1}</span> to{" "}
                <span className="font-medium text-galla-ink">{Math.min(currentPage * pageSize, totalCount)}</span> of{" "}
                <span className="font-medium text-galla-ink">{totalCount}</span> customers
              </>
            ) : (
              "0 customers to display"
            )}
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={currentPage <= 1}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Load previous 20 customers"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            <div className="flex items-center px-2 font-sans text-[12px] text-galla-ink font-medium">
              Page {currentPage} of {totalPages}
            </div>

            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[12px] font-sans font-medium rounded-[5px] bg-galla-surface border border-galla-line text-galla-ink hover:bg-galla-paper transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs"
              title="Load next 20 customers"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
    {customerModal}
    <OfferBroadcastModal
      isOpen={isOfferModalOpen}
      onClose={() => setIsOfferModalOpen(false)}
      customers={customers}
      salonName={salonName}
      whatsappOffersConfig={whatsappOffersConfig}
    />
    </>
  );
}

