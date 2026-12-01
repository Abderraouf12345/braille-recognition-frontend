"use client";

import { Camera, Sun, Eye, BookOpen, X } from "lucide-react";

interface PhotoRequirementsBannerProps {
  onOpenGuide: () => void;
  onDismiss: () => void;
}

export default function PhotoRequirementsBanner({
  onOpenGuide,
  onDismiss,
}: PhotoRequirementsBannerProps) {
  return (
    <section
      aria-label="Image Upload Requirements"
      className="mb-4 bg-gray-900/90 border border-gray-800 rounded-2xl p-3 sm:p-3.5 shadow-lg shrink-0"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs sm:text-sm font-semibold text-white flex items-center gap-1.5">
            <Camera className="w-4 h-4 text-blue-400" />
            Photo &amp; Lighting Requirements
          </span>
          <span className="text-[10px] sm:text-[11px] px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/25 font-medium">
            Read before uploading
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenGuide}
            className="flex items-center gap-1 text-[11px] sm:text-xs text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/25 px-2.5 py-1 rounded-lg transition-colors"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Visual Guide</span>
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="text-gray-500 hover:text-gray-300 p-1 rounded-lg hover:bg-gray-800 transition-colors"
            title="Hide photo requirements (reopen anytime via Photo Guide)"
            aria-label="Hide photo requirements"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {/* 1. Supported Images */}
        <div className="bg-gray-950/70 border border-gray-800/80 rounded-xl p-2.5 sm:p-3 flex items-start gap-2.5">
          <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400 shrink-0 mt-0.5">
            <Camera className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gray-100">
              Real Photographs Only
            </p>
            <p className="text-[11px] text-gray-400 leading-snug mt-0.5">
              Upload a real camera photo of physical embossed Braille (
              <span className="text-gray-300">JPG, PNG, WebP, TIFF, BMP</span>). No
              screenshots or digital graphics.
            </p>
          </div>
        </div>

        {/* 2. Consistent Light Direction */}
        <div className="bg-gray-950/70 border border-gray-800/80 rounded-xl p-2.5 sm:p-3 flex items-start gap-2.5">
          <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 shrink-0 mt-0.5">
            <Sun className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gray-100">
              Consistent Light Direction
            </p>
            <p className="text-[11px] text-gray-400 leading-snug mt-0.5">
              Use <span className="text-amber-300 font-medium">one angled light source</span>{" "}
              across the entire page. Avoid direct camera flash, mixed ceiling lights, or
              cast shadows.
            </p>
          </div>
        </div>

        {/* 3. Why It Matters */}
        <div className="bg-gray-950/70 border border-gray-800/80 rounded-xl p-2.5 sm:p-3 flex items-start gap-2.5">
          <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 shrink-0 mt-0.5">
            <Eye className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gray-100">
              Why This Ensures Accuracy
            </p>
            <p className="text-[11px] text-gray-400 leading-snug mt-0.5">
              Braille dots match the paper color—our AI detects each dot&apos;s{" "}
              <span className="text-emerald-300 font-medium">highlight &amp; shadow</span>,
              and consistent lighting keeps dots sharp and readable.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
