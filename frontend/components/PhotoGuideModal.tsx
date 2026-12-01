"use client";

import { useEffect } from "react";
import { X, Camera, Sun, Eye, CheckCircle2, XCircle } from "lucide-react";

interface PhotoGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function PhotoGuideModal({ isOpen, onClose }: PhotoGuideModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto custom-scrollbar"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-gray-800">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                Image &amp; Lighting Requirements
              </h2>
              <p className="text-xs text-gray-400">
                Follow these conditions for accurate Braille dot detection
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white transition-colors bg-gray-800 hover:bg-gray-700 p-1.5 rounded-full"
            aria-label="Close photo requirements"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* 1. Real Photographs Only */}
          <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-400" />
                1. Upload Real Photographs Only
              </h3>
              <span className="text-[11px] font-mono text-gray-400 bg-gray-800/80 border border-gray-700 px-2 py-0.5 rounded-md">
                JPG · PNG · WebP · TIFF · BMP
              </span>
            </div>
            <p className="text-xs text-gray-300 leading-relaxed">
              Take a crisp camera photograph of a{" "}
              <strong className="text-white">physical, embossed Braille document</strong>.
              Digital Braille screenshots, flat Braille fonts, PDF exports, or 2D graphics lack
              real 3D depth and cannot be recognized accurately.
            </p>
          </div>

          {/* 2. Consistent Light Direction + Visual Diagram */}
          <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Sun className="w-4 h-4 text-amber-400" />
              2. Keep One Consistent Light Direction
            </h3>
            <p className="text-xs text-gray-300 leading-relaxed">
              Illuminate the page with{" "}
              <strong className="text-amber-300">one angled light source</strong> (such as a desk
              lamp or side window) across the entire sheet. Avoid direct camera flash, multiple
              ceiling lights, or shadows cast by your hand or phone.
            </p>

            {/* Minimal SVG Comparison */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="bg-emerald-950/20 border border-emerald-500/25 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400 mb-2">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Single Angled Light (Ideal)
                </div>
                <svg
                  viewBox="0 0 220 68"
                  className="w-full h-14"
                  role="img"
                  aria-label="Single angled light casting uniform shadows on Braille dots"
                >
                  {/* Light source & rays */}
                  <circle cx="20" cy="14" r="6" fill="#fbbf24" />
                  <line x1="28" y1="18" x2="72" y2="44" stroke="#fbbf24" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="3 3" />
                  <line x1="28" y1="15" x2="132" y2="44" stroke="#fbbf24" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="3 3" />
                  {/* Paper surface */}
                  <line x1="24" y1="54" x2="204" y2="54" stroke="#4b5563" strokeWidth="2" />
                  {/* Embossed dots with uniform right-side shadows */}
                  {[70, 110, 150, 180].map((cx) => (
                    <g key={cx}>
                      <ellipse cx={cx + 5} cy="52" rx="7" ry="2.5" fill="#030712" />
                      <path d={`M ${cx - 6} 53 A 6 6 0 0 1 ${cx + 6} 53 Z`} fill="#e5e7eb" />
                      <path d={`M ${cx - 5} 52 A 5 5 0 0 1 ${cx} 47`} stroke="#ffffff" strokeWidth="1.5" fill="none" />
                    </g>
                  ))}
                </svg>
                <p className="text-[11px] text-gray-400 mt-1">
                  Uniform highlight &amp; shadow on every dot.
                </p>
              </div>

              <div className="bg-rose-950/20 border border-rose-500/25 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-400 mb-2">
                  <XCircle className="w-3.5 h-3.5" />
                  Direct Flash / Mixed Lights (Avoid)
                </div>
                <svg
                  viewBox="0 0 220 68"
                  className="w-full h-14"
                  role="img"
                  aria-label="Multiple overhead lights or direct flash flattening dot shadows"
                >
                  {/* Multiple conflicting lights */}
                  <circle cx="48" cy="12" r="5" fill="#f87171" fillOpacity="0.8" />
                  <circle cx="110" cy="10" r="5" fill="#f87171" fillOpacity="0.8" />
                  <circle cx="172" cy="12" r="5" fill="#f87171" fillOpacity="0.8" />
                  <line x1="52" y1="18" x2="72" y2="44" stroke="#f87171" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="3 3" />
                  <line x1="110" y1="17" x2="110" y2="44" stroke="#f87171" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="3 3" />
                  <line x1="168" y1="18" x2="148" y2="44" stroke="#f87171" strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="3 3" />
                  {/* Paper surface */}
                  <line x1="24" y1="54" x2="204" y2="54" stroke="#4b5563" strokeWidth="2" />
                  {/* Flattened dots with weak/conflicting shadows */}
                  {[70, 110, 150, 180].map((cx) => (
                    <g key={cx}>
                      <path d={`M ${cx - 6} 53 A 6 6 0 0 1 ${cx + 6} 53 Z`} fill="#9ca3af" fillOpacity="0.7" />
                    </g>
                  ))}
                </svg>
                <p className="text-[11px] text-gray-400 mt-1">
                  Weak or conflicting shadows hide dot relief.
                </p>
              </div>
            </div>
          </div>

          {/* 3. Why These Conditions Matter */}
          <div className="bg-gray-950/70 border border-gray-800 rounded-xl p-4">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2 mb-2">
              <Eye className="w-4 h-4 text-emerald-400" />
              3. Why This Is Essential for Accuracy
            </h3>
            <p className="text-xs text-gray-300 leading-relaxed">
              Because embossed Braille dots are the{" "}
              <strong className="text-white">same color as the paper</strong>, our AI cannot read
              color contrast like standard text OCR. It identifies each raised dot by analyzing the{" "}
              <strong className="text-emerald-300">highlight and shadow pair</strong> created by
              angled light. Keeping that direction consistent across the whole photo prevents missed,
              false, or inverted characters—then match the{" "}
              <strong className="text-blue-300">Light Direction</strong> dial to your light angle.
            </p>
          </div>

          {/* Compact Checklist */}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300">
              ✓ Real embossed paper
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300">
              ✓ Flat page &amp; sharp focus
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300">
              ✓ All 4 corners visible
            </span>
            <span className="px-2.5 py-1 rounded-full bg-rose-500/10 border border-rose-500/25 text-rose-300">
              ✕ No digital Braille screenshots or direct flash
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
