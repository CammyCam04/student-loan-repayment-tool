import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CalendarRange,
  CheckCircle2,
  Download,
  FileJson,
  FileText,
  FolderOpen,
  GraduationCap,
  Moon,
  RotateCcw,
  Save,
  Sun,
  Table2,
} from "lucide-react";
import {
  exportPayload,
  fetchSampleProfile,
  fetchSession,
  importProfileText,
  openFileNativeOrBrowser,
  persistSession,
  runSimulation,
  saveDirectToPath,
  saveFileNativeOrBrowser,
} from "./api";
import { AnnualPlanView } from "./components/AnnualPlanView";
import { ChartsSection } from "./components/ChartsSection";
import { KpiDashboard } from "./components/KpiDashboard";
import { LoanInputPanel } from "./components/LoanInputPanel";
import { ScheduleTable } from "./components/ScheduleTable";
import type {
  LoanInput,
  LoanProfile,
  MonthPaymentRecord,
  PlanConfig,
  SimulationResult,
  ThemeMode,
} from "./types";

type ActiveTab = "overview" | "annual" | "schedule";

interface ActiveFileLink {
  path: string;
  name: string;
  format: "json" | "txt";
}

function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

const DEFAULT_PROFILE: LoanProfile = {
  config: {
    monthly_budget: 850,
    start_month: currentYearMonth(),
    graduation_month: "2027-05",
    grace_period_months: 6,
    post_grace_deferment_months: 0,
    capitalize_at_repayment: false,
    interest_accrual_mode: "daily",
    autopay_enabled: false,
  },
  loans: [],
  payment_records: {},
};

export function App() {
  const [profile, setProfile] = useState<LoanProfile>(DEFAULT_PROFILE);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [activeFile, setActiveFile] = useState<ActiveFileLink | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem("sla_theme");
    return saved === "dark" ? "dark" : "light";
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const initializedRef = useRef(false);
  const sessionReadyRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  // Apply theme attribute to document root
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("sla_theme", theme);
  }, [theme]);

  // Restore last cached session on startup (falling back to sample profile if none exists)
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    fetchSession()
      .then(async (session) => {
        if (session.theme === "dark" || session.theme === "light") {
          setTheme(session.theme);
        }
        if (session.profile) {
          setProfile(session.profile);
          if (
            session.active_file_path &&
            session.active_file_name &&
            session.active_file_format
          ) {
            setActiveFile({
              path: session.active_file_path,
              name: session.active_file_name,
              format: session.active_file_format,
            });
          }
          sessionReadyRef.current = true;
          return;
        }
        const sample = await fetchSampleProfile();
        setProfile(sample);
        sessionReadyRef.current = true;
      })
      .catch(async () => {
        try {
          const sample = await fetchSampleProfile();
          setProfile(sample);
        } catch (err) {
          setErrorMsg(String(err));
        } finally {
          sessionReadyRef.current = true;
        }
      });
  }, []);

  // Debounced simulation recalculation and session auto-caching
  useEffect(() => {
    const timer = setTimeout(() => {
      runSimulation(profile)
        .then((sim) => {
          setResult(sim);
          setErrorMsg(null);
        })
        .catch((err) => {
          setErrorMsg(err instanceof Error ? err.message : "Simulation error");
        });

      if (sessionReadyRef.current) {
        persistSession({
          profile,
          active_file_path: activeFile?.path ?? null,
          active_file_name: activeFile?.name ?? null,
          active_file_format: activeFile?.format ?? null,
          theme,
        }).catch(() => {
          // Ignore transient cache write errors
        });
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [profile, activeFile, theme]);

  const handleLoadSample = async () => {
    try {
      const sample = await fetchSampleProfile();
      setProfile(sample);
      setActiveFile(null);
      showToast("Loaded sample student loan portfolio");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load sample");
    }
  };

  const handleImport = async () => {
    try {
      const file = await openFileNativeOrBrowser();
      if (!file) return;
      const parsed = await importProfileText(file.content, file.filename);
      setProfile(parsed);
      if (file.path) {
        const fmt: "json" | "txt" = file.filename.toLowerCase().endsWith(".txt")
          ? "txt"
          : "json";
        setActiveFile({ path: file.path, name: file.filename, format: fmt });
      } else {
        setActiveFile(null);
      }
      showToast(`Imported ${parsed.loans.length} loans from ${file.filename}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Import failed");
    }
  };

  const handleSaveProfile = async (
    kind: "json" | "txt",
    forceSaveAs = false
  ) => {
    const endpoint =
      kind === "json" ? "/api/export/profile-json" : "/api/export/profile-txt";
    try {
      const payload = await exportPayload(endpoint, profile);

      // Direct overwrite when saving back to the currently linked file of matching format
      if (!forceSaveAs && activeFile && activeFile.format === kind) {
        const direct = await saveDirectToPath(activeFile.path, payload.content);
        if (direct) {
          showToast(`Saved directly to ${direct.filename}`);
          return;
        }
      }

      const defaultName =
        activeFile && activeFile.format === kind ? activeFile.name : payload.filename;
      const saved = await saveFileNativeOrBrowser(defaultName, payload.content, kind);
      if (saved) {
        if (saved.path) {
          setActiveFile({ path: saved.path, name: saved.filename, format: kind });
        }
        showToast(`Saved ${saved.filename}`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save failed");
    }
  };

  const handleExportReport = async () => {
    try {
      const payload = await exportPayload("/api/export/report-txt", profile);
      const saved = await saveFileNativeOrBrowser(
        payload.filename,
        payload.content,
        "txt"
      );
      if (saved) {
        showToast(`Exported report: ${saved.filename}`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Export failed");
    }
  };

  const updateConfig = (nextConfig: PlanConfig) => {
    setProfile((prev) => ({ ...prev, config: nextConfig }));
  };

  const addLoan = (loan: LoanInput) => {
    setProfile((prev) => ({ ...prev, loans: [...prev.loans, loan] }));
  };

  const updateLoan = (updated: LoanInput) => {
    setProfile((prev) => ({
      ...prev,
      loans: prev.loans.map((l) => (l.id === updated.id ? updated : l)),
    }));
  };

  const deleteLoan = (id: string) => {
    setProfile((prev) => ({
      ...prev,
      loans: prev.loans.filter((l) => l.id !== id),
    }));
  };

  const recordMonthPayment = (month: string, record: MonthPaymentRecord) => {
    setProfile((prev) => ({
      ...prev,
      payment_records: {
        ...(prev.payment_records ?? {}),
        [month]: record,
      },
    }));
    showToast(
      record.mode === "suggested"
        ? `Marked ${month} as paid as suggested`
        : `Updated payment for ${month}`
    );
  };

  const clearMonthPayment = (month: string) => {
    setProfile((prev) => {
      const nextRecords = { ...(prev.payment_records ?? {}) };
      delete nextRecords[month];
      return { ...prev, payment_records: nextRecords };
    });
    showToast(`Reverted ${month} to planned schedule`);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <div className="brand-icon">
            <GraduationCap size={22} />
          </div>
          <div>
            <h1 className="topbar-title">Student Loan Debt Avalanche Optimizer</h1>
            <p className="topbar-sub">
              Subsidized & Unsubsidized · Graduation & Grace Timeline · Optimal Monthly Split
            </p>
          </div>
        </div>

        <div className="topbar-actions">
          {activeFile && (
            <span className="linked-file-pill" title={activeFile.path}>
              Linked: <strong>{activeFile.name}</strong>
              <button
                type="button"
                className="linked-file-clear"
                title="Unlink file"
                onClick={() => setActiveFile(null)}
              >
                ×
              </button>
            </span>
          )}

          <button type="button" className="btn btn-dark" onClick={handleLoadSample}>
            <RotateCcw size={15} />
            Sample
          </button>

          <button type="button" className="btn btn-dark" onClick={handleImport}>
            <FolderOpen size={15} />
            Import
          </button>

          {activeFile && (
            <button
              type="button"
              className="btn btn-primary"
              title={`Overwrite ${activeFile.path}`}
              onClick={() => handleSaveProfile(activeFile.format, false)}
            >
              <Save size={15} />
              Save
            </button>
          )}

          <button
            type="button"
            className="btn btn-dark"
            title={
              activeFile?.format === "json"
                ? `Overwrite ${activeFile.name}`
                : "Save profile as JSON"
            }
            onClick={() => handleSaveProfile("json", false)}
          >
            <FileJson size={15} />
            {activeFile?.format === "json" ? "Save JSON" : "Save JSON"}
          </button>

          <button
            type="button"
            className="btn btn-dark"
            title={
              activeFile?.format === "txt"
                ? `Overwrite ${activeFile.name}`
                : "Save profile as TXT"
            }
            onClick={() => handleSaveProfile("txt", false)}
          >
            <FileText size={15} />
            Save TXT
          </button>

          <button
            type="button"
            className="btn btn-emerald"
            onClick={handleExportReport}
          >
            <Download size={15} />
            Export Report
          </button>

          <button
            type="button"
            className="btn btn-dark"
            title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
          >
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      <main className="workspace">
        <LoanInputPanel
          config={profile.config}
          loans={profile.loans}
          onChangeConfig={updateConfig}
          onAddLoan={addLoan}
          onUpdateLoan={updateLoan}
          onDeleteLoan={deleteLoan}
        />

        <div className="main-content">
          {errorMsg && (
            <div className="alert alert-danger" role="alert">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{errorMsg}</span>
            </div>
          )}

          {result && result.warnings.length > 0 && (
            <div className="alert-stack">
              {result.warnings.map((w, idx) => (
                <div key={idx} className="alert alert-warning">
                  <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {result && <KpiDashboard kpis={result.kpis} />}

          <div className="tabs-bar">
            <div className="tab-group" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "overview"}
                className={`tab-btn ${activeTab === "overview" ? "active" : ""}`}
                onClick={() => setActiveTab("overview")}
              >
                <BarChart3 size={16} />
                Graphs & Payoff Roadmap
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "annual"}
                className={`tab-btn ${activeTab === "annual" ? "active" : ""}`}
                onClick={() => setActiveTab("annual")}
              >
                <CalendarRange size={16} />
                Visual Yearly Plan
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "schedule"}
                className={`tab-btn ${activeTab === "schedule" ? "active" : ""}`}
                onClick={() => setActiveTab("schedule")}
              >
                <Table2 size={16} />
                Full Amortization Table
              </button>
            </div>
          </div>

          {result && activeTab === "overview" && (
            <ChartsSection result={result} theme={theme} />
          )}
          {result && activeTab === "annual" && <AnnualPlanView result={result} />}
          {result && activeTab === "schedule" && (
            <ScheduleTable
              result={result}
              paymentRecords={profile.payment_records ?? {}}
              onRecordPayment={recordMonthPayment}
              onClearPayment={clearMonthPayment}
            />
          )}
        </div>
      </main>

      {toastMsg && (
        <div className="toast" role="status">
          <CheckCircle2 size={16} color="#34d399" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}

export default App;
