import React, { useState } from "react";
import { ChevronDown, ChevronRight, Info } from "lucide-react";
import type { SimulationResult } from "../types";
import { formatCurrency, formatMonthLabel, statusLabel } from "../utils/format";

interface ScheduleTableProps {
  result: SimulationResult;
}

function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export const ScheduleTable: React.FC<ScheduleTableProps> = ({ result }) => {
  const { avalanche_schedule } = result;
  const currentYM = currentYearMonth();
  const [showPastMonths, setShowPastMonths] = useState(false);
  const [yearFilter, setYearFilter] = useState<string>("all");

  const pastCount = avalanche_schedule.filter((m) => m.month < currentYM).length;
  const activeSchedule = showPastMonths
    ? avalanche_schedule
    : avalanche_schedule.filter((m) => m.month >= currentYM);

  const [expandedMonths, setExpandedMonths] = useState<Record<string, boolean>>(() => {
    const first = activeSchedule[0]?.month;
    return first ? { [first]: true } : {};
  });

  if (avalanche_schedule.length === 0) {
    return (
      <div className="card empty-state">
        No schedule generated yet. Add at least one loan with a positive balance.
      </div>
    );
  }

  const yearCounts = new Map<number, number>();
  activeSchedule.forEach((m) => {
    yearCounts.set(m.year, (yearCounts.get(m.year) ?? 0) + 1);
  });
  const availableYears = Array.from(yearCounts.entries()).sort((a, b) => a[0] - b[0]);

  const filtered =
    yearFilter === "all"
      ? activeSchedule
      : activeSchedule.filter((m) => String(m.year) === yearFilter);

  const toggleMonth = (ym: string) => {
    setExpandedMonths((prev) => ({ ...prev, [ym]: !prev[ym] }));
  };

  const allExpanded =
    filtered.length > 0 && filtered.every((snap) => Boolean(expandedMonths[snap.month]));

  const toggleAll = () => {
    if (allExpanded) {
      setExpandedMonths({});
    } else {
      const next: Record<string, boolean> = { ...expandedMonths };
      filtered.forEach((snap) => {
        next[snap.month] = true;
      });
      setExpandedMonths(next);
    }
  };

  return (
    <section className="card">
      <div className="card-header" style={{ flexWrap: "wrap" }}>
        <div>
          <h3 className="card-title">Full Month-by-Month Amortization Schedule</h3>
          <p className="chart-subtitle" style={{ margin: "2px 0 0" }}>
            Shows total monthly cashflow and exact per-loan minimums + extra avalanche allocation.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {pastCount > 0 && (
            <label className="checkbox-row" style={{ fontSize: "0.78rem", marginRight: 4 }}>
              <input
                type="checkbox"
                checked={showPastMonths}
                onChange={(e) => setShowPastMonths(e.target.checked)}
              />
              Show past ({pastCount})
            </label>
          )}

          <button type="button" className="btn btn-sm" onClick={toggleAll}>
            {allExpanded ? "Collapse All" : "Expand All Months"}
          </button>

          <label className="form-label" htmlFor="schedule-year-filter">
            Year:
          </label>
          <select
            id="schedule-year-filter"
            className="select"
            style={{ width: 135 }}
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
          >
            <option value="all">All ({activeSchedule.length} mos)</option>
            {availableYears.map(([yr, count]) => (
              <option key={yr} value={String(yr)}>
                {yr} ({count} mos)
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="info-callout">
        <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          <strong>How monthly payments are split:</strong> Every loan in{" "}
          <em>Active Repayment</em> receives its required minimum payment first (loans still in{" "}
          <em>In School</em>, <em>Grace</em>, or <em>Deferment</em> have a $0 minimum due). Any
          remaining budget is added to the single loan with the highest effective APR.
        </span>
      </div>

      <div className="table-wrap">
        <table className="data-table tabular">
          <thead>
            <tr>
              <th style={{ width: 28 }} />
              <th>Month</th>
              <th>Per-Loan Payment Split (Min + Extra)</th>
              <th className="text-right">Start Balance</th>
              <th className="text-right">Daily Rate</th>
              <th className="text-right">Interest Accrued</th>
              <th className="text-right">Min Due</th>
              <th className="text-right">Extra Avalanche</th>
              <th className="text-right">Total Payment</th>
              <th className="text-right">End Balance</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((snap) => {
              const isOpen = Boolean(expandedMonths[snap.month]);
              const paidLoans = snap.loans.filter((ld) => ld.recommended_payment > 0);
              return (
                <React.Fragment key={snap.month}>
                  <tr
                    onClick={() => toggleMonth(snap.month)}
                    style={{ cursor: "pointer" }}
                  >
                    <td>
                      {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </td>
                    <td style={{ fontWeight: 700 }}>{formatMonthLabel(snap.month)}</td>
                    <td style={{ whiteSpace: "normal", minWidth: 240 }}>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {paidLoans.map((ld) => (
                          <span
                            key={ld.loan_id}
                            className={`badge ${
                              ld.is_avalanche_target ? "badge-primary" : "badge-neutral"
                            }`}
                            title={
                              ld.extra_avalanche_payment > 0
                                ? `${ld.loan_name}: ${formatCurrency(ld.minimum_due)} min + ${formatCurrency(ld.extra_avalanche_payment)} extra`
                                : `${ld.loan_name}: ${formatCurrency(ld.minimum_due)} min`
                            }
                          >
                            {ld.loan_name}: {formatCurrency(ld.recommended_payment, 0)}
                            {ld.is_avalanche_target ? " ★" : ""}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="text-right">{formatCurrency(snap.total_starting_balance)}</td>
                    <td className="text-right" style={{ color: "#6d28d9" }}>
                      ${snap.total_daily_interest.toFixed(2)}/d
                    </td>
                    <td className="text-right" style={{ color: "#d97706" }}>
                      {formatCurrency(snap.total_interest_accrued)}
                    </td>
                    <td className="text-right">{formatCurrency(snap.total_minimum_due)}</td>
                    <td className="text-right" style={{ color: "#2563eb", fontWeight: 700 }}>
                      {formatCurrency(snap.total_extra_payment)}
                    </td>
                    <td className="text-right" style={{ fontWeight: 700 }}>
                      {formatCurrency(snap.total_payment)}
                    </td>
                    <td className="text-right" style={{ fontWeight: 700 }}>
                      {formatCurrency(snap.total_ending_balance)}
                    </td>
                  </tr>

                  {isOpen &&
                    snap.loans.map((ld) => (
                      <tr key={`${snap.month}-${ld.loan_id}`} className="schedule-subrow">
                        <td />
                        <td style={{ paddingLeft: 20, fontSize: "0.76rem", color: "var(--text-muted)" }}>
                          ↳ {ld.loan_name}
                        </td>
                        <td>
                          <span className="badge badge-neutral" style={{ marginRight: 6 }}>
                            {statusLabel(ld.status)}
                          </span>
                          <span style={{ fontSize: "0.72rem", color: "#64748b" }}>
                            Eff {ld.effective_apr.toFixed(2)}%
                            {ld.autopay_discount_apr > 0
                              ? ` (-${ld.autopay_discount_apr.toFixed(2)}% autopay)`
                              : ""}
                            {ld.is_avalanche_target ? " · Avalanche Target ★" : ""}
                          </span>
                        </td>
                        <td className="text-right" style={{ fontSize: "0.76rem" }}>
                          {formatCurrency(ld.starting_principal + ld.starting_accrued_interest)}
                        </td>
                        <td className="text-right" style={{ fontSize: "0.76rem", color: "#6d28d9" }}>
                          ${ld.daily_interest_dollars.toFixed(2)}/d
                        </td>
                        <td className="text-right" style={{ fontSize: "0.76rem" }}>
                          {formatCurrency(ld.interest_accrued)}
                        </td>
                        <td className="text-right" style={{ fontSize: "0.76rem" }}>
                          {formatCurrency(ld.minimum_due)}
                        </td>
                        <td className="text-right" style={{ fontSize: "0.76rem", color: "#2563eb" }}>
                          {formatCurrency(ld.extra_avalanche_payment)}
                        </td>
                        <td className="text-right" style={{ fontSize: "0.76rem", fontWeight: 700 }}>
                          {formatCurrency(ld.recommended_payment)}
                        </td>
                        <td className="text-right" style={{ fontSize: "0.76rem", fontWeight: 700 }}>
                          {formatCurrency(ld.ending_total_balance)}
                        </td>
                      </tr>
                    ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
