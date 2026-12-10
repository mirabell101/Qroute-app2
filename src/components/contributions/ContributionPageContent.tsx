
import { Plus } from "lucide-react";

import MapHeader from "@/components/map-layout/MapHeader";
import ProfileDropdown from "@/components/account/profiledropdown";
import { AppSidebar } from "@/components/sidebar";

import ContributionHistory from "@/components/contributions/ContributionHistory";

import type { MyContribution } from "@/lib/contributions";

interface ContributionPageContentProps {
  currentUserId: string;
  isAdmin: boolean;
  onLogout: () => void;
  onOpenModal: () => void;

  contributions: MyContribution[];
  loading: boolean;
  error: string;

  notificationProposalError: string;
  highlightedContributionKey: string | null;
}

export default function ContributionPageContent({
  currentUserId,
  isAdmin,
  onLogout,
  onOpenModal,
  contributions,
  loading,
  error,
  notificationProposalError,
  highlightedContributionKey,
}: ContributionPageContentProps) {
  return (
    <>
      <AppSidebar
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        activeItem="Your Contribution"
      />

      <MapHeader
        title="Your Contributions"
        description="Add terminals and stops, create routes, or propose changes to an existing approved route."
      >
        <div className="relative flex shrink-0 items-center justify-end gap-3">
          <ProfileDropdown
            currentUserId={currentUserId}
            onLogout={async () => {
              onLogout();
            }}
          />
        </div>
      </MapHeader>

      <section className="absolute inset-0 z-0 ml-[64px] overflow-y-auto pt-[10px] sm:ml-[72px] lg:ml-[250px]">
        <div className="mx-auto w-full max-w-[1050px] px-5 pb-12 pt-[105px]">
          {!isAdmin && (
            <button
              type="button"
              onClick={onOpenModal}
              className="group mt-7 flex w-full items-center gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4 text-left shadow-[0_2px_8px_rgba(0,0,0,0.10)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-gray-50 hover:shadow-[0_4px_12px_rgba(0,0,0,0.14)]"
            >
              <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-[#12395A] text-white transition-transform duration-200 group-hover:scale-105">
                <Plus size={21} strokeWidth={2.2} />
              </div>

              <div>
                <p className="text-[15px] font-semibold text-gray-900">
                  Add a contribution
                </p>

                <p className="mt-0.5 text-[13px] text-gray-500">
                  Add a terminal, create a new route, or propose changes to an existing route.
                </p>
              </div>
            </button>
          )}

          {notificationProposalError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              {notificationProposalError}
            </div>
          )}

          <ContributionHistory
            contributions={contributions}
            loading={loading}
            error={error}
            highlightedContributionKey={highlightedContributionKey}
          />
        </div>
      </section>
    </>
  );
}
