import type {
  CachedSession,
  LoanInput,
  LoanProfile,
  PlanConfig,
  SimulationResult,
} from "./types";

interface PyWebviewApi {
  open_loan_file: () => Promise<{ filename: string; path: string; content: string } | null>;
  save_text_file: (
    defaultFilename: string,
    content: string,
    kind: "json" | "txt"
  ) => Promise<{ saved: boolean; path: string; filename: string } | null>;
  save_to_path: (
    filePath: string,
    content: string
  ) => Promise<{ saved: boolean; path: string; filename: string }>;
}

declare global {
  interface Window {
    pywebview?: {
      api?: PyWebviewApi;
    };
  }
}

export async function fetchSession(): Promise<CachedSession> {
  const resp = await fetch("/api/session");
  if (!resp.ok) throw new Error("Failed to load cached session");
  return resp.json();
}

export async function persistSession(session: CachedSession): Promise<CachedSession> {
  const resp = await fetch("/api/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(session),
  });
  if (!resp.ok) throw new Error("Failed to persist session");
  return resp.json();
}

export async function fetchSampleProfile(): Promise<LoanProfile> {
  const resp = await fetch("/api/sample-profile");
  if (!resp.ok) throw new Error("Failed to load sample profile");
  return resp.json();
}

export async function runSimulation(profile: LoanProfile): Promise<SimulationResult> {
  const resp = await fetch("/api/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: "Simulation error" }));
    throw new Error(err.detail || "Simulation failed");
  }
  return resp.json();
}

export async function calculateAccruedInterestToToday(
  loan: LoanInput,
  config: PlanConfig
): Promise<{
  accrued_interest: number;
  days_accruing: number;
  daily_interest_dollars: number;
}> {
  const resp = await fetch("/api/calculate-accrued-interest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ loan, config }),
  });
  if (!resp.ok) throw new Error("Failed to calculate accrued interest");
  return resp.json();
}

export async function importProfileText(
  content: string,
  filename?: string
): Promise<LoanProfile> {
  const resp = await fetch("/api/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content, filename, format_hint: "auto" }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: "Import error" }));
    throw new Error(err.detail || "Failed to parse imported file");
  }
  return resp.json();
}

export async function exportPayload(
  endpoint: "/api/export/profile-json" | "/api/export/profile-txt" | "/api/export/report-txt",
  profile: LoanProfile
): Promise<{ filename: string; content: string }> {
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!resp.ok) throw new Error("Export failed");
  return resp.json();
}

export function hasDesktopBridge(): boolean {
  return Boolean(window.pywebview?.api);
}

export async function openFileNativeOrBrowser(): Promise<{
  filename: string;
  path?: string;
  content: string;
} | null> {
  if (window.pywebview?.api) {
    const res = await window.pywebview.api.open_loan_file();
    if (!res) return null;
    return { filename: res.filename, path: res.path, content: res.content };
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,.txt";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const text = await file.text();
      resolve({ filename: file.name, content: text });
    };
    input.click();
  });
}

export async function saveDirectToPath(
  filePath: string,
  content: string
): Promise<{ path: string; filename: string } | null> {
  if (window.pywebview?.api?.save_to_path) {
    const res = await window.pywebview.api.save_to_path(filePath, content);
    return { path: res.path, filename: res.filename };
  }
  return null;
}

export async function saveFileNativeOrBrowser(
  defaultFilename: string,
  content: string,
  kind: "json" | "txt"
): Promise<{ path?: string; filename: string } | null> {
  if (window.pywebview?.api) {
    const res = await window.pywebview.api.save_text_file(defaultFilename, content, kind);
    if (!res) return null;
    return { path: res.path, filename: res.filename };
  }
  const blob = new Blob([content], {
    type: kind === "json" ? "application/json" : "text/plain",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultFilename;
  a.click();
  URL.revokeObjectURL(url);
  return { filename: defaultFilename };
}
