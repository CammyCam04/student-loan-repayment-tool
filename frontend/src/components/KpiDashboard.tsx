import React from "react";
import {
  CalendarCheck,
  Flame,
  PiggyBank,
  Scale,
  ShieldCheck,
  TrendingDown,
} from "lucide-react";
import type { KpiSummary } from "../types";
import { formatCurrency, formatMonthLabel } from "../utils/format";

interface KpiDashboardProps {
  kpis: KpiSummary;
}

export const KpiDashboard: React.FC<KpiDashboardProps> = ({ kpis }) => {
  return (
    <section className="kpi-grid" aria-label="Key Performance Indicators">
      {/* 1. Debt-Free Date */}
      <div className="kpi-card highlight-primary">
        <div className="kpi-top">
          <span>Debt-Free Date (Avalanche)</span>
          <CalendarCheck size={17} color="#2563eb" />
        </div>
        <div className="kpi-value tabular">
          {kpis.avalanche_paid_off
            ? formatMonthLabel(kpis.avalanche_payoff_month)
            : "Unpaid (>50 yrs)"}
        </div>
        <div className="kpi-sub tabular">
          {kpis.avalanche_months_to_payoff !== null ? (
            <>
              <strong>{kpis.avalanche_months_to_payoff} months</strong> total
              {kpis.months_saved > 0 && (
                <span style={{ color: "#059669", fontWeight: 700 }}>
                  {" "}
                  · {kpis.months_saved} mos faster than min-only
                </span>
              )}
              {(kpis.confirmed_months_count ?? 0) > 0 && (
                <div style={{ marginTop: 2, color: "#2563eb", fontWeight: 600 }}>
                  Includes {kpis.confirmed_months_count} recorded{" "}
                  {kpis.confirmed_months_count === 1 ? "month" : "months"}
                </div>
              )}
            </>
          ) : (
            "Increase monthly budget to reach full payoff"
          )}
        </div>
      </div>

      {/* 2. Interest Saved */}
      <div className="kpi-card highlight-emerald">
        <div className="kpi-top">
          <span>Interest Saved vs. Min-Only</span>
          <PiggyBank size={17} color="#059669" />
        </div>
        <div className="kpi-value tabular" style={{ color: "#059669" }}>
          {formatCurrency(kpis.interest_saved)}
        </div>
        <div className="kpi-sub tabular">
          Avalanche interest: <strong>{formatCurrency(kpis.avalanche_total_interest_paid)}</strong>
          {" · "}Min-only:{" "}
          <span>{formatCurrency(kpis.baseline_total_interest_paid)}</span>
        </div>
      </div>

      {/* 3. Optimal Target This Month */}
      <div className="kpi-card">
        <div className="kpi-top">
          <span>Current Avalanche Target</span>
          <Flame size={17} color="#ea580c" />
        </div>
        <div
          className="kpi-value"
          style={{ fontSize: "1.18rem", lineHeight: 1.25, paddingTop: 2 }}
        >
          {kpis.first_avalanche_target_name ?? "Minimums Only / Complete"}
        </div>
        <div className="kpi-sub tabular">
          {kpis.first_avalanche_target_apr !== null ? (
            <>
              Highest active APR: <strong>{kpis.first_avalanche_target_apr.toFixed(2)}%</strong> ·{" "}
              Extra power: <strong>{formatCurrency(kpis.first_month_extra_avalanche)}/mo</strong>
            </>
          ) : (
            `Budget: ${formatCurrency(kpis.monthly_budget)}/mo`
          )}
        </div>
      </div>

      {/* 4. Total Starting Debt */}
      <div className="kpi-card">
        <div className="kpi-top">
          <span>Starting Balance & Daily Accrual</span>
          <Scale size={17} color="#6366f1" />
        </div>
        <div className="kpi-value tabular">{formatCurrency(kpis.total_initial_debt)}</div>
        <div className="kpi-sub tabular">
          Prin {formatCurrency(kpis.total_initial_principal, 0)} + Acc{" "}
          {formatCurrency(kpis.total_initial_accrued_interest, 0)} · Avg{" "}
          <strong>{kpis.weighted_average_apr.toFixed(2)}%</strong>
          <div style={{ marginTop: 2, color: "#4f46e5", fontWeight: 700 }}>
            Daily Interest: {formatCurrency(kpis.current_total_daily_interest)}/day →{" "}
            {formatCurrency(kpis.year1_ending_daily_interest)}/day (12m)
          </div>
          {kpis.remaining_debt_after_confirmed !== undefined &&
            kpis.remaining_debt_after_confirmed !== null && (
              <div style={{ marginTop: 2, color: "#059669", fontWeight: 700 }}>
                Remaining after paid: {formatCurrency(kpis.remaining_debt_after_confirmed)}
              </div>
            )}
        </div>
      </div>

      {/* 5. Required Minimums vs Budget */}
      <div className="kpi-card">
        <div className="kpi-top">
          <span>Required Minimums (Now / Peak)</span>
          <TrendingDown size={17} color="#0284c7" />
        </div>
        <div className="kpi-value tabular">
          {formatCurrency(kpis.current_month_minimum_due)}{" "}
          <span style={{ fontSize: "0.95rem", color: "#64748b", fontWeight: 600 }}>
            / {formatCurrency(kpis.peak_minimum_due)}
          </span>
        </div>
        <div className="kpi-sub tabular">
          {kpis.peak_minimum_month
            ? `Peak minimums begin ${formatMonthLabel(kpis.peak_minimum_month)}`
            : "No active minimums"}
          {!kpis.budget_covers_all_minimums && (
            <span style={{ color: "#dc2626", fontWeight: 700 }}>
              {" "}
              · Short by {formatCurrency(kpis.max_monthly_shortfall)}
            </span>
          )}
        </div>
      </div>

      {/* 6. Subsidized Interest Covered */}
      <div className="kpi-card">
        <div className="kpi-top">
          <span>Subsidized Interest Covered</span>
          <ShieldCheck size={17} color="#059669" />
        </div>
        <div className="kpi-value tabular">
          {formatCurrency(kpis.subsidized_interest_covered)}
        </div>
        <div className="kpi-sub">
          Interest prevented on subsidized loans during school, grace & deferment
        </div>
      </div>
    </section>
  );
};
