"use client";

import { useState, useRef } from "react";
import { Info, X, Mail, Loader2, RotateCcw, HelpCircle, Camera } from "lucide-react";
import ImageWorkspace from "@/components/ImageWorkspace";
import LightDial from "@/components/LightDial";
import ResultsPanel from "@/components/ResultsPanel";
import VideoGuideModal from "@/components/VideoGuideModal";
import PhotoGuideModal from "@/components/PhotoGuideModal";
import { optimizeImageForUpload } from "@/utils/imageCompressor";
import { getOrCreateDeviceId } from "@/lib/clientDevice";
import { saveUserScanToSupabase, updateScanResultsInSupabase } from "@/lib/supabase";

export default function Dashboard() {
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [corners, setCorners] = useState<{ x: number, y: number }[]>([]);
  const [lightAngle, setLightAngle] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [language, setLanguage] = useState("arabic");

  const [results, setResults] = useState({
    braille: "",
    arabic: ""
  });
  const [overlayImage, setOverlayImage] = useState<string | null>(null);
  const [showAbout, setShowAbout] = useState(false);
  const [showVideoGuide, setShowVideoGuide] = useState(false);
  const [showPhotoGuide, setShowPhotoGuide] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Four-corner selection fits screen; Result overlay allows full-page scrolling
  const isCornerSelectionMode = Boolean(imageFile && !overlayImage);
  // On mobile (< lg), hide controls during/after extraction so only photo + results are shown
  const isMobileResultsView = isProcessing || Boolean(overlayImage);

  const handleReset = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsProcessing(false);
    setImageFile(null);
    setCorners([]);
    setLightAngle(0);
    setResults({ braille: "", arabic: "" });
    setOverlayImage(null);
    setError(null);
  };

  const handleProcess = async () => {
    if (!imageFile || corners.length !== 4) return;
    setIsProcessing(true);
    setError(null);
    setResults({ braille: "", arabic: "" });
    setOverlayImage(null);

    let uploadFile = imageFile;
    if (imageFile.size > 3.5 * 1024 * 1024) {
      try {
        uploadFile = await optimizeImageForUpload(imageFile);
      } catch {
        uploadFile = imageFile;
      }
    }

    const formData = new FormData();
    formData.append("file", uploadFile);
    formData.append("corners", JSON.stringify(corners));
    formData.append("lightAngle", lightAngle.toString());
    formData.append("language", language);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Asynchronously save the initial scan image & metadata to Supabase
    let scanSessionPromise = saveUserScanToSupabase(uploadFile, {
      deviceId: getOrCreateDeviceId(),
      language,
      lightAngle,
      corners,
    });

    try {
      const API_URL = process.env.NEXT_PUBLIC_API_URL && !process.env.NEXT_PUBLIC_API_URL.includes("hf.space")
        ? process.env.NEXT_PUBLIC_API_URL
        : "/api";
      const response = await fetch(`${API_URL}/process-stream`, {
        method: "POST",
        headers: {
          "x-device-id": getOrCreateDeviceId(),
        },
        body: formData,
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error(`Server error: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalOverlay = "";
      let finalBraille = "";
      let finalTranslation = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;
          const jsonStr = trimmed.slice(5).trim();
          try {
            const event = JSON.parse(jsonStr);
            if (event.type === "overlay") {
              finalOverlay = event.value;
              setOverlayImage(event.value);
            } else if (event.type === "braille") {
              finalBraille = event.value;
              setResults(prev => ({ ...prev, braille: event.value }));
              setIsProcessing(false); // UI unlocked as soon as braille arrives
            } else if (event.type === "translation") {
              finalTranslation = event.value;
              setResults(prev => ({ ...prev, arabic: event.value }));
            } else if (event.type === "done") {
              setIsProcessing(false);
              // Update metadata and save overlay + result.txt inside Extraction N folder
              scanSessionPromise.then((session) => {
                if (session) {
                  updateScanResultsInSupabase(session, finalBraille, finalTranslation, finalOverlay);
                }
              });
            } else if (event.type === "error") {
              setError(event.value);
              setIsProcessing(false);
            }
          } catch {
            // ignore malformed SSE lines
          }
        }
      }
    } catch (err: any) {
      if (err.name === "AbortError") return;
      setError(err.message || "Failed to connect to the processing server.");
      setIsProcessing(false);
    }
  };

  return (
    <div className={`min-h-screen bg-gray-950 text-gray-100 p-2.5 sm:p-5 lg:p-6 flex flex-col font-sans selection:bg-blue-500/30 ${isCornerSelectionMode ? "lg:h-screen lg:max-h-screen lg:overflow-hidden" : ""
      }`}>
      {/* ── Top Header ── */}
      <header className="mb-3 sm:mb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-4 shrink-0">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl sm:text-3xl font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">
              Braille Recognition
            </h1>
          </div>
          <p className="text-gray-500 text-xs sm:text-sm mt-0.5 sm:mt-1">AI-powered Braille recognition &amp; multi-language translation</p>
        </div>

        <div className="flex items-center flex-wrap gap-1.5 sm:gap-2">
          {imageFile && (
            <button
              onClick={handleReset}
              className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-gray-400 hover:text-red-400 transition-colors bg-gray-800 hover:bg-gray-700 border border-gray-700 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl shrink-0"
              title="Clear image and start over"
            >
              <RotateCcw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              New Image
            </button>
          )}

          <button
            onClick={() => setShowPhotoGuide(true)}
            className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-gray-400 hover:text-emerald-400 transition-colors bg-gray-800 hover:bg-gray-700 border border-gray-700 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl shrink-0"
            title="View supported image types and lighting requirements"
          >
            <Camera className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            Photo Guide
          </button>

          <button
            onClick={() => setShowVideoGuide(true)}
            className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-gray-400 hover:text-purple-400 transition-colors bg-gray-800 hover:bg-gray-700 border border-gray-700 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl shrink-0"
            title="Watch full-screen video demonstration"
          >
            <HelpCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            How to use?
          </button>

          <button
            onClick={() => setShowAbout(true)}
            className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm text-gray-400 hover:text-blue-400 transition-colors bg-gray-800 hover:bg-gray-700 border border-gray-700 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl shrink-0"
          >
            <Info className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            About
          </button>
        </div>
      </header>

      <div className={`flex-1 flex flex-col lg:flex-row gap-3.5 sm:gap-5 lg:gap-6 min-h-0 ${isCornerSelectionMode ? "lg:overflow-hidden" : ""
        }`}>

        {/* Left Side: Workspace */}
        <div className={`flex-1 flex flex-col relative ${isCornerSelectionMode ? "h-[62dvh] min-h-[380px] lg:min-h-0 lg:h-full" : "min-h-[300px] sm:min-h-[420px] lg:min-h-[500px]"
          }`}>
          <ImageWorkspace
            imageFile={imageFile}
            setImageFile={(file) => {
              setImageFile(file);
              if (!file) setOverlayImage(null);
            }}
            corners={corners}
            setCorners={setCorners}
            overlayImage={overlayImage}
            onClearOverlay={() => setOverlayImage(null)}
            isLocked={isProcessing}
          />
        </div>

        {/* Right Side: Controls & Results */}
        <div className={`w-full lg:w-[420px] xl:w-[460px] flex flex-col gap-2.5 sm:gap-3 lg:gap-[1.5vh] shrink-0 lg:pr-2 custom-scrollbar ${isCornerSelectionMode ? "lg:h-full lg:overflow-y-auto" : ""
          }`}>

          {/* Controls: hidden on mobile (< lg) during/after extraction; always visible on desktop (lg:) */}
          <div className={`flex-col gap-2.5 sm:gap-3 lg:gap-[1.5vh] ${isMobileResultsView ? "hidden lg:flex" : "flex"}`}>
            <LightDial angle={lightAngle} setAngle={setLightAngle} />

            <div className="bg-gray-800 p-3 sm:p-4 lg:p-[1.5vh] rounded-2xl border border-gray-700 shadow-xl shrink-0">
              <h3 className="text-gray-400 text-xs sm:text-sm font-medium mb-2 sm:mb-2.5 lg:mb-[1vh]">Translation Language</h3>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full bg-gray-900 border border-gray-700 text-gray-200 text-xs sm:text-sm rounded-xl focus:ring-blue-500 focus:border-blue-500 block p-2.5 sm:p-3 lg:p-[1.2vh] outline-none"
              >
                <option value="arabic">Arabic G1 — عربي (uncontracted)</option>
                <option value="arabic_g2">Arabic G2 — عربي (contracted)</option>
                <option value="french">French G1 — Français (uncontracted)</option>
                <option value="french_g2">French G2 — Français (contracted)</option>
                <option value="english_g1">English G1 — Grade 1 (literal)</option>
                <option value="english_g2">English G2 — Grade 2 (contrac.)</option>
                <option value="russian">Russian — Русский</option>
                <option value="chinese">Chinese — 中文</option>
                <option value="shuangpin">Shuangpin — 汉语双拼盲文</option>
                <option value="raw">Braille Unicode Only (No Dictionary)</option>
              </select>
            </div>

            <div className="shrink-0">
              <button
                onClick={handleProcess}
                disabled={!imageFile || isProcessing || corners.length !== 4}
                className="w-full relative overflow-hidden group bg-gradient-to-br from-blue-600 to-indigo-700 hover:from-blue-500 hover:to-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed text-white py-3 lg:py-[1.4vh] rounded-2xl shadow-[0_0_20px_rgba(59,130,246,0.3)] transition-all font-semibold text-sm sm:text-base lg:text-lg flex items-center justify-center space-x-3"
              >
                {isProcessing ? (
                  <>
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span>Extracting & Translating...</span>
                  </>
                ) : (
                  <span>Extract & Translate</span>
                )}
              </button>
              {error && (
                <p className="text-red-400 text-sm mt-2 bg-red-900/20 p-2.5 rounded-lg border border-red-800">
                  {error}
                </p>
              )}
            </div>
          </div>

          {/* Mobile-only loading indicator while controls are hidden during processing */}
          {isProcessing && (
            <div className="lg:hidden bg-gray-900 border border-blue-500/30 rounded-2xl p-4 flex items-center justify-center gap-3 text-blue-300 text-sm font-medium shadow-lg">
              <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
              <span>Extracting &amp; Translating...</span>
            </div>
          )}

          <ResultsPanel
            braille={results.braille}
            arabic={results.arabic}
            language={language}
          />

        </div>
      </div>

      {/* ── Footer ── */}
      <footer className="mt-3 pt-3 border-t border-gray-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-gray-600 shrink-0">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2"><span>© {new Date().getFullYear()} Braille Recognition — All rights reserved.</span><span className="text-gray-700 hidden sm:inline">·</span><span>Awarded the &ldquo;Innovative Project&rdquo; label by the National Committee for Labeling Startups &amp; Innovative Projects (Algeria).</span></div>
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <a
            href="mailto:abderraouf.benmohieddine@g.enp.edu.dz"
            className="flex items-center gap-1.5 text-gray-500 hover:text-blue-400 transition-colors"
          >
            <Mail className="w-3.5 h-3.5" />
            abderraouf.benmohieddine@g.enp.edu.dz
          </a>
          <span className="text-gray-700 hidden sm:inline">·</span>
          <a
            href="mailto:abderraouf.amellal@g.enp.edu.dz"
            className="flex items-center gap-1.5 text-gray-500 hover:text-blue-400 transition-colors"
          >
            <Mail className="w-3.5 h-3.5" />
            abderraouf.amellal@g.enp.edu.dz
          </a>
        </div>
      </footer>

      {/* ── About / How-It-Works Modal ── */}
      {showAbout && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onClick={() => setShowAbout(false)}
        >
          <div
            className="relative bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between p-6 border-b border-gray-800">
              <div className="flex items-center gap-3">
                <span className="text-2xl">⠿</span>
                <div>
                  <h2 className="text-lg font-bold text-white">About Braille Recognition</h2>
                  <p className="text-xs text-gray-500 mt-0.5">AI-powered Braille recognition &amp; translation</p>
                </div>
              </div>
              <button
                onClick={() => setShowAbout(false)}
                className="text-gray-500 hover:text-white transition-colors bg-gray-800 hover:bg-gray-700 p-1.5 rounded-full"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* What it does */}
            <div className="p-6 border-b border-gray-800">
              <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-3">What is this?</h3>
              <p className="text-gray-400 text-sm leading-relaxed">
                This application uses deep learning to automatically recognize Braille characters from a photo
                and translate them into multiple languages in real time. Simply upload a photo of any
                Braille document, define the page corners, set the lighting direction, and get an
                instant translation.
              </p>
            </div>

            {/* How to use */}
            <div className="p-6 border-b border-gray-800">
              <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-4">How to use</h3>
              <ol className="flex flex-col gap-4">
                {[
                  { step: "1", icon: "📷", title: "Upload a real Braille photo", desc: "Click the upload area and select a real camera photograph of a physical embossed Braille page (JPG, PNG, WebP, TIFF or BMP). Digital Braille screenshots and 2D graphics are not supported." },
                  { step: "2", icon: "📐", title: "Adjust the corner markers", desc: "Drag the four blue corner handles to align with the edges of the Braille page for accurate perspective correction." },
                  {
                    step: "3",
                    icon: "💡",
                    title: "Set light angle (Single Consistent Source)",
                    desc: "The light can come from <strong>any direction</strong> around the page. However, for the shadow-based recognition model to achieve optimal accuracy, the document must be illuminated by <strong>one consistent light source</strong> (avoid diffused multi-directional ceiling lights). If double-sided recto/verso dots appear inverted, rotating this dial by <strong>180°</strong> will swap the classification."
                  },
                  { step: "4", icon: "🌐", title: "Choose a language &amp; translate", desc: "Select your target language and click Extract &amp; Translate. Results appear in real time." },
                  { step: "5", icon: "🔊", title: "Listen, copy or download", desc: "Use the audio player to hear the translation read aloud, copy it to your clipboard, or download it as a text file." },
                ].map(({ step, icon, title, desc }) => (
                  <li key={step} className="flex gap-4">
                    <div className="w-7 h-7 rounded-full bg-blue-600/20 border border-blue-500/30 text-blue-400 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {step}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-gray-200">{icon} {title}</p>
                      <p className="text-xs text-gray-500 mt-0.5 leading-relaxed" dangerouslySetInnerHTML={{ __html: desc }} />
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            {/* Supported Languages */}
            <div className="p-6 border-b border-gray-800">
              <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-3">Supported languages</h3>
              <div className="flex flex-wrap gap-2">
                {["Arabic", "French", "English G1", "English G2", "Russian", "Chinese", "Shuangpin"].map((lang) => (
                  <span key={lang} className="text-xs bg-gray-800 border border-gray-700 text-gray-300 px-2.5 py-1 rounded-full">
                    {lang}
                  </span>
                ))}
              </div>
            </div>

            {/* Project Origins & Credits */}
            <div className="p-6 border-b border-gray-800 space-y-4">
              <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider">Project Origins &amp; Credits</h3>

              {/* Developers */}
              <div>
                <p className="text-xs text-gray-400 font-medium mb-1.5">Developed by</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="bg-gray-800/80 border border-gray-700/70 rounded-xl p-3">
                    <p className="text-sm font-semibold text-white">Benmohieddine Abderraouf</p>
                    <p className="text-xs text-blue-400 mt-0.5">École Nationale Polytechnique (ENP)</p>
                  </div>
                  <div className="bg-gray-800/80 border border-gray-700/70 rounded-xl p-3">
                    <p className="text-sm font-semibold text-white">Amellal Abderraouf</p>
                    <p className="text-xs text-blue-400 mt-0.5">École Nationale Polytechnique (ENP)</p>
                  </div>
                </div>
              </div>

              {/* Background narrative */}
              <div className="bg-gray-800/40 border border-gray-700/50 rounded-xl p-3.5">
                <p className="text-xs text-gray-300 leading-relaxed">
                  This project was developed as our <strong className="text-white font-medium">Projet de Fin d&apos;Études (PFE)</strong> at the <strong className="text-white font-medium">Centre de Développement des Technologies Avancées (CDTA)</strong>, as part of our engineering studies at <strong className="text-white font-medium">École Nationale Polytechnique (ENP)</strong>.
                </p>
              </div>

              {/* Supervision */}
              <div>
                <p className="text-xs text-gray-400 font-medium mb-1.5">Project Supervision</p>
                <div className="flex flex-wrap gap-2">
                  {["Nabil Zerrouki", "El Tahir Zemmouri", "Ouladj Maamar"].map((name) => (
                    <span key={name} className="text-xs bg-gray-800/90 border border-gray-700/80 text-gray-300 px-2.5 py-1 rounded-lg">
                      {name}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Contact */}
            <div className="p-6">
              <h3 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-3">Contact</h3>
              <a
                href="mailto:abderraouf.benmohieddine@g.enp.edu.dz"
                className="flex items-center gap-2 text-blue-400 hover:text-blue-300 transition-colors text-sm"
              >
                <Mail className="w-4 h-4" />
                abderraouf.benmohieddine@g.enp.edu.dz
              </a>
              <a
                href="mailto:abderraouf.amellal@g.enp.edu.dz"
                className="flex items-center gap-2 text-blue-400 hover:text-blue-300 transition-colors text-sm mt-2"
              >
                <Mail className="w-4 h-4" />
                abderraouf.amellal@g.enp.edu.dz
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ── Fullscreen Video Demonstration ── */}
      <VideoGuideModal
        isOpen={showVideoGuide}
        onClose={() => setShowVideoGuide(false)}
      />

      {/* ── Photo & Lighting Requirements Modal ── */}
      <PhotoGuideModal
        isOpen={showPhotoGuide}
        onClose={() => setShowPhotoGuide(false)}
      />
    </div>
  );
}
