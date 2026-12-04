import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MonthSnapshot, SimulationResult, ThemeMode } from "../types";
import {
  formatCompactCurrency,
  formatCurrency,
  formatMonthLabel,
  LOAN_COLORS,
} from "../utils/format";

interface ChartsSectionProps {
  result: SimulationResult;
  theme: ThemeMode;
}

type HorizonMode = "avalanche" | "2y" | "5y" | "full" | "custom";

function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

interface BarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fill?: string;
}

/** Snap stacked bar edges to physical device pixels so subpixel anti-aliasing never blurs or shifts edges at any DPI. */
function renderAlignedBarShape(rawProps: unknown): React.ReactElement {
  const { x = 0, y = 0, width = 0, height = 0, fill } = (rawProps ?? {}) as BarShapeProps;
  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const rx = Math.round(x * dpr) / dpr;
  const rw = Math.round((x + width) * dpr) / dpr - rx;
  const ryTop = Math.round(y * dpr) / dpr;
  const ryBot = Math.round((y + height) * dpr) / dpr;
  const minPx = 1 / dpr;
  const rh = height > 0.25 ? Math.max(minPx, ryBot - ryTop) : Math.max(0, ryBot - ryTop);
  if (rw <= 0 || rh <= 0) {
    return <g />;
  }
  return (
    <rect
      className="recharts-rectangle"
      x={rx}
      y={ryTop}
      width={rw}
      height={rh}
      fill={fill}
      stroke="none"
      shapeRendering="crispEdges"
    />
  );
}

interface WindowOption {
  idx: number;
  month: string;
  label: string;
}

interface MonthWindowState {
  maxStartIdx: number;
  defaultStartIdx: number;
  activeStartIdx: number;
  optionsByYear: Map<number, WindowOption[]>;
  months: MonthSnapshot[];
  rangeLabel: string;
}

function computeMonthWindow(
  schedule: MonthSnapshot[],
  windowSize: number,
  selectedStartMonth: string | null
): MonthWindowState {
  const maxStartIdx = Math.max(0, schedule.length - windowSize);

  let defaultStartIdx = 0;
  if (schedule.length > 0) {
    const nowYM = currentYearMonth();
    const upcomingIdx = schedule.findIndex((s) => s.month >= nowYM);
    defaultStartIdx =
      upcomingIdx === -1 ? maxStartIdx : Math.min(upcomingIdx, maxStartIdx);
  }

  let activeStartIdx = defaultStartIdx;
  if (schedule.length > 0 && selectedStartMonth) {
    const found = schedule.findIndex((s) => s.month === selectedStartMonth);
    if (found !== -1) {
      activeStartIdx = Math.min(found, maxStartIdx);
    }
  }

  const optionsByYear = new Map<number, WindowOption[]>();
  if (schedule.length > 0) {
    for (let i = 0; i <= maxStartIdx; i++) {
      const startSnap = schedule[i];
      const endSnap = schedule[Math.min(i + windowSize - 1, schedule.length - 1)];
      const label =
        startSnap.month === endSnap.month
          ? formatMonthLabel(startSnap.month)
          : `${formatMonthLabel(startSnap.month)} – ${formatMonthLabel(endSnap.month)}`;
      const list = optionsByYear.get(startSnap.year) ?? [];
      list.push({ idx: i, month: startSnap.month, label });
      optionsByYear.set(startSnap.year, list);
    }
  }

  const months = schedule.slice(activeStartIdx, activeStartIdx + windowSize);
  const rangeLabel =
    months.length > 0
      ? months.length === 1
        ? formatMonthLabel(months[0].month)
        : `${formatMonthLabel(months[0].month)} – ${formatMonthLabel(
            months[months.length - 1].month
          )}`
      : "No months";

  return {
    maxStartIdx,
    defaultStartIdx,
    activeStartIdx,
    optionsByYear,
    months,
    rangeLabel,
  };
}

interface MonthRangeSelectorProps {
  schedule: MonthSnapshot[];
  windowSize: number;
  windowState: MonthWindowState;
  selectedStartMonth: string | null;
  onChangeStartMonth: (month: string | null) => void;
  ariaLabel: string;
}

const MonthRangeSelector: React.FC<MonthRangeSelectorProps> = ({
  schedule,
  windowSize,
  windowState,
  selectedStartMonth,
  onChangeStartMonth,
  ariaLabel,
}) => {
  if (schedule.length === 0) return null;
  const { activeStartIdx, maxStartIdx, defaultStartIdx, optionsByYear } = windowState;
  const stepLabel = windowSize === 24 ? "2 years (24 months)" : "12 months";

  return (
    <div className="chart-range-bar">
      <div className="allocation-range-controls" role="group" aria-label={ariaLabel}>
        <button
          type="button"
          className="btn btn-sm allocation-arrow-btn"
          title={`Previous ${stepLabel}`}
          aria-label={`Previous ${stepLabel}`}
          disabled={activeStartIdx <= 0}
          onClick={() => {
            const prevIdx = Math.max(0, activeStartIdx - windowSize);
            onChangeStartMonth(schedule[prevIdx]?.month ?? null);
          }}
        >
          <ChevronLeft size={15} />
        </button>

        <select
          className="select allocation-range-select"
          aria-label={`Choose ${stepLabel} range`}
          value={schedule[activeStartIdx]?.month ?? ""}
          onChange={(e) => onChangeStartMonth(e.target.value || null)}
        >
          {Array.from(optionsByYear.entries()).map(([yr, opts]) => (
            <optgroup key={yr} label={String(yr)}>
              {opts.map((opt) => (
                <option key={opt.month} value={opt.month}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        <button
          type="button"
          className="btn btn-sm allocation-arrow-btn"
          title={`Next ${stepLabel}`}
          aria-label={`Next ${stepLabel}`}
          disabled={activeStartIdx >= maxStartIdx}
          onClick={() => {
            const nextIdx = Math.min(maxStartIdx, activeStartIdx + windowSize);
            onChangeStartMonth(schedule[nextIdx]?.month ?? null);
          }}
        >
          <ChevronRight size={15} />
        </button>

        {selectedStartMonth !== null && activeStartIdx !== defaultStartIdx && (
          <button
            type="button"
            className="btn btn-sm"
            title={`Jump back to closest ${stepLabel} range`}
            onClick={() => onChangeStartMonth(null)}
          >
            Closest
          </button>
        )}
      </div>
    </div>
  );
};

export const ChartsSection: React.FC<ChartsSectionProps> = ({ result, theme }) => {
  const { avalanche_schedule, baseline_schedule, loan_summaries, config } = result;
  const [horizonMode, setHorizonMode] = useState<HorizonMode>("avalanche");
  const [customRange, setCustomRange] = useState<[number, number]>([0, 0]);
  const [allocationStartMonth, setAllocationStartMonth] = useState<string | null>(null);
  const [cashflowStartMonth, setCashflowStartMonth] = useState<string | null>(null);
  const isDark = theme === "dark";
  const gridStroke = isDark ? "#334155" : "#e2e8f0";
  const tickColor = isDark ? "#94a3b8" : "#64748b";
  const tooltipStyle: React.CSSProperties = {
    borderRadius: 10,
    borderColor: isDark ? "#334155" : "#cbd5e1",
    backgroundColor: isDark ? "#111827" : "#ffffff",
    color: isDark ? "#f1f5f9" : "#0f172a",
    fontSize: "0.82rem",
  };

  const maxTotalLen = Math.max(avalanche_schedule.length, baseline_schedule.length);
  const maxIdx = Math.max(0, maxTotalLen - 1);

  const presetRange = useMemo<[number, number]>(() => {
    if (maxTotalLen === 0) return [0, 0];
    if (horizonMode === "2y") return [0, Math.min(maxIdx, 23)];
    if (horizonMode === "5y") return [0, Math.min(maxIdx, 59)];
    if (horizonMode === "avalanche") {
      const avLen = avalanche_schedule.length || maxTotalLen;
      return [0, Math.min(maxIdx, avLen + 2)];
    }
    return [0, maxIdx];
  }, [horizonMode, maxTotalLen, maxIdx, avalanche_schedule.length]);

  const [rangeStart, rangeEnd] = useMemo<[number, number]>(() => {
    if (maxTotalLen === 0) return [0, 0];
    if (horizonMode !== "custom") return presetRange;
    const clampedStart = Math.max(0, Math.min(customRange[0], maxIdx));
    const clampedEnd = Math.max(clampedStart, Math.min(customRange[1], maxIdx));
    return [clampedStart, clampedEnd];
  }, [horizonMode, presetRange, customRange, maxTotalLen, maxIdx]);

  const handleSelectPreset = (mode: Exclude<HorizonMode, "custom">) => {
    setHorizonMode(mode);
  };

  const handleRangeStartChange = (nextStart: number) => {
    const safeEnd = Math.max(rangeEnd, Math.min(maxIdx, nextStart + 1));
    const safeStart = Math.min(nextStart, safeEnd - (maxIdx > 0 ? 1 : 0));
    setCustomRange([Math.max(0, safeStart), safeEnd]);
    setHorizonMode("custom");
  };

  const handleRangeEndChange = (nextEnd: number) => {
    const safeStart = Math.min(rangeStart, Math.max(0, nextEnd - 1));
    const safeEnd = Math.max(nextEnd, safeStart + (maxIdx > 0 ? 1 : 0));
    setCustomRange([safeStart, Math.min(maxIdx, safeEnd)]);
    setHorizonMode("custom");
  };

  const gradLabel = config.graduation_month
    ? formatMonthLabel(config.graduation_month)
    : null;

  const trajectoryData = useMemo(() => {
    if (maxTotalLen === 0) return [];

    const windowLen = rangeEnd - rangeStart + 1;
    // Sample chronologically if the selected window is very long, while preserving key milestones
    const step = windowLen > 120 ? Math.ceil(windowLen / 120) : 1;
    const indexSet = new Set<number>();
    for (let i = rangeStart; i <= rangeEnd; i += step) {
      indexSet.add(i);
    }
    indexSet.add(rangeEnd);

    // Ensure the exact Avalanche payoff month and Graduation month are included if within window
    const avPayoffIdx = avalanche_schedule.length - 1;
    if (avPayoffIdx >= rangeStart && avPayoffIdx <= rangeEnd) {
      indexSet.add(avPayoffIdx);
    }
    if (config.graduation_month) {
      for (let i = rangeStart; i <= rangeEnd; i++) {
        const ym = avalanche_schedule[i]?.month ?? baseline_schedule[i]?.month;
        if (ym === config.graduation_month) {
          indexSet.add(i);
          break;
        }
      }
    }

    const sortedIndices = Array.from(indexSet).sort((a, b) => a - b);

    return sortedIndices.map((i) => {
      const av = avalanche_schedule[i];
      const base = baseline_schedule[i];
      const ym = av?.month ?? base?.month ?? "";
      return {
        month: ym,
        label: formatMonthLabel(ym),
        avalanche: av ? av.total_ending_balance : 0,
        baseline: base ? base.total_ending_balance : 0,
      };
    });
  }, [maxTotalLen, rangeStart, rangeEnd, avalanche_schedule, baseline_schedule, config.graduation_month]);

  const startDateLabel = trajectoryData[0]?.label ?? "";
  const endDateLabel = trajectoryData[trajectoryData.length - 1]?.label ?? "";
  const windowMonthsCount = maxTotalLen > 0 ? rangeEnd - rangeStart + 1 : 0;

  const gradIndex = gradLabel
    ? trajectoryData.findIndex((d) => d.label === gradLabel)
    : -1;
  const hasGradInTrajectory = gradIndex !== -1;

  // Position the Graduation label inside the chart so it never clips off the edges
  const gradLabelPosition =
    gradIndex >= trajectoryData.length * 0.72 ? "insideTopLeft" : "insideTopRight";

  // 12-Month Payment Allocation windowing (defaults to closest 12-month range)
  const allocationWindow = useMemo(
    () => computeMonthWindow(avalanche_schedule, 12, allocationStartMonth),
    [avalanche_schedule, allocationStartMonth]
  );

  const allocationData = allocationWindow.months.map((snap) => {
    const row: Record<string, string | number> = {
      month: formatMonthLabel(snap.month),
    };
    loan_summaries.forEach((ls) => {
      row[ls.loan_id] = 0;
    });
    snap.loans.forEach((ld) => {
      row[ld.loan_id] = ld.recommended_payment;
    });
    return row;
  });

  // 24-Month (2-Year) Principal vs Interest windowing (defaults to closest 24-month range)
  const cashflowWindow = useMemo(
    () => computeMonthWindow(avalanche_schedule, 24, cashflowStartMonth),
    [avalanche_schedule, cashflowStartMonth]
  );

  const cashflowData = cashflowWindow.months.map((snap) => ({
    month: formatMonthLabel(snap.month),
    Principal: snap.total_paid_to_principal,
    Interest: snap.total_paid_to_interest,
  }));

  // Daily interest ($/day) across the Avalanche trajectory, showing how it drops as principal shrinks
  const dailyStep =
    avalanche_schedule.length > 96 ? Math.ceil(avalanche_schedule.length / 96) : 1;
  const dailyData = avalanche_schedule
    .filter((_, idx) => idx % dailyStep === 0 || idx === avalanche_schedule.length - 1)
    .map((snap) => ({
      month: formatMonthLabel(snap.month),
      dailyInterest: snap.total_daily_interest,
    }));

  return (
    <div className="charts-grid">
      {/* Chart 1: Debt Trajectory */}
      <section className="card chart-card-full">
        <div className="card-header" style={{ marginBottom: 4, flexWrap: "wrap" }}>
          <div>
            <h3 className="card-title">
              Remaining Balance Trajectory: Debt Avalanche vs. Minimum-Only
            </h3>
            <p className="chart-subtitle" style={{ margin: "2px 0 0" }}>
              Use the presets or drag the zoom slider below the chart to inspect any timeframe.
            </p>
          </div>

          <div className="year-pills" role="group" aria-label="Trajectory zoom range">
            <button
              type="button"
              className={`year-pill ${horizonMode === "avalanche" ? "active" : ""}`}
              onClick={() => handleSelectPreset("avalanche")}
            >
              Avalanche Payoff
            </button>
            <button
              type="button"
              className={`year-pill ${horizonMode === "2y" ? "active" : ""}`}
              onClick={() => handleSelectPreset("2y")}
            >
              2 Years
            </button>
            <button
              type="button"
              className={`year-pill ${horizonMode === "5y" ? "active" : ""}`}
              onClick={() => handleSelectPreset("5y")}
            >
              5 Years
            </button>
            <button
              type="button"
              className={`year-pill ${horizonMode === "full" ? "active" : ""}`}
              onClick={() => handleSelectPreset("full")}
            >
              Full Min-Only ({maxTotalLen}m)
            </button>
          </div>
        </div>

        <div style={{ width: "100%", height: 320 }}>
          <ResponsiveContainer>
            <AreaChart
              data={trajectoryData}
              margin={{ top: 18, right: 24, left: 6, bottom: 8 }}
            >
              <defs>
                <linearGradient id="gradAv" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="gradBase" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#94a3b8" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#94a3b8" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: tickColor }}
                minTickGap={34}
                padding={{ left: 12, right: 12 }}
              />
              <YAxis
                tickFormatter={formatCompactCurrency}
                tick={{ fontSize: 11, fill: tickColor }}
                width={60}
              />
              <Tooltip
                formatter={(value: number, name: string) => [
                  formatCurrency(value),
                  name === "avalanche" ? "Debt Avalanche" : "Minimum-Only Baseline",
                ]}
                contentStyle={tooltipStyle}
              />
              <Legend
                verticalAlign="top"
                height={28}
                formatter={(value) =>
                  value === "avalanche" ? "Debt Avalanche Plan" : "Minimum-Only Baseline"
                }
              />
              {hasGradInTrajectory && gradLabel && (
                <ReferenceLine
                  x={gradLabel}
                  stroke="#7c3aed"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  label={{
                    value: `Grad (${gradLabel})`,
                    position: gradLabelPosition,
                    fill: "#6d28d9",
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                />
              )}
              <Area
                type="monotone"
                dataKey="baseline"
                stroke="#94a3b8"
                strokeWidth={2}
                strokeDasharray="5 5"
                fill="url(#gradBase)"
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="avalanche"
                stroke="#2563eb"
                strokeWidth={2.5}
                fill="url(#gradAv)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {maxIdx > 0 && (
          <div className="trajectory-slider-panel">
            <div className="trajectory-slider-meta">
              <span className="trajectory-date-pill">
                From <strong>{startDateLabel}</strong>
              </span>
              <div className="trajectory-window-info">
                <span className="tabular">
                  {windowMonthsCount} {windowMonthsCount === 1 ? "month" : "months"} selected
                </span>
                {horizonMode === "custom" && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleSelectPreset("avalanche")}
                    title="Reset zoom to Avalanche payoff"
                  >
                    <RotateCcw size={12} />
                    Reset
                  </button>
                )}
              </div>
              <span className="trajectory-date-pill">
                To <strong>{endDateLabel}</strong>
              </span>
            </div>

            <div className="dual-range-wrap" aria-label="Trajectory month range slider">
              <div className="dual-range-track" />
              <div
                className="dual-range-fill"
                style={{
                  left: `${(rangeStart / maxIdx) * 100}%`,
                  width: `${((rangeEnd - rangeStart) / maxIdx) * 100}%`,
                }}
              />
              <input
                type="range"
                className="dual-range-input"
                aria-label="Trajectory start month"
                min={0}
                max={maxIdx}
                value={rangeStart}
                onChange={(e) => handleRangeStartChange(Number(e.target.value))}
              />
              <input
                type="range"
                className="dual-range-input"
                aria-label="Trajectory end month"
                min={0}
                max={maxIdx}
                value={rangeEnd}
                onChange={(e) => handleRangeEndChange(Number(e.target.value))}
              />
            </div>
          </div>
        )}
      </section>

      {/* Chart 2: 12-Month Payment Allocation by Loan */}
      <section className="card">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <div>
            <h3 className="card-title">12-Month Payment Allocation by Loan</h3>
            <p className="chart-subtitle" style={{ margin: "2px 0 0" }}>
              Exact monthly dollars routed to each loan ({allocationWindow.rangeLabel}).
            </p>
          </div>
        </div>

        <MonthRangeSelector
          schedule={avalanche_schedule}
          windowSize={12}
          windowState={allocationWindow}
          selectedStartMonth={allocationStartMonth}
          onChangeStartMonth={setAllocationStartMonth}
          ariaLabel="12-month allocation range selector"
        />

        <div style={{ width: "100%", height: 280 }}>
          <ResponsiveContainer>
            <BarChart
              data={allocationData}
              barCategoryGap="22%"
              maxBarSize={38}
              margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: tickColor }}
                minTickGap={8}
              />
              <YAxis
                tickFormatter={formatCompactCurrency}
                tick={{ fontSize: 11, fill: tickColor }}
                width={52}
              />
              <Tooltip
                formatter={(value: number, name: string) => [formatCurrency(value), name]}
                contentStyle={tooltipStyle}
              />
              <Legend wrapperStyle={{ fontSize: "0.75rem" }} />
              {loan_summaries.map((ls, idx) => (
                <Bar
                  key={ls.loan_id}
                  dataKey={ls.loan_id}
                  name={ls.loan_name}
                  stackId="a"
                  fill={LOAN_COLORS[idx % LOAN_COLORS.length]}
                  shape={renderAlignedBarShape}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Chart 3: Principal vs Interest Paid (24-Month / 2-Year Range) */}
      <section className="card">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <div>
            <h3 className="card-title">Principal vs. Interest Breakdown (24 Mos)</h3>
            <p className="chart-subtitle" style={{ margin: "2px 0 0" }}>
              Portion of each monthly payment reducing principal versus covering interest (
              {cashflowWindow.rangeLabel}).
            </p>
          </div>
        </div>

        <MonthRangeSelector
          schedule={avalanche_schedule}
          windowSize={24}
          windowState={cashflowWindow}
          selectedStartMonth={cashflowStartMonth}
          onChangeStartMonth={setCashflowStartMonth}
          ariaLabel="24-month principal vs interest range selector"
        />

        <div style={{ width: "100%", height: 280 }}>
          <ResponsiveContainer>
            <BarChart
              data={cashflowData}
              barCategoryGap="22%"
              maxBarSize={28}
              margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 10, fill: tickColor }}
                minTickGap={18}
              />
              <YAxis
                tickFormatter={formatCompactCurrency}
                tick={{ fontSize: 11, fill: tickColor }}
                width={52}
              />
              <Tooltip
                formatter={(value: number, name: string) => [formatCurrency(value), name]}
                contentStyle={tooltipStyle}
              />
              <Legend wrapperStyle={{ fontSize: "0.75rem" }} />
              <Bar
                dataKey="Principal"
                stackId="cf"
                fill="#059669"
                shape={renderAlignedBarShape}
              />
              <Bar
                dataKey="Interest"
                stackId="cf"
                fill="#f59e0b"
                shape={renderAlignedBarShape}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Chart 4: Daily Interest Accrual Over Time */}
      <section className="card chart-card-full">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <h3 className="card-title">
            Total Daily Interest Accrual Over Time ($/day)
          </h3>
        </div>
        <p className="chart-subtitle">
          Tracks how daily interest charges shrink as principal is paid down (and rises when subsidized loans exit grace into repayment).
        </p>

        <div style={{ width: "100%", height: 240 }}>
          <ResponsiveContainer>
            <AreaChart data={dailyData} margin={{ top: 10, right: 20, left: 6, bottom: 0 }}>
              <defs>
                <linearGradient id="gradDaily" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#7c3aed" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11, fill: tickColor }}
                minTickGap={24}
              />
              <YAxis
                tickFormatter={(v: number) => `$${v.toFixed(2)}`}
                tick={{ fontSize: 11, fill: tickColor }}
                width={58}
              />
              <Tooltip
                formatter={(value: number) => [`$${value.toFixed(2)}/day`, "Total Daily Interest"]}
                contentStyle={tooltipStyle}
              />
              <Area
                type="monotone"
                dataKey="dailyInterest"
                stroke="#7c3aed"
                strokeWidth={2.2}
                fill="url(#gradDaily)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Loan-by-Loan Payoff Summary Cards */}
      <section className="card chart-card-full">
        <div className="card-header">
          <h3 className="card-title">Per-Loan Payoff Roadmap (Avalanche Order)</h3>
        </div>
        <div className="table-wrap">
          <table className="data-table tabular">
            <thead>
              <tr>
                <th>Loan</th>
                <th>Type</th>
                <th>Current Status</th>
                <th className="text-right">Stated APR</th>
                <th className="text-right">Initial $/day</th>
                <th className="text-right">Initial Balance</th>
                <th className="text-right">Month 1 Payment</th>
                <th className="text-right">Interest Paid</th>
                <th className="text-right">Sub Covered</th>
                <th className="text-right">Payoff Date</th>
              </tr>
            </thead>
            <tbody>
              {loan_summaries.map((ls, idx) => (
                <tr key={ls.loan_id}>
                  <td style={{ fontWeight: 700 }}>
                    <span
                      style={{
                        display: "inline-block",
                        width: 9,
                        height: 9,
                        borderRadius: 99,
                        background: LOAN_COLORS[idx % LOAN_COLORS.length],
                        marginRight: 8,
                      }}
                    />
                    {ls.loan_name}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        ls.loan_type === "subsidized" ? "badge-sub" : "badge-unsub"
                      }`}
                    >
                      {ls.loan_type === "subsidized" ? "Subsidized" : "Unsubsidized"}
                    </span>
                  </td>
                  <td>
                    <span className="badge badge-neutral">{ls.first_month_status}</span>
                  </td>
                  <td className="text-right">{ls.stated_apr.toFixed(2)}%</td>
                  <td className="text-right" style={{ color: "#6d28d9" }}>
                    ${ls.initial_daily_interest.toFixed(2)}/d
                  </td>
                  <td className="text-right">{formatCurrency(ls.initial_total_balance)}</td>
                  <td className="text-right" style={{ fontWeight: 700, color: "#2563eb" }}>
                    {formatCurrency(ls.first_month_payment)}
                  </td>
                  <td className="text-right">{formatCurrency(ls.total_interest_paid)}</td>
                  <td className="text-right" style={{ color: "#059669" }}>
                    {formatCurrency(ls.subsidized_interest_covered)}
                  </td>
                  <td className="text-right" style={{ fontWeight: 700 }}>
                    {ls.payoff_month
                      ? `${formatMonthLabel(ls.payoff_month)} (${ls.months_to_payoff}m)`
                      : "Unpaid"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
