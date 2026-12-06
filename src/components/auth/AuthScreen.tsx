import type { ReactNode } from "react";

import qrouteWhiteLogo from "@/assets/White Qroute Logo.png";

interface AuthScreenProps {
  title: string;
  message?: string;
  /** "loading" shows a spinner around the logo, "error" shows an alert. */
  variant?: "loading" | "error";
  children?: ReactNode;
}

/**
 * Shared, centered full-screen card used while the app is loading or
 * completing sign-in (including the Google popup window).
 */
export default function AuthScreen({
  title,
  message,
  variant = "loading",
  children,
}: AuthScreenProps) {
  const isError = variant === "error";

  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-b from-[#eaf5fb] to-white px-4 py-8">
      <div
        role={isError ? "alert" : "status"}
        aria-live={isError ? "assertive" : "polite"}
        className="w-full max-w-[400px] overflow-hidden rounded-2xl border border-gray-100 bg-white text-center shadow-[0_8px_30px_rgba(18,57,90,0.12)]"
      >
        {/* BRAND BANNER (same full logo as the expanded sidebar) */}
        <div className="flex items-center justify-center bg-[#12395A] px-8 py-6">
          <img
            src={qrouteWhiteLogo}
            alt="QRoute"
            className="h-[48px] w-auto object-contain"
          />
        </div>

        <div className="px-8 pb-10 pt-8">
          {/* SPINNER */}
          {!isError && (
            <div className="relative mx-auto h-[52px] w-[52px]" aria-hidden="true">
              <span className="absolute inset-0 rounded-full border-4 border-[#12395A]/10" />
              <span className="absolute inset-0 animate-spin rounded-full border-4 border-transparent border-t-[#12395A]" />
            </div>
          )}

          <h1
            className={`text-[22px] font-bold leading-tight ${
              isError ? "text-red-600" : "mt-6 text-[#12395A]"
            }`}
          >
            {title}
          </h1>

          {message && (
            <p
              className={`mt-3 text-sm leading-relaxed ${
                isError ? "text-red-600" : "text-gray-500"
              }`}
            >
              {message}
            </p>
          )}

          {/* BOUNCING DOTS */}
          {!isError && (
            <div className="mt-6 flex items-center justify-center gap-1.5" aria-hidden="true">
              <span className="h-2 w-2 animate-bounce rounded-full bg-[#12395A] [animation-delay:-0.3s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-[#12395A] [animation-delay:-0.15s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-[#12395A]" />
            </div>
          )}

          {children}
        </div>
      </div>
    </main>
  );
}
