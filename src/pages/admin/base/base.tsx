
import AdminNotificationBell from "@/components/admin/AdminNotificationBell";
import ProfileDropdown from "@/components/account/profiledropdown";

import {
  TransitMapCanvas,
  TransitMapPanel,
  TransitMapSearch,
  TransitMapStatus,
  useTransitMap,
} from "@/components/transit-map";

import { AppSidebar } from "@/components/sidebar";
import VehicleFilterBar from "@/components/map-layout/VehicleFilterBar";

interface BaseProps {
  currentUserId: string;
  onLogout: () => Promise<void>;
}

// ==================================================
// ADMIN LANDING
// ==================================================

export default function Base({
  currentUserId,
  onLogout,
}: BaseProps) {
  const map = useTransitMap(currentUserId);

  const refreshPage = () => {
    window.location.reload();
  };

  return (
    <main className="relative h-screen w-full overflow-hidden bg-white">
      {/* MAP */}
      <TransitMapCanvas map={map} />

      {/* LOCATION + TERMINAL STATUS */}
      <TransitMapStatus
        map={map}
        terminalStatusClassName="
          absolute bottom-5 left-[76px] z-[3000]
          max-w-sm rounded-xl bg-white px-4 py-3
          text-sm shadow-lg
          sm:left-[84px] lg:left-[274px]
        "
      />

      {/* SHARED SIDEBAR */}
      <AppSidebar
        currentUserId={currentUserId}
        isAdmin
        activeItem="Home"
        logoTitle="Refresh"
        onLogoClick={refreshPage}
      />

      {/* INDEPENDENT HEADER (same look as the user Home page) */}
      <header className="fixed top-0 left-[64px] right-0 z-[3000] flex min-h-[88px] w-auto items-center gap-2 px-2 py-4 sm:min-h-[104px] shadow-sm sm:left-[72px] sm:gap-4 sm:px-6 lg:left-[250px] lg:gap-5 lg:px-6">

        {/* SEARCH */}
        <TransitMapSearch
          map={map}
          className="relative h-[44px] min-w-[96px] max-w-[420px] flex-1 sm:h-[50px] sm:min-w-[220px]"
        />

        {/* VEHICLE FILTERS */}
        <VehicleFilterBar
          transportTypes={map.transportTypes}
          activeVehicleTypeId={map.activeTransportTypeId}
          onSelect={map.handleVehicleFilterSelect}
          onClear={map.clearVehicleFilter}
          disabled={map.transportTypesLoading}
        />

        {/* ADMIN NOTIFICATION + PROFILE */}
        <div className="relative ml-auto flex h-[55px] shrink-0 items-center gap-2 sm:gap-3">
          <AdminNotificationBell
            adminUserId={currentUserId}
            className="
              group relative flex h-[44px] w-[44px] shrink-0 items-center justify-center
              rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.15)]
              transition-all duration-200
              hover:scale-105 hover:bg-gray-100
              hover:shadow-[0_4px_12px_rgba(0,0,0,0.22)]
            "
          />

          <ProfileDropdown
            currentUserId={currentUserId}
            onLogout={onLogout}
          />
        </div>
      </header>

      {/* PLACE DETAILS + ACTIVE ROUTE + FARES */}
      <TransitMapPanel
        map={map}
        className="
          absolute left-[76px] top-[110px] z-[1500]
          max-h-[calc(100vh-130px)]
          w-[min(360px,calc(100vw-90px))] lg:w-[min(400px,calc(100vw-300px))]
          overflow-y-auto rounded-xl bg-white p-4
          shadow-lg
          sm:left-[84px] lg:left-[274px]
        "
      />
    </main>
  );
}
