import React, { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Info,
  Pencil,
  RotateCcw,
  X,
} from "lucide-react";
import type { MonthPaymentRecord, MonthSnapshot, SimulationResult } from "../types";
import { formatCurrency, formatMonthLabel, statusLabel } from "../utils/format";

interface ScheduleTableProps {
  result: SimulationResult;
  paymentRecords: Record<string, MonthPaymentRecord>;
  onRecordPayment: (month: string, record: MonthPaymentRecord) => void;
  onClearPayment: (month: string) => void;
}

function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export const ScheduleTable: React.FC<ScheduleTableProps> = ({
  result,
  paymentRecords,
  onRecordPayment,
  onClearPayment,
}) => {
  const { avalanche_schedule } = result;
  const currentYM = currentYearMonth();
  const [showPastPaid, setShowPastPaid] = useState(false);
  const [yearFilter, setYearFilter] = useState<string>("all");

  // Inline / modal payment editor state
  const [editingMonth, setEditingMonth] = useState<string | null>(null);
  const [editMode, setEditMode] = useState<"custom_total" | "custom_per_loan">("custom_total");
  const [editTotalInput, setEditTotalInput] = useState<string>("0");
  const [editLoanInputs, setEditLoanInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!editingMonth) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setEditingMonth(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingMonth]);

  const isMonthPaid = (m: MonthSnapshot): boolean =>
    (m.payment_status ?? "planned") !== "planned";

  // Only completed past months that HAVE been marked as paid are hidden by default.
  // Past months that have NOT been marked as paid stay visible in the table!
  const pastPaidCount = avalanche_schedule.filter(
    (m) => m.month < currentYM && isMonthPaid(m)
  ).length;
  const pastUnpaidCount = avalanche_schedule.filter(
    (m) => m.month < currentYM && !isMonthPaid(m)
  ).length;

  const activeSchedule = showPastPaid
    ? avalanche_schedule
    : avalanche_schedule.filter((m) => !(m.month < currentYM && isMonthPaid(m)));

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

  const handleMarkSuggested = (e: React.MouseEvent, snap: MonthSnapshot) => {
    e.stopPropagation();
    const loanPayments: Record<string, number> = {};
    snap.loans.forEach((ld) => {
      loanPayments[ld.loan_id] = ld.recommended_payment;
    });
    onRecordPayment(snap.month, {
      mode: "suggested",
      total_paid: snap.total_payment,
      loan_payments: loanPayments,
    });
    if (editingMonth === snap.month) {
      setEditingMonth(null);
    }
  };

  const openEditor = (e: React.MouseEvent, snap: MonthSnapshot) => {
    e.stopPropagation();
    if (editingMonth === snap.month) {
      setEditingMonth(null);
      return;
    }
    const existing = paymentRecords[snap.month];
    const initialMode: "custom_total" | "custom_per_loan" =
      existing?.mode === "custom_per_loan" ? "custom_per_loan" : "custom_total";
    const initialTotal =
      existing?.total_paid !== undefined && existing?.total_paid !== null
        ? existing.total_paid
        : snap.total_payment;

    const perLoan: Record<string, string> = {};
    snap.loans.forEach((ld) => {
      const val =
        existing?.mode === "custom_per_loan" && existing.loan_payments[ld.loan_id] !== undefined
          ? existing.loan_payments[ld.loan_id]
          : ld.recommended_payment;
      perLoan[ld.loan_id] = val.toFixed(2);
    });

    setEditMode(initialMode);
    setEditTotalInput(initialTotal.toFixed(2));
    setEditLoanInputs(perLoan);
    setEditingMonth(snap.month);
  };

  const handleSaveEditor = (snap: MonthSnapshot) => {
    if (editMode === "custom_total") {
      const parsed = Math.max(0, Number.parseFloat(editTotalInput) || 0);
      onRecordPayment(snap.month, {
        mode: "custom_total",
        total_paid: Math.round(parsed * 100) / 100,
        loan_payments: {},
      });
    } else {
      const loanPayments: Record<string, number> = {};
      let sum = 0;
      snap.loans.forEach((ld) => {
        const val = Math.max(0, Number.parseFloat(editLoanInputs[ld.loan_id] ?? "0") || 0);
        const rounded = Math.round(val * 100) / 100;
        loanPayments[ld.loan_id] = rounded;
        sum += rounded;
      });
      onRecordPayment(snap.month, {
        mode: "custom_per_loan",
        total_paid: Math.round(sum * 100) / 100,
        loan_payments: loanPayments,
      });
    }
    setEditingMonth(null);
  };

  const handleClearPaid = (e: React.MouseEvent, ym: string) => {
    e.stopPropagation();
    onClearPayment(ym);
    if (editingMonth === ym) {
      setEditingMonth(null);
    }
  };

  const editingSnap = editingMonth
    ? avalanche_schedule.find((m) => m.month === editingMonth) ?? null
    : null;
  const editingPerLoanDraftTotal = editingSnap
    ? editingSnap.loans.reduce(
        (acc, ld) =>
          acc + Math.max(0, Number.parseFloat(editLoanInputs[ld.loan_id] ?? "0") || 0),
        0
      )
    : 0;

  return (
    <section className="card">
      <div className="card-header" style={{ flexWrap: "wrap" }}>
        <div>
          <h3 className="card-title">Full Month-by-Month Amortization Schedule</h3>
          <p className="chart-subtitle" style={{ margin: "2px 0 0" }}>
            Mark months as paid as suggested or enter your exact payment to recalculate your Debt-Free Date &amp; KPIs.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {pastPaidCount > 0 && (
            <label className="checkbox-row" style={{ fontSize: "0.78rem", marginRight: 4 }}>
              <input
                type="checkbox"
                checked={showPastPaid}
                onChange={(e) => setShowPastPaid(e.target.checked)}
              />
              Show past paid ({pastPaidCount})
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

      {pastUnpaidCount > 0 && (
        <div className="alert alert-warning" style={{ marginBottom: 12 }}>
          <Clock size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            <strong>{pastUnpaidCount} past {pastUnpaidCount === 1 ? "month" : "months"}</strong>{" "}
            not yet marked as paid. Past months remain in this table until you confirm{" "}
            <em>I Paid as Suggested</em> or edit the actual amount paid.
          </span>
        </div>
      )}

      <div className="info-callout">
        <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          <strong>Payment Tracking &amp; Debt Avalanche:</strong> Every unpaid month allocates your{" "}
          <em>Monthly Budget</em> across required minimums first and puts the remainder on the
          highest effective-APR loan. Confirm <strong>Paid as Suggested</strong> or click{" "}
          <strong>Edit</strong> to log what you actually paid—all future balances, KPIs, and your
          Debt-Free Date recalculate automatically.
        </span>
      </div>

      <div className="table-wrap">
        <table className="data-table tabular">
          <thead>
            <tr>
              <th style={{ width: 28 }} />
              <th>Month</th>
              <th>Payment Status &amp; Actions</th>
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
              const status = snap.payment_status ?? "planned";
              const isPaid = status !== "planned";
              const isPastUnpaid = snap.month < currentYM && !isPaid;
              const paidLoans = snap.loans.filter((ld) => ld.recommended_payment > 0);

              return (
                <React.Fragment key={snap.month}>
                  <tr
                    onClick={() => toggleMonth(snap.month)}
                    className={
                      isPaid
                        ? "schedule-row-paid"
                        : isPastUnpaid
                          ? "schedule-row-unconfirmed"
                          : undefined
                    }
                    style={{ cursor: "pointer" }}
                  >
                    <td>
                      {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </td>
                    <td style={{ fontWeight: 700 }}>
                      <div>{formatMonthLabel(snap.month)}</div>
                      {isPastUnpaid && (
                        <span className="badge badge-unsub" style={{ marginTop: 3 }}>
                          Unconfirmed
                        </span>
                      )}
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="schedule-action-cell">
                        {status === "planned" ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-sm btn-emerald-soft"
                              title="Confirm you paid the suggested amounts for this month"
                              onClick={(e) => handleMarkSuggested(e, snap)}
                            >
                              <CheckCircle2 size={13} />
                              I Paid as Suggested
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              title="Edit the exact total or per-loan amount paid this month"
                              onClick={(e) => openEditor(e, snap)}
                            >
                              <Pencil size={12} />
                              Edit
                            </button>
                          </>
                        ) : (
                          <>
                            <span
                              className={`badge ${
                                status === "paid_suggested" ? "badge-sub" : "badge-primary"
                              }`}
                            >
                              <Check size={11} />
                              {status === "paid_suggested"
                                ? "Paid as Suggested"
                                : "Paid (Custom)"}
                            </span>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Edit recorded payment"
                              aria-label={`Edit recorded payment for ${snap.month}`}
                              onClick={(e) => openEditor(e, snap)}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon"
                              title="Revert month to planned schedule"
                              aria-label={`Undo paid status for ${snap.month}`}
                              onClick={(e) => handleClearPaid(e, snap.month)}
                            >
                              <RotateCcw size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                    <td style={{ whiteSpace: "normal", minWidth: 230 }}>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        {paidLoans.length > 0 ? (
                          paidLoans.map((ld) => (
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
                          ))
                        ) : (
                          <span style={{ fontSize: "0.74rem", color: "var(--text-subtle)" }}>
                            $0.00 paid
                          </span>
                        )}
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
                        <td
                          style={{
                            paddingLeft: 20,
                            fontSize: "0.76rem",
                            color: "var(--text-muted)",
                          }}
                        >
                          ↳ {ld.loan_name}
                        </td>
                        <td />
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

      {editingSnap && (
        <div
          className="payment-modal-backdrop"
          role="presentation"
          onClick={() => setEditingMonth(null)}
        >
          <div
            className="payment-editor-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Record Actual Payment for ${formatMonthLabel(editingSnap.month)}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="payment-editor-card">
              <div className="payment-editor-header">
                <div>
                  <strong style={{ fontSize: "1rem" }}>
                    Record Actual Payment for {formatMonthLabel(editingSnap.month)}
                  </strong>
                  <span className="payment-editor-hint">
                    Updating this month recalculates every subsequent balance, KPI, and your Debt-Free Date.
                  </span>
                </div>

                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Close payment editor"
                  onClick={() => setEditingMonth(null)}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="year-pills" role="group" aria-label="Payment entry mode">
                <button
                  type="button"
                  className={`year-pill ${editMode === "custom_total" ? "active" : ""}`}
                  onClick={() => setEditMode("custom_total")}
                >
                  Total Amount Paid
                </button>
                <button
                  type="button"
                  className={`year-pill ${editMode === "custom_per_loan" ? "active" : ""}`}
                  onClick={() => setEditMode("custom_per_loan")}
                >
                  Per-Loan Breakdown
                </button>
              </div>

              {editMode === "custom_total" ? (
                <div className="payment-editor-total-row">
                  <label className="form-field" style={{ minWidth: 180, flex: "1 1 180px" }}>
                    <span className="form-label">Total Paid This Month ($)</span>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      className="input tabular"
                      value={editTotalInput}
                      onChange={(e) => setEditTotalInput(e.target.value)}
                    />
                  </label>

                  <div className="payment-quick-presets">
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setEditTotalInput("0.00")}
                    >
                      $0 (Skipped)
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        setEditTotalInput(editingSnap.total_minimum_due.toFixed(2))
                      }
                    >
                      Min Due ({formatCurrency(editingSnap.total_minimum_due)})
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        setEditTotalInput(result.config.monthly_budget.toFixed(2))
                      }
                    >
                      Budget ({formatCurrency(result.config.monthly_budget)})
                    </button>
                  </div>
                </div>
              ) : (
                <div className="payment-editor-loans-grid">
                  {editingSnap.loans
                    .filter(
                      (ld) =>
                        ld.starting_principal + ld.starting_accrued_interest > 0 ||
                        ld.recommended_payment > 0
                    )
                    .map((ld) => (
                      <label key={ld.loan_id} className="form-field">
                        <span className="form-label">
                          {ld.loan_name} (Min {formatCurrency(ld.minimum_due)})
                        </span>
                        <input
                          type="number"
                          min={0}
                          step={5}
                          className="input tabular"
                          value={editLoanInputs[ld.loan_id] ?? "0"}
                          onChange={(e) =>
                            setEditLoanInputs((prev) => ({
                              ...prev,
                              [ld.loan_id]: e.target.value,
                            }))
                          }
                        />
                      </label>
                    ))}
                </div>
              )}

              <div className="payment-editor-footer">
                <span className="tabular" style={{ fontSize: "0.84rem" }}>
                  Total to record:{" "}
                  <strong>
                    {formatCurrency(
                      editMode === "custom_total"
                        ? Math.max(0, Number.parseFloat(editTotalInput) || 0)
                        : editingPerLoanDraftTotal
                    )}
                  </strong>
                </span>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setEditingMonth(null)}
                  >
                    <X size={13} />
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => handleSaveEditor(editingSnap)}
                  >
                    <Check size={13} />
                    Save Payment &amp; Recalculate
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
