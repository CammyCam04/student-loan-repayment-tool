import React, { useEffect, useState } from "react";
import { AlertTriangle, Award, CheckCircle2, Flame } from "lucide-react";
import type { SimulationResult } from "../types";
import {
  formatCurrency,
  formatMonthLabel,
  LOAN_COLORS,
  statusLabel,
} from "../utils/format";

interface AnnualPlanViewProps {
  result: SimulationResult;
}

export const AnnualPlanView: React.FC<AnnualPlanViewProps> = ({ result }) => {
  const { yearly_plans, loan_summaries } = result;
  const [selectedYear, setSelectedYear] = useState<number>(
    yearly_plans[0]?.year ?? new Date().getFullYear()
  );

  useEffect(() => {
    if (yearly_plans.length > 0 && !yearly_plans.some((y) => y.year === selectedYear)) {
      setSelectedYear(yearly_plans[0].year);
    }
  }, [yearly_plans, selectedYear]);

  if (yearly_plans.length === 0) {
    return (
      <div className="card empty-state">
        Add at least one loan with a balance above $0 to see the visual yearly repayment plan.
      </div>
    );
  }

  const loanColorMap = new Map<string, string>();
  loan_summaries.forEach((ls, idx) => {
    loanColorMap.set(ls.loan_id, LOAN_COLORS[idx % LOAN_COLORS.length]);
  });

  const activePlan =
    yearly_plans.find((y) => y.year === selectedYear) ?? yearly_plans[0];

  const formatPlanRange = (yp: typeof activePlan): string => {
    const first = yp.start_month || yp.months[0]?.month;
    const last = yp.end_month || yp.months[yp.months.length - 1]?.month;
    if (!first) return `Year ${yp.year}`;
    if (!last || first === last) return formatMonthLabel(first);
    return `${formatMonthLabel(first)} – ${formatMonthLabel(last)}`;
  };

  const principalPct =
    activePlan.total_paid > 0
      ? Math.round((activePlan.total_paid_to_principal / activePlan.total_paid) * 100)
      : 0;

  return (
    <section className="card">
      <div className="card-header" style={{ flexWrap: "wrap" }}>
        <div>
          <h3 className="card-title">Visual Repayment Plan by Year</h3>
          <p className="chart-subtitle" style={{ margin: "2px 0 0" }}>
            Select any 12-month plan year to inspect exact monthly per-loan payments, avalanche target shifts, and school/grace transitions.
          </p>
        </div>

        <div className="year-pills">
          {yearly_plans.map((yp) => (
            <button
              key={yp.year}
              type="button"
              className={`year-pill ${yp.year === activePlan.year ? "active" : ""}`}
              onClick={() => setSelectedYear(yp.year)}
            >
              Yr {yp.year} · {formatPlanRange(yp)}
              {yp.loans_paid_off_in_year.length > 0 && (
                <span style={{ marginLeft: 5, color: yp.year === activePlan.year ? "#6ee7b7" : "#059669" }}>
                  ★
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Annual KPI Strip */}
      <div className="year-summary-banner tabular">
        <div>
          <div className="loan-metric-label">Year {activePlan.year} Start → End Balance</div>
          <div style={{ fontWeight: 800, fontSize: "0.95rem" }}>
            {formatCurrency(activePlan.starting_balance, 0)} →{" "}
            <span style={{ color: activePlan.ending_balance === 0 ? "#059669" : "#2563eb" }}>
              {formatCurrency(activePlan.ending_balance, 0)}
            </span>
          </div>
        </div>
        <div>
          <div className="loan-metric-label">Total Paid ({formatPlanRange(activePlan)})</div>
          <div style={{ fontWeight: 800, fontSize: "0.95rem" }}>
            {formatCurrency(activePlan.total_paid)}
          </div>
        </div>
        <div>
          <div className="loan-metric-label">Principal vs. Interest</div>
          <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>
            <span style={{ color: "#059669" }}>
              {formatCurrency(activePlan.total_paid_to_principal, 0)} prin ({principalPct}%)
            </span>{" "}
            ·{" "}
            <span style={{ color: "#d97706" }}>
              {formatCurrency(activePlan.total_paid_to_interest, 0)} int
            </span>
          </div>
        </div>
        <div>
          <div className="loan-metric-label">Subsidized Covered</div>
          <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "#059669" }}>
            {formatCurrency(activePlan.subsidized_interest_covered)}
          </div>
        </div>
        <div>
          <div className="loan-metric-label">Loans Paid Off in Year {activePlan.year}</div>
          <div style={{ fontWeight: 700, fontSize: "0.85rem" }}>
            {activePlan.loans_paid_off_in_year.length > 0 ? (
              <span style={{ color: "#059669", display: "inline-flex", alignItems: "center", gap: 4 }}>
                <Award size={14} />
                {activePlan.loans_paid_off_in_year.join(", ")}
              </span>
            ) : (
              <span style={{ color: "#64748b" }}>None yet</span>
            )}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12, fontSize: "0.77rem" }}>
        {loan_summaries.map((ls, idx) => (
          <div key={ls.loan_id} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span
              className="status-dot"
              style={{ background: LOAN_COLORS[idx % LOAN_COLORS.length] }}
            />
            <span style={{ fontWeight: 600 }}>{ls.loan_name}</span>
            <span style={{ color: "#64748b" }}>({ls.stated_apr.toFixed(2)}%)</span>
          </div>
        ))}
      </div>

      {/* Month-by-Month Visual Cards */}
      <div className="months-visual-grid">
        {activePlan.months.map((snap) => {
          const totalPay = snap.total_payment || 1;
          const activeLoans = snap.loans.filter(
            (ld) =>
              ld.recommended_payment > 0 ||
              ld.ending_total_balance > 0 ||
              ld.paid_off_this_month
          );

          return (
            <div
              key={snap.month}
              className={`month-plan-card ${snap.budget_shortfall > 0 ? "shortfall" : ""}`}
            >
              <div className="month-card-header">
                <div>
                  <div className="month-card-title">
                    {formatMonthLabel(snap.month)}
                    {snap.payment_status && snap.payment_status !== "planned" && (
                      <span
                        className="badge badge-sub"
                        style={{ marginLeft: 6, verticalAlign: "middle" }}
                      >
                        Paid
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: "0.72rem", color: "#64748b" }}>
                    Month #{snap.month_index}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="tabular" style={{ fontWeight: 800, fontSize: "0.95rem" }}>
                    {formatCurrency(snap.total_payment)}
                  </div>
                  {snap.active_target_loan_name ? (
                    <span className="badge badge-primary" title="Primary Debt Avalanche target">
                      <Flame size={11} />
                      {snap.active_target_loan_name.slice(0, 18)}
                    </span>
                  ) : (
                    <span className="badge badge-neutral">Minimums</span>
                  )}
                </div>
              </div>

              {snap.budget_shortfall > 0 && (
                <div
                  style={{
                    fontSize: "0.74rem",
                    color: "#b91c1c",
                    display: "flex",
                    alignItems: "center",
                    gap: 5,
                    fontWeight: 600,
                  }}
                >
                  <AlertTriangle size={13} />
                  Shortfall: {formatCurrency(snap.budget_shortfall)} below minimums
                </div>
              )}

              {/* Stacked allocation bar */}
              <div className="stacked-bar" title="Payment split across loans">
                {activeLoans.map((ld) => {
                  const pct = (ld.recommended_payment / totalPay) * 100;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={ld.loan_id}
                      style={{
                        width: `${pct}%`,
                        background: loanColorMap.get(ld.loan_id) ?? "#2563eb",
                      }}
                      title={`${ld.loan_name}: ${formatCurrency(ld.recommended_payment)}`}
                    />
                  );
                })}
              </div>

              {/* Per-loan payment rows */}
              <div className="month-loan-rows">
                {activeLoans.map((ld) => {
                  const color = loanColorMap.get(ld.loan_id) ?? "#2563eb";
                  return (
                    <div
                      key={ld.loan_id}
                      className={`month-loan-row ${
                        ld.paid_off_this_month
                          ? "is-paid-off"
                          : ld.is_avalanche_target
                            ? "is-target"
                            : ""
                      }`}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <span className="status-dot" style={{ background: color }} />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 700,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              maxWidth: 155,
                            }}
                            title={ld.loan_name}
                          >
                            {ld.loan_name}
                          </div>
                          <div style={{ fontSize: "0.68rem", color: "#64748b" }}>
                            {statusLabel(ld.status)} · Eff {ld.effective_apr.toFixed(2)}%
                            {ld.paid_off_this_month && (
                              <span
                                style={{
                                  marginLeft: 5,
                                  color: "#059669",
                                  fontWeight: 800,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 2,
                                }}
                              >
                                <CheckCircle2 size={10} /> PAID OFF
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="tabular" style={{ textAlign: "right", flexShrink: 0 }}>
                        <div style={{ fontWeight: 800 }}>
                          {formatCurrency(ld.recommended_payment)}
                        </div>
                        {ld.extra_avalanche_payment > 0 && (
                          <div style={{ fontSize: "0.67rem", color: "#2563eb", fontWeight: 700 }}>
                            +{formatCurrency(ld.extra_avalanche_payment)} extra
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="month-card-footer tabular">
                <span>
                  Prin {formatCurrency(snap.total_paid_to_principal, 0)} · Int{" "}
                  {formatCurrency(snap.total_paid_to_interest, 0)}
                </span>
                <span>
                  End Bal: <strong>{formatCurrency(snap.total_ending_balance)}</strong>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
