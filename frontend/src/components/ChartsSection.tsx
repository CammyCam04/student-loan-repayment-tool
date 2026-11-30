import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Brush,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SimulationResult, ThemeMode } from "../types";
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

type HorizonMode = "avalanche" | "2y" | "5y" | "full";

export const ChartsSection: React.FC<ChartsSectionProps> = ({ result, theme }) => {
  const { avalanche_schedule, baseline_schedule, loan_summaries, config } = result;
  const [horizonMode, setHorizonMode] = useState<HorizonMode>("avalanche");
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
  const brushFill = isDark ? "#1e293b" : "#f8fafc";

  const maxTotalLen = Math.max(avalanche_schedule.length, baseline_schedule.length);

  const horizonLen = useMemo(() => {
    if (maxTotalLen === 0) return 0;
    if (horizonMode === "2y") return Math.min(maxTotalLen, 24);
    if (horizonMode === "5y") return Math.min(maxTotalLen, 60);
    if (horizonMode === "avalanche") {
      const avLen = avalanche_schedule.length || maxTotalLen;
      return Math.min(maxTotalLen, avLen + 3);
    }
    return maxTotalLen;
  }, [horizonMode, maxTotalLen, avalanche_schedule.length]);

  const gradLabel = config.graduation_month
    ? formatMonthLabel(config.graduation_month)
    : null;

  const trajectoryData = useMemo(() => {
    if (horizonLen === 0) return [];

    // Sample chronologically if the selected horizon is very long, while preserving key milestones
    const step = horizonLen > 120 ? Math.ceil(horizonLen / 120) : 1;
    const indexSet = new Set<number>();
    for (let i = 0; i < horizonLen; i += step) {
      indexSet.add(i);
    }
    indexSet.add(horizonLen - 1);

    // Ensure the exact Avalanche payoff month and Graduation month are included in chronological order
    if (avalanche_schedule.length > 0 && avalanche_schedule.length - 1 < horizonLen) {
      indexSet.add(avalanche_schedule.length - 1);
    }
    if (config.graduation_month) {
      for (let i = 0; i < horizonLen; i++) {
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
  }, [horizonLen, avalanche_schedule, baseline_schedule, config.graduation_month]);

  const gradIndex = gradLabel
    ? trajectoryData.findIndex((d) => d.label === gradLabel)
    : -1;
  const hasGradInTrajectory = gradIndex !== -1;

  // Position the Graduation label inside the chart so it never clips off the edges
  const gradLabelPosition =
    gradIndex >= trajectoryData.length * 0.72 ? "insideTopLeft" : "insideTopRight";

  // First 12 months stacked allocation per loan
  const firstYearMonths = avalanche_schedule.slice(0, 12);
  const allocationData = firstYearMonths.map((snap) => {
    const row: Record<string, string | number> = {
      month: formatMonthLabel(snap.month),
    };
    snap.loans.forEach((ld) => {
      row[ld.loan_name] = ld.recommended_payment;
    });
    return row;
  });

  // Principal vs Interest per month (first 24 months)
  const cashflowData = avalanche_schedule.slice(0, 24).map((snap) => ({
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
              onClick={() => setHorizonMode("avalanche")}
            >
              Avalanche Payoff
            </button>
            <button
              type="button"
              className={`year-pill ${horizonMode === "2y" ? "active" : ""}`}
              onClick={() => setHorizonMode("2y")}
            >
              2 Years
            </button>
            <button
              type="button"
              className={`year-pill ${horizonMode === "5y" ? "active" : ""}`}
              onClick={() => setHorizonMode("5y")}
            >
              5 Years
            </button>
            <button
              type="button"
              className={`year-pill ${horizonMode === "full" ? "active" : ""}`}
              onClick={() => setHorizonMode("full")}
            >
              Full Min-Only ({maxTotalLen}m)
            </button>
          </div>
        </div>

        <div style={{ width: "100%", height: 350 }}>
          <ResponsiveContainer>
            <AreaChart
              key={`${horizonMode}-${horizonLen}`}
              data={trajectoryData}
              margin={{ top: 20, right: 24, left: 6, bottom: 6 }}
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
                minTickGap={28}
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
              />
              <Area
                type="monotone"
                dataKey="avalanche"
                stroke="#2563eb"
                strokeWidth={2.5}
                fill="url(#gradAv)"
              />
              {trajectoryData.length > 4 && (
                <Brush
                  dataKey="label"
                  height={24}
                  stroke="#3b82f6"
                  fill={brushFill}
                  travellerWidth={10}
                />
              )}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Chart 2: First 12 Months Payment Allocation by Loan */}
      <section className="card">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <h3 className="card-title">12-Month Payment Allocation by Loan</h3>
        </div>
        <p className="chart-subtitle">
          Exact monthly dollars routed to each loan over the next 12 months.
        </p>

        <div style={{ width: "100%", height: 280 }}>
          <ResponsiveContainer>
            <BarChart data={allocationData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis dataKey="month" tick={{ fontSize: 10, fill: tickColor }} />
              <YAxis
                tickFormatter={formatCompactCurrency}
                tick={{ fontSize: 11, fill: tickColor }}
                width={52}
              />
              <Tooltip
                formatter={(value: number) => formatCurrency(value)}
                contentStyle={tooltipStyle}
              />
              <Legend wrapperStyle={{ fontSize: "0.75rem" }} />
              {loan_summaries.map((ls, idx) => (
                <Bar
                  key={ls.loan_id}
                  dataKey={ls.loan_name}
                  stackId="a"
                  fill={LOAN_COLORS[idx % LOAN_COLORS.length]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Chart 3: Principal vs Interest Paid */}
      <section className="card">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <h3 className="card-title">Principal vs. Interest Breakdown (Next 24 Mos)</h3>
        </div>
        <p className="chart-subtitle">
          Portion of each monthly payment reducing principal versus covering interest.
        </p>

        <div style={{ width: "100%", height: 280 }}>
          <ResponsiveContainer>
            <BarChart data={cashflowData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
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
                formatter={(value: number) => formatCurrency(value)}
                contentStyle={tooltipStyle}
              />
              <Legend wrapperStyle={{ fontSize: "0.75rem" }} />
              <Bar dataKey="Principal" stackId="cf" fill="#059669" />
              <Bar dataKey="Interest" stackId="cf" fill="#f59e0b" />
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
