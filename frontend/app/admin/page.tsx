"use client";

import { useEffect, useState, useMemo, useRef } from "react";
import Link from "next/link";
import { detectBrowser, detectOS, isMobileUA, classifyVisitor } from "@/lib/browserDetect";
import {
  Users,
  Globe,
  Eye,
  Activity,
  Search,
  RefreshCw,
  ShieldCheck,
  KeyRound,
  ArrowLeft,
  ExternalLink,
  MapPin,
  Clock,
  Laptop,
  Smartphone,
  Network,
  History,
  Trash2,
  Folder,
  Radio,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  X,
  FileText,
  FileJson,
  Image as ImageIcon,
  ScanLine,
} from "lucide-react";

interface VisitorRecord {
  deviceId?: string;
  ip: string;
  previousIps?: string;
  country?: string;
  city?: string;
  region?: string;
  firstSeen?: string;
  lastSeen?: string;
  lastHeartbeat?: string | number;
  totalDurationSeconds?: string | number;
  cumulativeDurationSeconds?: string | number;
  firstReferrer?: string;
  firstCampaign?: string;
  referrer?: string;
  campaign?: string;
  visits?: string | number;
  userAgent?: string;
  browser?: string;
  os?: string;
  extractions?: string | number;
  tts_plays?: string | number;
  copy_count?: string | number;
  downloads?: string | number;
}

interface StatsResponse {
  connected: boolean;
  message?: string;
  totalUniqueDevices: number;
  totalUniqueVisitors: number;
  totalVisits: number;
  totalExtractions: number;
  totalTtsPlays: number;
  totalActiveDevices: number;
  totalVisitorCount: number;
  humanCount: number;
  botCount: number;
  countryUniqueVisitors: Record<string, string | number>;
  countryTotalVisits: Record<string, string | number>;
}

interface VisitorsResponse {
  visitors: VisitorRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

interface ExtractionItem {
  folderName: string;
  extractionNumber: number;
  timestampLabel: string | null;
  scanUrl: string | null;
  overlayUrl: string | null;
  resultUrl: string | null;
  metadataUrl: string | null;
}

function formatDuration(secondsRaw?: string | number): string {
  const sec = Number(secondsRaw) || 0;
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  const remainingSec = sec % 60;
  return `${mins}m ${remainingSec}s`;
}

function isUserOnline(lastHeartbeat?: string | number, lastSeen?: string): boolean {
  const now = Date.now();
  if (lastHeartbeat) {
    const hb = Number(lastHeartbeat);
    if (!isNaN(hb) && now - hb < 65000) return true; // active within last 65 seconds
  }
  if (lastSeen) {
    const ls = new Date(lastSeen).getTime();
    if (!isNaN(ls) && now - ls < 65000) return true;
  }
  return false;
}

function getCleanReferrer(ref?: string): { label: string; isDirect: boolean } {
  if (!ref || ref === "Direct") return { label: "Direct", isDirect: true };
  try {
    const parsed = new URL(ref);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (
      host === "braille-recognition.com" ||
      host.endsWith(".braille-recognition.com") ||
      host.includes("localhost") ||
      host.includes("127.0.0.1") ||
      host.endsWith(".vercel.app")
    ) {
      return { label: "Direct", isDirect: true };
    }
    return { label: host, isDirect: false };
  } catch {
    const lower = ref.toLowerCase();
    if (
      lower.includes("braille-recognition") ||
      lower.includes("localhost") ||
      lower.includes("vercel.app")
    ) {
      return { label: "Direct", isDirect: true };
    }
    return { label: ref, isDirect: false };
  }
}

function getBrowserDisplay(v: VisitorRecord): string {
  if (v.browser && v.browser !== "Unknown") return v.browser;
  if (v.userAgent && v.userAgent !== "Unknown") return detectBrowser(v.userAgent);
  return "Unknown";
}

function getOsDisplay(v: VisitorRecord): string {
  if (v.os && v.os !== "Unknown") return v.os;
  if (v.userAgent && v.userAgent !== "Unknown") return detectOS(v.userAgent);
  return "Unknown";
}

interface CountryInfo {
  name: string;
  flag: string;
  code: string;
}

function getCountryDetails(code?: string): CountryInfo {
  if (!code || code === "Unknown") {
    return { name: "Unknown Location", flag: "🌐", code: "Unknown" };
  }

  const cleanCode = code.trim().toUpperCase();

  const manualNames: Record<string, string> = {
    DZ: "Algeria",
    TW: "Taiwan",
    BG: "Bulgaria",
    US: "United States",
    FR: "France",
    GB: "United Kingdom",
    UK: "United Kingdom",
    CA: "Canada",
    DE: "Germany",
    ES: "Spain",
    IT: "Italy",
    EG: "Egypt",
    SA: "Saudi Arabia",
    AE: "United Arab Emirates",
    MA: "Morocco",
    TN: "Tunisia",
    QA: "Qatar",
    KW: "Kuwait",
    OM: "Oman",
    JO: "Jordan",
    LB: "Lebanon",
    IQ: "Iraq",
    TR: "Turkey",
    IN: "India",
    CN: "China",
    JP: "Japan",
    KR: "South Korea",
    BR: "Brazil",
    AU: "Australia",
    RU: "Russia",
    NL: "Netherlands",
    SE: "Sweden",
    CH: "Switzerland",
    BE: "Belgium",
    AT: "Austria",
    PL: "Poland",
    SG: "Singapore",
    MY: "Malaysia",
    ID: "Indonesia",
    PS: "Palestine",
    SY: "Syria",
    YE: "Yemen",
    SD: "Sudan",
    LY: "Libya",
    BH: "Bahrain",
    MR: "Mauritania",
    SO: "Somalia",
  };

  let name = manualNames[cleanCode];

  if (!name && typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
    try {
      const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
      name = regionNames.of(cleanCode) || cleanCode;
    } catch {
      name = cleanCode;
    }
  }

  name = name || cleanCode;

  let flag = "🌐";
  if (/^[A-Z]{2}$/.test(cleanCode)) {
    try {
      flag = String.fromCodePoint(...cleanCode.split("").map((c) => 127397 + c.charCodeAt(0)));
    } catch {
      flag = "🌐";
    }
  }

  return { name, flag, code: cleanCode };
}

export default function AdminDashboard() {
  const [adminKey, setAdminKey] = useState<string>("");
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [visitorsLoading, setVisitorsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [visitorsData, setVisitorsData] = useState<VisitorsResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [trafficFilter, setTrafficFilter] = useState<"all" | "humans" | "bots">("all");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [viewerDeviceId, setViewerDeviceId] = useState<string | null>(null);
  const [viewerExtractions, setViewerExtractions] = useState<ExtractionItem[]>([]);
  const [viewerLoading, setViewerLoading] = useState<boolean>(false);
  const [viewerError, setViewerError] = useState<string | null>(null);

  // Debounce ref for search
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Reset to page 1 whenever filter or page-size changes
  useEffect(() => {
    setCurrentPage(1);
  }, [trafficFilter, pageSize]);

  // Re-fetch visitors whenever page, pageSize, trafficFilter, or searchQuery changes
  useEffect(() => {
    if (!isAuthenticated || !adminKey) return;
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    // Debounce search input; fire immediately for non-search changes
    const delay = searchQuery ? 300 : 0;
    searchDebounceRef.current = setTimeout(() => {
      fetchVisitors(adminKey, currentPage, pageSize, trafficFilter, searchQuery);
    }, delay);
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [isAuthenticated, adminKey, currentPage, pageSize, trafficFilter, searchQuery]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const urlKey = params.get("key");
      const storedKey = sessionStorage.getItem("braille_admin_key");
      const initialKey = urlKey || storedKey || "";
      if (initialKey) {
        setAdminKey(initialKey);
        fetchStats(initialKey);
      }
    }
  }, []);

  async function fetchStats(keyToUse: string) {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/admin/stats?key=${encodeURIComponent(keyToUse)}`);
      if (res.status === 401) {
        setIsAuthenticated(false);
        setErrorMsg("Incorrect Admin Key. Please check the passcode and try again.");
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const data: StatsResponse = await res.json();
      setStats(data);
      setIsAuthenticated(true);
      sessionStorage.setItem("braille_admin_key", keyToUse);
      // Fetch first page of visitors right after stats load
      await fetchVisitors(keyToUse, 1, pageSize, trafficFilter, searchQuery);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to load visitor statistics.");
    } finally {
      setLoading(false);
    }
  }

  async function fetchVisitors(
    keyToUse: string,
    page: number,
    size: number,
    filter: string,
    search: string,
  ) {
    setVisitorsLoading(true);
    try {
      const params = new URLSearchParams({
        key:      keyToUse,
        page:     String(page),
        pageSize: String(size),
        filter,
        search,
      });
      const res = await fetch(`/api/admin/visitors?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const data: VisitorsResponse = await res.json();
      setVisitorsData(data);
    } catch (err: any) {
      console.error("Failed to load visitors:", err.message);
    } finally {
      setVisitorsLoading(false);
    }
  }

  function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!adminKey.trim()) return;
    fetchStats(adminKey.trim());
  }

  async function openUserExtractions(deviceId: string) {
    setViewerDeviceId(deviceId);
    setViewerExtractions([]);
    setViewerError(null);
    setViewerLoading(true);
    try {
      const params = new URLSearchParams({
        key: adminKey,
        deviceId,
      });
      const res = await fetch(`/api/admin/extractions?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP error ${res.status}`);
      }
      setViewerExtractions(data.extractions || []);
    } catch (err: any) {
      setViewerError(err.message || "Failed to load user extractions.");
    } finally {
      setViewerLoading(false);
    }
  }

  async function executeResetDatabase() {
    setIsResetting(true);
    try {
      const res = await fetch(`/api/admin/reset?key=${encodeURIComponent(adminKey)}`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        setShowResetConfirm(false);
        setCurrentPage(1);
        await fetchStats(adminKey);
      } else {
        alert(`Error: ${data.error || "Failed to reset database"}`);
      }
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    } finally {
      setIsResetting(false);
    }
  }

  // Global database-wide human and bot counts from stats endpoint (Redis atomic counters — always reflect ALL users)
  const humanCount = stats?.humanCount ?? 0;
  const botCount   = stats?.botCount ?? 0;

  // Server-side pagination: visitors already filtered & paginated by API
  const paginatedVisitors = visitorsData?.visitors ?? [];
  const totalPages        = visitorsData?.totalPages ?? 1;
  const totalFiltered     = visitorsData?.total ?? 0;

  const sortedCountries = useMemo(() => {
    if (!stats?.countryUniqueVisitors) return [];
    return Object.entries(stats.countryUniqueVisitors)
      .map(([country, count]) => ({
        country,
        count: Number(count) || 0,
        totalVisits: Number(stats.countryTotalVisits?.[country]) || Number(count),
      }))
      .sort((a, b) => b.count - a.count);
  }, [stats?.countryUniqueVisitors, stats?.countryTotalVisits]);

  const totalCountryUsers = useMemo(() => {
    return sortedCountries.reduce((sum, item) => sum + item.count, 0) || 1;
  }, [sortedCountries]);

  const formatDate = (isoStr?: string) => {
    if (!isoStr) return "—";
    try {
      const d = new Date(isoStr);
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return isoStr;
    }
  };

  const isMobile = (ua?: string) => {
    if (!ua) return false;
    return isMobileUA(ua);
  };

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-indigo-500/10 border border-indigo-500/20 rounded-xl text-indigo-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">Braille Analytics Portal</h1>
              <p className="text-xs text-slate-400">Secure Administrative Intelligence Console</p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                Admin Passcode
              </label>
              <input
                type="password"
                placeholder="Enter admin passcode..."
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 transition-colors"
                autoFocus
              />
            </div>

            {errorMsg && (
              <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-400">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-medium rounded-xl text-sm transition-colors shadow-lg shadow-indigo-600/20 flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> Verifying...
                </>
              ) : (
                "Access Dashboard"
              )}
            </button>
          </form>

          <div className="mt-6 pt-6 border-t border-slate-800/80 flex justify-between items-center text-xs text-slate-500">
            <Link href="/" className="hover:text-slate-300 transition-colors flex items-center gap-1">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to App
            </Link>
            <span>v5.1 Hybrid Device Tracker</span>
          </div>
        </div>
      </div>
    );
  }

  const avgVisits =
    stats && stats.totalUniqueDevices > 0
      ? (stats.totalVisits / stats.totalUniqueDevices).toFixed(1)
      : "1.0";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Navbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-3">
              <Link
                href="/"
                className="p-2 bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl text-slate-400 hover:text-white transition-colors"
                title="Back to Braille Recognition"
              >
                <ArrowLeft className="w-4 h-4" />
              </Link>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
                  Visitor & Analytics Intelligence
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 font-medium">
                    Real-Time Telemetry
                  </span>
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  Live device tracking, multi-session engagement, geographic reach & translation analytics
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => { setCurrentPage(1); fetchStats(adminKey); }}
              disabled={loading}
              className="px-3.5 py-2 bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-200 text-xs font-medium rounded-xl flex items-center gap-2 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              onClick={() => setShowResetConfirm(true)}
              disabled={loading || isResetting}
              className="px-3.5 py-2 bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-rose-300 text-xs font-medium rounded-xl flex items-center gap-2 transition-colors disabled:opacity-50"
              title="Reset all visitor data and start fresh"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Reset Data
            </button>
          </div>
        </div>

        {/* Redis Connection Warning (if env vars are not set yet) */}
        {stats && !stats.connected && (
          <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
                <Activity className="w-4 h-4" />
                Upstash Redis Not Configured in Vercel
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Set{" "}
                <code className="text-amber-300 bg-amber-950/50 px-1.5 py-0.5 rounded border border-amber-500/20">
                  UPSTASH_REDIS_REST_URL
                </code>{" "}
                and{" "}
                <code className="text-amber-300 bg-amber-950/50 px-1.5 py-0.5 rounded border border-amber-500/20">
                  UPSTASH_REDIS_REST_TOKEN
                </code>{" "}
                in your Vercel Project Settings.
              </p>
            </div>
            <a
              href="https://console.upstash.com"
              target="_blank"
              rel="noreferrer"
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-xl flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              Get Free Upstash Keys <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {/* KPI Summary Cards — Row 1 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900/80 border border-slate-800/80 p-5 rounded-2xl relative overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Unique Human Users
              </span>
              <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-xl">
                <Users className="w-4 h-4" />
              </div>
            </div>
            <div className="text-3xl font-extrabold text-white tracking-tight flex items-baseline gap-2">
              <span>{humanCount.toLocaleString()}</span>
              {botCount > 0 && (
                <span className="text-xs font-semibold text-purple-400 px-2 py-0.5 rounded-full bg-purple-500/10 border border-purple-500/20">
                  +{botCount} bots
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {botCount > 0
                ? `${botCount} automated bots & scanners isolated`
                : "Verified interactive human visitors"}
            </p>
          </div>

          <div className="bg-slate-900/80 border border-slate-800/80 p-5 rounded-2xl relative overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Unique Network IPs
              </span>
              <div className="p-2 bg-purple-500/10 text-purple-400 rounded-xl">
                <Network className="w-4 h-4" />
              </div>
            </div>
            <div className="text-3xl font-extrabold text-white tracking-tight">
              {stats?.totalUniqueVisitors.toLocaleString() || 0}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Distinct residential, cellular & network connections</p>
          </div>

          <div className="bg-slate-900/80 border border-slate-800/80 p-5 rounded-2xl relative overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Total Page Visits
              </span>
              <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-xl">
                <Eye className="w-4 h-4" />
              </div>
            </div>
            <div className="text-3xl font-extrabold text-white tracking-tight">
              {stats?.totalVisits.toLocaleString() || 0}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Total page impressions & tool interactions recorded</p>
          </div>

          <div className="bg-slate-900/80 border border-slate-800/80 p-5 rounded-2xl relative overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Countries Reached
              </span>
              <div className="p-2 bg-sky-500/10 text-sky-400 rounded-xl">
                <Globe className="w-4 h-4" />
              </div>
            </div>
            <div className="text-3xl font-extrabold text-white tracking-tight">
              {sortedCountries.length}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Worldwide geographic footprint of verified visitors</p>
          </div>
        </div>

        {/* KPI Summary Cards — Row 2: Action Tracking */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Total Extractions */}
          <div className="bg-slate-900/80 border border-amber-500/20 p-5 rounded-2xl relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-br from-amber-500/5 to-transparent pointer-events-none" />
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Braille Extractions
              </span>
              <div className="p-2 bg-amber-500/10 text-amber-400 rounded-xl text-lg leading-none">
                ⚡
              </div>
            </div>
            <div className="text-3xl font-extrabold text-amber-300 tracking-tight">
              {(stats?.totalExtractions ?? 0).toLocaleString()}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Images processed via Extract translation button</p>
          </div>

          {/* Total Audio Plays */}
          <div className="bg-slate-900/80 border border-indigo-500/20 p-5 rounded-2xl relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-br from-indigo-500/5 to-transparent pointer-events-none" />
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                Text-to-Speech Plays
              </span>
              <div className="p-2 bg-indigo-500/10 text-indigo-400 rounded-xl text-lg leading-none">
                🔊
              </div>
            </div>
            <div className="text-3xl font-extrabold text-indigo-300 tracking-tight">
              {(stats?.totalTtsPlays ?? 0).toLocaleString()}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Spoken audio translations generated & listened</p>
          </div>

          {/* Engagement Rate */}
          <div className="bg-slate-900/80 border border-emerald-500/20 p-5 rounded-2xl relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/5 to-transparent pointer-events-none" />
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">
                User Conversion Rate
              </span>
              <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-xl text-lg leading-none">
                📈
              </div>
            </div>
            <div className="text-3xl font-extrabold text-emerald-300 tracking-tight">
              {humanCount > 0
                ? `${Math.round(((stats?.totalActiveDevices ?? 0) / humanCount) * 100)}%`
                : "—"}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {stats?.totalActiveDevices ?? 0} of {humanCount} human users performed a translation action
            </p>
            {humanCount > 0 && (
              <div className="mt-2 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-700"
                  style={{
                    width: `${Math.min(100, Math.round(((stats?.totalActiveDevices ?? 0) / humanCount) * 100))}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Geolocation Top Countries Breakdown */}
        {sortedCountries.length > 0 && (
          <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-400" />
                Global Audience Distribution
              </h2>
              <span className="text-[11px] text-slate-400">
                Verified human audience: <strong className="text-slate-200">{totalCountryUsers}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {sortedCountries.slice(0, 12).map((item) => {
                const cDetails = getCountryDetails(item.country);
                const rawPct = (item.count / totalCountryUsers) * 100;
                const pctDisplay = rawPct % 1 === 0 ? rawPct.toFixed(0) : rawPct.toFixed(1);

                return (
                  <div
                    key={item.country}
                    className="p-3.5 bg-slate-950/70 border border-slate-800/70 hover:border-slate-700/80 rounded-xl flex flex-col justify-between transition-colors shadow-sm"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xl shrink-0" role="img" aria-label={cDetails.name}>
                            {cDetails.flag}
                          </span>
                          <span
                            className="text-xs font-bold text-slate-100 truncate tracking-wide"
                            title={`${cDetails.name} (${cDetails.code})`}
                          >
                            {cDetails.name}
                          </span>
                        </div>
                        {cDetails.code !== "Unknown" && (
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 font-semibold shrink-0">
                            {cDetails.code}
                          </span>
                        )}
                      </div>

                      {/* Visual Percentage Progress Bar */}
                      <div className="w-full bg-slate-900 rounded-full h-1.5 overflow-hidden my-2 border border-slate-800/60">
                        <div
                          className="bg-gradient-to-r from-sky-500 to-indigo-500 h-full rounded-full transition-all duration-500"
                          style={{ width: `${Math.max(5, Math.min(100, rawPct))}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-1 flex items-baseline justify-between text-xs">
                      <span className="text-slate-400 text-[11px]">
                        <strong className="text-slate-200">{item.count}</strong> {item.count === 1 ? "user" : "users"}
                        <span className="text-slate-600 mx-1.5">·</span>
                        <span className="text-slate-400">{item.totalVisits} views</span>
                      </span>
                      <span className="text-xs font-bold text-sky-400 font-mono">
                        {pctDisplay}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Detailed Visitors Table */}
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl overflow-hidden">
          <div className="p-4 md:p-5 border-b border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-400" />
                Live Visitor & Device Telemetry
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {visitorsLoading
                  ? "Loading records…"
                  : `Showing ${paginatedVisitors.length} of ${totalFiltered.toLocaleString()} visitor records`}
                {trafficFilter === "humans" && " (Real humans only)"}
                {trafficFilter === "bots" && " (Bots & scanners only)"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Traffic Filter Tabs */}
              <div className="flex items-center p-1 bg-slate-950 border border-slate-800 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => setTrafficFilter("all")}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-colors ${
                    trafficFilter === "all"
                      ? "bg-slate-800 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  All ({stats?.totalVisitorCount?.toLocaleString() ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setTrafficFilter("humans")}
                  className={`px-2.5 py-1 rounded-lg font-medium flex items-center gap-1 transition-colors ${
                    trafficFilter === "humans"
                      ? "bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 shadow-sm"
                      : "text-slate-400 hover:text-emerald-300"
                  }`}
                >
                  <span>👤</span>
                  <span>Real Users ({humanCount.toLocaleString()})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTrafficFilter("bots")}
                  className={`px-2.5 py-1 rounded-lg font-medium flex items-center gap-1 transition-colors ${
                    trafficFilter === "bots"
                      ? "bg-purple-600/30 text-purple-300 border border-purple-500/40 shadow-sm"
                      : "text-slate-400 hover:text-purple-300"
                  }`}
                >
                  <span>🤖</span>
                  <span>Bots & Scanners ({botCount.toLocaleString()})</span>
                </button>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search by IP, Device ID, Country, Browser, or OS..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/80 text-slate-400 border-b border-slate-800/80 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="py-3 px-4 font-semibold">Device & Client</th>
                  <th className="py-3 px-4 font-semibold">Status & Session Duration</th>
                  <th className="py-3 px-4 font-semibold">Traffic Category</th>
                  <th className="py-3 px-4 font-semibold">Acquisition Source</th>
                  <th className="py-3 px-4 font-semibold">Translation Activity</th>
                  <th className="py-3 px-4 font-semibold">Current IP & Network History</th>
                  <th className="py-3 px-4 font-semibold">Browser & OS</th>
                  <th className="py-3 px-4 font-semibold">Geolocation</th>
                  <th className="py-3 px-4 font-semibold">Sessions</th>
                  <th className="py-3 px-4 font-semibold">First Discovery</th>
                  <th className="py-3 px-4 font-semibold">Last Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/40 text-slate-300">
                {visitorsLoading ? (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-slate-500 text-xs">
                      <RefreshCw className="w-4 h-4 animate-spin inline mr-2 text-indigo-400" />
                      Loading visitors…
                    </td>
                  </tr>
                ) : paginatedVisitors.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-slate-500 text-xs">
                      {loading
                        ? "Loading visitor data..."
                        : searchQuery
                        ? "No visitors matched your search query."
                        : "No visitors recorded yet."}
                    </td>
                  </tr>
                ) : (
                  paginatedVisitors.map((v, i) => {
                    const mobile = isMobile(v.userAgent);
                    const prevIps = (v.previousIps || "")
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean);
                    const hasMultipleIps = prevIps.length > 1;

                    return (
                      <tr key={v.deviceId || v.ip || i} className="hover:bg-slate-800/20 transition-colors">
                        {/* Device & Identity */}
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <div className="p-1.5 bg-slate-800/70 rounded-lg text-slate-400">
                              {mobile ? (
                                <Smartphone className="w-3.5 h-3.5 text-indigo-400" />
                              ) : (
                                <Laptop className="w-3.5 h-3.5 text-sky-400" />
                              )}
                            </div>
                            <div>
                              <div className="font-mono text-[11px] font-semibold text-slate-200">
                                {v.deviceId && !v.deviceId.startsWith("legacy_")
                                  ? v.deviceId.slice(0, 14) + "..."
                                  : "Web Visitor"}
                              </div>
                              <div className="text-[10px] text-slate-500 max-w-[150px] truncate" title={v.userAgent}>
                                {mobile ? "Mobile Device" : "Desktop Computer"}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Status & Time Spent (Current Session + Total Across All Sessions) */}
                        <td className="py-3 px-4">
                          {(() => {
                            const online = isUserOnline(v.lastHeartbeat, v.lastSeen);
                            const sessionDuration = formatDuration(v.totalDurationSeconds);
                            // Total lifetime time across all sessions (defaults to session duration if cumulative not set yet)
                            const totalSeconds = Number(v.cumulativeDurationSeconds) || Number(v.totalDurationSeconds) || 0;
                            const totalLifetime = formatDuration(totalSeconds);
                            const visitsCount = Number(v.visits) || 1;

                            return (
                              <div className="flex flex-col gap-1 items-start">
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                    online
                                      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30 animate-pulse"
                                      : "bg-slate-800/60 text-slate-400 border-slate-700/50"
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      online ? "bg-emerald-400" : "bg-slate-500"
                                    }`}
                                  />
                                  <span>{online ? "Online Now" : "Offline"}</span>
                                </span>

                                <div className="flex flex-col gap-0.5 text-[10px] text-slate-400 font-mono">
                                  {/* Current Session Duration */}
                                  <span
                                    className="flex items-center gap-1"
                                    title="Time spent in the current active session"
                                  >
                                    <Clock className="w-2.5 h-2.5 text-slate-500" />
                                    <span>{sessionDuration} this session</span>
                                  </span>

                                  {/* Cumulative Total Across All Sessions */}
                                  {visitsCount > 1 && (
                                    <span
                                      className="flex items-center gap-1 text-[9px] text-sky-400 font-semibold"
                                      title={`Accumulated time spent across all ${visitsCount} visits`}
                                    >
                                      <span>Σ {totalLifetime} total</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Traffic Type Badge */}
                        <td className="py-3 px-4">
                          {(() => {
                            const hasActions =
                              Number(v.extractions) > 0 ||
                              Number(v.tts_plays) > 0 ||
                              Number(v.copy_count) > 0 ||
                              Number(v.downloads) > 0;
                            const cls = hasActions
                              ? {
                                  type: "human" as const,
                                  isHuman: true,
                                  label: "Active Real User",
                                  badgeClass: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
                                  icon: "👤",
                                  reason: "Confirmed human visitor — performed interactive Braille actions",
                                }
                              : classifyVisitor(v);
                            return (
                              <div className="flex flex-col gap-0.5 items-start">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${cls.badgeClass}`}
                                  title={cls.reason}
                                >
                                  <span>{cls.icon}</span>
                                  <span>{cls.label}</span>
                                </span>
                                <span
                                  className="text-[9px] text-slate-500 max-w-[120px] truncate"
                                  title={cls.reason}
                                >
                                  {cls.reason}
                                </span>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Traffic Source & Campaign (Last Non-Direct Touch with First Discovery) */}
                        <td className="py-3 px-4">
                          {(() => {
                            const latestRef = getCleanReferrer(v.referrer);
                            const firstRef = v.firstReferrer ? getCleanReferrer(v.firstReferrer) : null;
                            const campaign = v.campaign && v.campaign !== "None" ? v.campaign : null;
                            const firstCamp = v.firstCampaign && v.firstCampaign !== "None" ? v.firstCampaign : null;

                            // Attribution model:
                            // If current touch is Direct, but user originally arrived via external source (e.g. Google),
                            // display their real discovery source.
                            let primaryRef = latestRef;
                            let secondaryNotice: string | null = null;

                            if (latestRef.isDirect && firstRef && !firstRef.isDirect) {
                              primaryRef = firstRef;
                            } else if (!latestRef.isDirect && firstRef && !firstRef.isDirect && latestRef.label !== firstRef.label) {
                              primaryRef = latestRef;
                              secondaryNotice = `via ${firstRef.label}`;
                            }

                            return (
                              <div className="flex flex-col gap-0.5">
                                <span
                                  className={`text-[11px] font-medium truncate max-w-[140px] ${
                                    primaryRef.isDirect ? "text-slate-400" : "text-indigo-300 font-semibold"
                                  }`}
                                  title={`Attributed Source: ${primaryRef.label} (Original: ${v.firstReferrer || "Direct"})`}
                                >
                                  {primaryRef.label}
                                </span>

                                {campaign ? (
                                  <span
                                    className="text-[9px] text-purple-400 bg-purple-500/10 border border-purple-500/20 px-1 py-0.5 rounded max-w-[130px] truncate"
                                    title={`Active Campaign: ${campaign}`}
                                  >
                                    🏷️ {campaign}
                                  </span>
                                ) : (
                                  <span className="text-[9px] text-slate-600">Organic</span>
                                )}

                                {secondaryNotice && (
                                  <span
                                    className="text-[8.5px] text-slate-500 truncate max-w-[130px]"
                                    title={`Originally discovered via: ${v.firstReferrer}`}
                                  >
                                    {secondaryNotice}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Activity Badge & Direct Supabase Link */}
                        <td className="py-3 px-4">
                          {(() => {
                            const extractions = Number(v.extractions) || 0;
                            const ttsPlays = Number(v.tts_plays) || 0;
                            const copies = Number(v.copy_count) || 0;
                            const downloads = Number(v.downloads) || 0;
                            const totalActions = extractions + ttsPlays + copies + downloads;
                            const isActive = totalActions > 0;
                            const cleanDevId = v.deviceId?.replace(/[^a-zA-Z0-9_-]/g, "_");

                            return (
                              <div className="flex flex-col gap-1.5 items-start">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                    isActive
                                      ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                                      : "bg-slate-800/60 text-slate-500 border-slate-700/50"
                                  }`}
                                >
                                  <span>{isActive ? "⚡" : "👁️"}</span>
                                  <span>{isActive ? "Active User" : "Passive Visitor"}</span>
                                </span>

                                {/* 1-Click Extraction Viewer Modal Trigger (shown only if user has extractions) */}
                                {extractions > 0 && cleanDevId && v.deviceId && (
                                  <button
                                    type="button"
                                    onClick={() => openUserExtractions(v.deviceId!)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-medium bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 hover:text-white border border-blue-500/30 transition-all hover:scale-105"
                                    title="View all extractions and open Scan, Overlay, Result, or Metadata directly in a new tab"
                                  >
                                    <Folder className="w-3 h-3 text-blue-400" />
                                    <span>View Scans ({extractions})</span>
                                  </button>
                                )}

                                {isActive && (
                                  <div className="flex flex-col gap-0.5 text-[9px] text-slate-400">
                                    {extractions > 0 && (
                                      <span>⚡ {extractions} extraction{extractions !== 1 ? "s" : ""}</span>
                                    )}
                                    {ttsPlays > 0 && (
                                      <span>🔊 {ttsPlays} audio play{ttsPlays !== 1 ? "s" : ""}</span>
                                    )}
                                    {copies > 0 && (
                                      <span>📋 {copies} cop{copies !== 1 ? "ies" : "y"}</span>
                                    )}
                                    {downloads > 0 && (
                                      <span>⬇️ {downloads} download{downloads !== 1 ? "s" : ""}</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Current IP & History */}
                        <td className="py-3 px-4 font-mono">
                          <div className="flex flex-col gap-1">
                            <span className="font-medium text-slate-200">{v.ip}</span>
                            {hasMultipleIps && (
                              <div
                                className="inline-flex items-center gap-1 text-[10px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded"
                                title={`All IPs used by this device: ${v.previousIps}`}
                              >
                                <History className="w-2.5 h-2.5" />
                                {prevIps.length} IPs recorded
                              </div>
                            )}
                          </div>
                        </td>
                        {/* Browser & OS */}
                        <td className="py-3 px-4">
                          <div className="flex flex-col gap-0.5">
                            <span className="font-medium text-sky-300 text-[11px]">
                              {getBrowserDisplay(v)}
                            </span>
                            <span className="text-[10px] text-slate-500">{getOsDisplay(v)}</span>
                          </div>
                        </td>

                        {/* Location */}
                        <td className="py-3 px-4">
                          {(() => {
                            const cDetails = getCountryDetails(v.country);
                            return (
                              <div className="flex items-start gap-2">
                                <span className="text-base shrink-0 mt-0.5" role="img" aria-label={cDetails.name}>
                                  {cDetails.flag}
                                </span>
                                <div className="flex flex-col">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-slate-100 text-xs">
                                      {cDetails.name}
                                    </span>
                                    {cDetails.code !== "Unknown" && (
                                      <span className="text-[10px] text-slate-500 font-mono">
                                        ({cDetails.code})
                                      </span>
                                    )}
                                  </div>
                                  {v.city && v.city !== "Unknown" ? (
                                    <span className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
                                      <MapPin className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                                      {v.city}{v.region ? `, Region ${v.region}` : ""}
                                    </span>
                                  ) : v.region ? (
                                    <span className="text-[10px] text-slate-500 font-mono mt-0.5">
                                      Region: {v.region}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })()}
                        </td>

                        {/* Visits */}
                        <td className="py-3 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                            {v.visits || 1} {Number(v.visits) === 1 ? "visit" : "visits"}
                          </span>
                        </td>

                        {/* First Seen */}
                        <td className="py-3 px-4 text-slate-400">
                          <div className="flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-500" />
                            {formatDate(v.firstSeen || v.lastSeen)}
                          </div>
                        </td>

                        {/* Last Seen */}
                        <td className="py-3 px-4 text-slate-300 font-medium">
                          <div className="flex items-center gap-1">
                            <Clock className="w-3 h-3 text-indigo-400" />
                            {formatDate(v.lastSeen)}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>

            {/* Pagination Controls */}
            {totalFiltered > 0 && (
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 border-t border-slate-800/60 bg-slate-950/40">
                {/* Page size selector */}
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span>Rows per page:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="bg-slate-900 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-indigo-500"
                  >
                    {[25, 50, 100, 250].map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Page info + prev/next */}
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span>
                    {(currentPage - 1) * pageSize + 1}–
                    {Math.min(currentPage * pageSize, totalFiltered)}{" "}
                    of {totalFiltered.toLocaleString()} users
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() =>
                        setCurrentPage((p) => Math.max(1, p - 1))
                      }
                      disabled={currentPage === 1}
                      className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-3 py-1 rounded-lg bg-slate-900 border border-slate-700 font-mono text-slate-200">
                      {currentPage} / {totalPages}
                    </span>
                    <button
                      onClick={() =>
                        setCurrentPage((p) => Math.min(totalPages, p + 1))
                      }
                      disabled={currentPage === totalPages}
                      className="p-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:border-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Reset Data Warning Confirmation Modal */}
      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-slate-900 border border-rose-500/30 rounded-2xl p-6 shadow-2xl shadow-rose-950/50 space-y-5">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-rose-500/15 border border-rose-500/30 rounded-xl text-rose-400 shrink-0">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-white tracking-tight">
                  Reset All Analytics & Telemetry Data?
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  This action is <strong className="text-rose-400 font-semibold">permanent and irreversible</strong>. All historical records in Redis will be completely wiped.
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl text-xs text-slate-300 space-y-2">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-rose-400/90">
                ⚠️ What will be permanently erased:
              </div>
              <ul className="list-disc list-inside space-y-1.5 text-slate-300 text-xs">
                <li>
                  All <strong>{humanCount.toLocaleString()} verified human users</strong> & {stats?.totalUniqueVisitors.toLocaleString() || 0} network IP logs
                </li>
                <li>
                  All <strong>{(stats?.totalExtractions ?? 0).toLocaleString()} Braille image extractions</strong> & {(stats?.totalTtsPlays ?? 0).toLocaleString()} audio plays
                </li>
                <li>
                  All <strong>{(stats?.totalVisits ?? 0).toLocaleString()} page visits</strong> & accumulated session durations
                </li>
                <li>
                  All geographic footprint data across <strong>{sortedCountries.length} countries</strong> & traffic source attributions
                </li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                disabled={isResetting}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-xl transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeResetDatabase}
                disabled={isResetting}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold rounded-xl flex items-center gap-2 transition-colors disabled:opacity-50 shadow-lg shadow-rose-600/25"
              >
                {isResetting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Wiping Database...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    Yes, Reset All Data
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1-Click Extraction Files Viewer Modal */}
      {viewerDeviceId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setViewerDeviceId(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between p-5 border-b border-slate-800 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Folder className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>User Extractions</span>
                </h3>
                <p className="text-[11px] text-slate-400 font-mono truncate mt-0.5">
                  {viewerDeviceId}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`https://supabase.com/dashboard/project/dihqttparfhiodwppsco/storage/files/buckets/braille-uploads?path=users%2F${encodeURIComponent(
                    viewerDeviceId.replace(/[^a-zA-Z0-9_-]/g, "_")
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
                  title="Open raw folder in Supabase Storage"
                >
                  <span>Supabase</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setViewerDeviceId(null)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
                  aria-label="Close extractions viewer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-3 custom-scrollbar">
              {viewerLoading ? (
                <div className="py-12 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-blue-400" />
                  <span>Loading extraction files...</span>
                </div>
              ) : viewerError ? (
                <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                  {viewerError}
                </div>
              ) : viewerExtractions.length === 0 ? (
                <div className="py-10 text-center text-slate-500 text-xs">
                  No extraction folders found in Supabase for this device.
                </div>
              ) : (
                viewerExtractions.map((item) => (
                  <div
                    key={item.folderName}
                    className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 hover:border-slate-700 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-white">
                          Extraction #{item.extractionNumber || "?"}
                        </span>
                        {item.timestampLabel && (
                          <span className="text-[10px] font-mono text-slate-400 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded-md">
                            {item.timestampLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-mono text-slate-500 truncate mt-0.5">
                        {item.folderName}
                      </p>
                    </div>

                    <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                      {item.scanUrl && (
                        <a
                          href={item.scanUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-blue-600/20 hover:bg-blue-600/35 text-blue-300 hover:text-white border border-blue-500/30 transition-colors"
                        >
                          <ImageIcon className="w-3 h-3" />
                          <span>Scan</span>
                        </a>
                      )}
                      {item.overlayUrl ? (
                        <a
                          href={item.overlayUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 hover:text-white border border-emerald-500/30 transition-colors"
                        >
                          <ScanLine className="w-3 h-3" />
                          <span>Overlay</span>
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10px] text-slate-600 bg-slate-900/60 border border-slate-800/80">
                          No Overlay
                        </span>
                      )}
                      {item.resultUrl && (
                        <a
                          href={item.resultUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-amber-600/20 hover:bg-amber-600/35 text-amber-300 hover:text-white border border-amber-500/30 transition-colors"
                        >
                          <FileText className="w-3 h-3" />
                          <span>Result</span>
                        </a>
                      )}
                      {item.metadataUrl && (
                        <a
                          href={item.metadataUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-purple-600/20 hover:bg-purple-600/35 text-purple-300 hover:text-white border border-purple-500/30 transition-colors"
                        >
                          <FileJson className="w-3 h-3" />
                          <span>Metadata</span>
                        </a>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
