import { MapPinned, Users } from "lucide-react";
import type { ReportTab } from "../../../pages/admin/reports/reportsModel";;

interface ReportsTabSwitcherProps {
  activeTab: ReportTab;
  communityPendingCount: number;
  mapPendingCount: number;
  disabled: boolean;
  onChange: (tab: ReportTab) => void;
}

export default function ReportsTabSwitcher({
  activeTab,
  communityPendingCount,
  mapPendingCount,
  disabled,
  onChange,
}: ReportsTabSwitcherProps) {
  return (
    <section className="mb-6 flex flex-wrap gap-2" aria-label="Report categories">
      <button
        type="button"
        aria-pressed={activeTab === "community"}
        disabled={disabled}
        onClick={() => onChange("community")}
        className={`inline-flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
          activeTab === "community"
            ? "border-[#102E4D] bg-[#102E4D] text-white"
            : "border-slate-200 bg-white text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
        }`}
      >
        <Users size={17} />
        Community Reports
        {communityPendingCount > 0 && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              activeTab === "community"
                ? "bg-white/20 text-white"
                : "bg-orange-100 text-orange-700"
            }`}
          >
            {communityPendingCount}
          </span>
        )}
      </button>

      <button
        type="button"
        aria-pressed={activeTab === "map"}
        disabled={disabled}
        onClick={() => onChange("map")}
        className={`inline-flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
          activeTab === "map"
            ? "border-[#102E4D] bg-[#102E4D] text-white"
            : "border-slate-200 bg-white text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
        }`}
      >
        <MapPinned size={17} />
        Map Reports
        {mapPendingCount > 0 && (
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              activeTab === "map"
                ? "bg-white/20 text-white"
                : "bg-orange-100 text-orange-700"
            }`}
          >
            {mapPendingCount}
          </span>
        )}
      </button>
    </section>
  );
}
