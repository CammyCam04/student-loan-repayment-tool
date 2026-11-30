import React, { useState } from "react";
import {
  Calculator,
  CalendarClock,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
  Wallet,
} from "lucide-react";
import { calculateAccruedInterestToToday } from "../api";
import type {
  InterestAccrualMode,
  LoanInput,
  LoanType,
  PlanConfig,
  StatusMode,
} from "../types";
import { formatCurrency, LOAN_COLORS } from "../utils/format";

interface LoanInputPanelProps {
  config: PlanConfig;
  loans: LoanInput[];
  onChangeConfig: (next: PlanConfig) => void;
  onAddLoan: (loan: LoanInput) => void;
  onUpdateLoan: (loan: LoanInput) => void;
  onDeleteLoan: (id: string) => void;
}

interface LoanFormState {
  name: string;
  loan_type: LoanType;
  principal: string;
  accrued_interest: string;
  apr: string;
  minimum_payment: string;
  status_mode: StatusMode;
  custom_deferment_months: string;
  current_daily_interest: string;
  disbursement_date: string;
  auto_accrued_to_today: boolean;
}

const EMPTY_FORM: LoanFormState = {
  name: "",
  loan_type: "unsubsidized",
  principal: "",
  accrued_interest: "0",
  apr: "",
  minimum_payment: "",
  status_mode: "auto",
  custom_deferment_months: "0",
  current_daily_interest: "",
  disbursement_date: "",
  auto_accrued_to_today: false,
};

export const LoanInputPanel: React.FC<LoanInputPanelProps> = ({
  config,
  loans,
  onChangeConfig,
  onAddLoan,
  onUpdateLoan,
  onDeleteLoan,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<LoanFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [accruedHint, setAccruedHint] = useState<string | null>(null);

  const totalDebt = loans.reduce(
    (acc, l) => acc + l.principal + l.accrued_interest,
    0
  );
  const totalMinimums = loans.reduce((acc, l) => acc + l.minimum_payment, 0);
  const maxSlider = Math.max(
    1500,
    Math.ceil(Math.max(totalMinimums * 3, totalDebt / 6, config.monthly_budget) / 100) * 100
  );

  const startAdd = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      name: `Loan ${loans.length + 1}`,
    });
    setFormError(null);
    setAccruedHint(null);
    setShowForm(true);
  };

  const startEdit = (loan: LoanInput) => {
    setEditingId(loan.id);
    setForm({
      name: loan.name,
      loan_type: loan.loan_type,
      principal: String(loan.principal),
      accrued_interest: String(loan.accrued_interest),
      apr: String(loan.apr),
      minimum_payment: String(loan.minimum_payment),
      status_mode: loan.status_mode,
      custom_deferment_months: String(loan.custom_deferment_months),
      current_daily_interest:
        loan.current_daily_interest !== undefined && loan.current_daily_interest !== null
          ? String(loan.current_daily_interest)
          : "",
      disbursement_date: loan.disbursement_date ?? "",
      auto_accrued_to_today: Boolean(loan.auto_accrued_to_today),
    });
    setFormError(null);
    setAccruedHint(null);
    setShowForm(true);
  };

  const buildCandidateLoan = (): LoanInput | null => {
    const principal = parseFloat(form.principal);
    const apr = parseFloat(form.apr || "0");
    const accrued = parseFloat(form.accrued_interest || "0");
    const minimum = parseFloat(form.minimum_payment || "0");
    const customDefer = parseInt(form.custom_deferment_months || "0", 10);
    const dailyOverride =
      form.current_daily_interest.trim() !== ""
        ? parseFloat(form.current_daily_interest)
        : null;

    if (!form.name.trim()) {
      setFormError("Please enter a loan name.");
      return null;
    }
    if (Number.isNaN(principal) || principal < 0) {
      setFormError("Principal must be 0 or greater.");
      return null;
    }
    if (Number.isNaN(apr) || apr < 0 || apr > 100) {
      setFormError("APR must be between 0% and 100%.");
      return null;
    }
    if (Number.isNaN(minimum) || minimum < 0) {
      setFormError("Minimum payment must be 0 or greater.");
      return null;
    }
    if (dailyOverride !== null && (Number.isNaN(dailyOverride) || dailyOverride < 0)) {
      setFormError("Current daily interest must be 0 or greater.");
      return null;
    }

    return {
      id: editingId ?? `loan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: form.name.trim(),
      loan_type: form.loan_type,
      principal,
      accrued_interest: Number.isNaN(accrued) ? 0 : Math.max(0, accrued),
      apr,
      minimum_payment: minimum,
      status_mode: form.status_mode,
      custom_deferment_months: Number.isNaN(customDefer) ? 0 : Math.max(0, customDefer),
      current_daily_interest: dailyOverride,
      disbursement_date: form.disbursement_date.trim() ? form.disbursement_date.trim() : null,
      auto_accrued_to_today: form.auto_accrued_to_today,
    };
  };

  const handleCalculateAccruedToday = async () => {
    setFormError(null);
    if (!form.disbursement_date.trim()) {
      setFormError("Enter a Disbursement / As-Of Date first to calculate accrued interest to today.");
      return;
    }
    const candidate = buildCandidateLoan();
    if (!candidate) return;
    try {
      const res = await calculateAccruedInterestToToday(candidate, config);
      setForm((prev) => ({
        ...prev,
        accrued_interest: String(res.accrued_interest),
      }));
      setAccruedHint(
        `${res.days_accruing} accruing days × $${res.daily_interest_dollars.toFixed(2)}/day = ${formatCurrency(res.accrued_interest)}`
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to calculate accrued interest");
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload = buildCandidateLoan();
    if (!payload) return;

    if (editingId) {
      onUpdateLoan(payload);
    } else {
      onAddLoan(payload);
    }
    setShowForm(false);
    setEditingId(null);
    setFormError(null);
    setAccruedHint(null);
  };

  return (
    <aside className="sidebar">
      {/* Budget & Academic Timeline */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Wallet size={18} color="#2563eb" />
            Monthly Budget & Timeline
          </h2>
        </div>

        <div className="budget-hero">
          <div className="budget-row">
            <span className="form-label" style={{ color: "#1e3a8a" }}>
              Monthly Payment Budget
            </span>
            <strong className="tabular" style={{ fontSize: "1.1rem", color: "#1d4ed8" }}>
              {formatCurrency(config.monthly_budget)}/mo
            </strong>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <input
              type="number"
              min={0}
              step={25}
              className="input tabular"
              aria-label="Monthly Payment Budget"
              value={config.monthly_budget}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  monthly_budget: Math.max(0, parseFloat(e.target.value) || 0),
                })
              }
            />
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                onChangeConfig({
                  ...config,
                  monthly_budget: Math.round((config.monthly_budget + 100) * 100) / 100,
                })
              }
            >
              +$100
            </button>
          </div>
          <input
            type="range"
            min={0}
            max={maxSlider}
            step={25}
            className="budget-slider"
            value={Math.min(config.monthly_budget, maxSlider)}
            onChange={(e) =>
              onChangeConfig({
                ...config,
                monthly_budget: parseFloat(e.target.value),
              })
            }
          />
        </div>

        <div className="form-grid">
          <div className="form-field">
            <label className="form-label" htmlFor="start-month">
              Plan Start Month
            </label>
            <input
              id="start-month"
              type="month"
              className="input"
              value={config.start_month}
              onChange={(e) =>
                e.target.value && onChangeConfig({ ...config, start_month: e.target.value })
              }
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="grad-month">
              <GraduationCap size={13} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
              Graduation Month
            </label>
            <input
              id="grad-month"
              type="month"
              className="input"
              disabled={config.graduation_month === null}
              value={config.graduation_month ?? ""}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  graduation_month: e.target.value || null,
                })
              }
            />
          </div>

          <div className="form-field full">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={config.graduation_month === null}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    graduation_month: e.target.checked ? null : config.start_month,
                  })
                }
              />
              Already graduated (no in-school / grace period)
            </label>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="grace-months">
              <CalendarClock size={13} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
              Grace Period (mos)
            </label>
            <input
              id="grace-months"
              type="number"
              min={0}
              max={36}
              className="input tabular"
              disabled={config.graduation_month === null}
              value={config.grace_period_months}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  grace_period_months: Math.max(0, parseInt(e.target.value, 10) || 0),
                })
              }
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="defer-months">
              Extra Deferment (mos)
            </label>
            <input
              id="defer-months"
              type="number"
              min={0}
              max={120}
              className="input tabular"
              value={config.post_grace_deferment_months}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  post_grace_deferment_months: Math.max(0, parseInt(e.target.value, 10) || 0),
                })
              }
            />
          </div>

          <div className="form-field full">
            <label className="form-label" htmlFor="accrual-mode">
              Interest Accrual Method
            </label>
            <select
              id="accrual-mode"
              className="select"
              value={config.interest_accrual_mode}
              onChange={(e) =>
                onChangeConfig({
                  ...config,
                  interest_accrual_mode: e.target.value as InterestAccrualMode,
                })
              }
            >
              <option value="daily">Daily Simple Interest (Actual Days/Mo, Scales w/ Principal)</option>
              <option value="monthly">Standard Monthly (APR / 12)</option>
            </select>
          </div>

          <div className="form-field full">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={config.capitalize_at_repayment}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    capitalize_at_repayment: e.target.checked,
                  })
                }
              />
              Capitalize unpaid interest when entering repayment
            </label>
          </div>

          <div className="form-field full autopay-box">
            <label className="checkbox-row autopay-title">
              <input
                type="checkbox"
                checked={Boolean(config.autopay_enabled)}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    autopay_enabled: e.target.checked,
                  })
                }
              />
              Enrolled in Auto-Debit (Autopay) Relief
            </label>
            <span className="autopay-note">
              1.00% APR reduction Jul 1, 2026 – Jun 30, 2028 (reverts to 0.25% Jul 2028+;
              enroll by Dec 31, 2026, 11:59 p.m. ET). Applies during active repayment.
            </span>
          </div>
        </div>
      </section>

      {/* Loan Portfolio Editor */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            Loans ({loans.length})
          </h2>
          <button type="button" className="btn btn-primary btn-sm" onClick={startAdd}>
            <Plus size={15} />
            Add Loan
          </button>
        </div>

        {showForm && (
          <form className="modal-inline-form" onSubmit={handleSubmit}>
            <div className="form-grid">
              <div className="form-field full">
                <label className="form-label">Loan Name</label>
                <input
                  type="text"
                  className="input"
                  placeholder="e.g. Direct Unsub Fall 2025"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Loan Type</label>
                <select
                  className="select"
                  value={form.loan_type}
                  onChange={(e) =>
                    setForm({ ...form, loan_type: e.target.value as LoanType })
                  }
                >
                  <option value="subsidized">Subsidized</option>
                  <option value="unsubsidized">Unsubsidized</option>
                </select>
              </div>

              <div className="form-field">
                <label className="form-label">Status Rule</label>
                <select
                  className="select"
                  value={form.status_mode}
                  onChange={(e) =>
                    setForm({ ...form, status_mode: e.target.value as StatusMode })
                  }
                >
                  <option value="auto">Auto (Grad Date)</option>
                  <option value="repayment">Active Repayment</option>
                  <option value="in_school">In School</option>
                  <option value="grace">Grace Period</option>
                  <option value="deferment">Deferment</option>
                </select>
              </div>

              <div className="form-field">
                <label className="form-label">Principal ($)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input tabular"
                  value={form.principal}
                  onChange={(e) => setForm({ ...form, principal: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label className="form-label">APR (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  className="input tabular"
                  value={form.apr}
                  onChange={(e) => setForm({ ...form, apr: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Min Payment ($/mo)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input tabular"
                  value={form.minimum_payment}
                  onChange={(e) => setForm({ ...form, minimum_payment: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Accrued Interest ($)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input tabular"
                  disabled={form.auto_accrued_to_today}
                  value={form.accrued_interest}
                  onChange={(e) => setForm({ ...form, accrued_interest: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label className="form-label">
                  Current Daily Interest ($/day)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input tabular"
                  placeholder={
                    form.principal && form.apr
                      ? `Auto: $${((parseFloat(form.principal) * (parseFloat(form.apr) / 100)) / 365.25).toFixed(2)}`
                      : "Auto from APR"
                  }
                  value={form.current_daily_interest}
                  onChange={(e) =>
                    setForm({ ...form, current_daily_interest: e.target.value })
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label">Disbursement / As-Of Date</label>
                <input
                  type="date"
                  className="input"
                  value={form.disbursement_date}
                  onChange={(e) =>
                    setForm({ ...form, disbursement_date: e.target.value })
                  }
                />
              </div>

              <div className="form-field" style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={handleCalculateAccruedToday}
                  style={{ width: "100%", justifyContent: "center" }}
                >
                  <Calculator size={14} />
                  Calc Interest to Today
                </button>
              </div>

              <div className="form-field full">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={form.auto_accrued_to_today}
                    onChange={(e) =>
                      setForm({ ...form, auto_accrued_to_today: e.target.checked })
                    }
                  />
                  Auto-compute unpaid accrued interest to today using Disbursement Date
                </label>
                {accruedHint && (
                  <span style={{ fontSize: "0.73rem", color: "#059669", fontWeight: 600 }}>
                    {accruedHint}
                  </span>
                )}
              </div>

              <div className="form-field full">
                <label className="form-label">Loan-Specific Extra Deferment (months)</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  className="input tabular"
                  value={form.custom_deferment_months}
                  onChange={(e) =>
                    setForm({ ...form, custom_deferment_months: e.target.value })
                  }
                />
              </div>
            </div>

            {formError && (
              <p style={{ color: "#dc2626", fontSize: "0.78rem", margin: "8px 0 0" }}>
                {formError}
              </p>
            )}

            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm">
                {editingId ? "Save Changes" : "Add Loan"}
              </button>
            </div>
          </form>
        )}

        <div className="loan-list">
          {loans.length === 0 ? (
            <div style={{ textAlign: "center", padding: "18px 8px", color: "#64748b", fontSize: "0.84rem" }}>
              No loans yet. Click <strong>Add Loan</strong>, load the sample portfolio, or import a JSON/TXT file.
            </div>
          ) : (
            loans.map((loan, idx) => {
              const color = LOAN_COLORS[idx % LOAN_COLORS.length];
              return (
                <div
                  key={loan.id}
                  className="loan-card"
                  style={{ borderLeftColor: color }}
                >
                  <div className="loan-card-top">
                    <div>
                      <div className="loan-name">{loan.name}</div>
                      <div className="loan-badges">
                        <span
                          className={`badge ${
                            loan.loan_type === "subsidized" ? "badge-sub" : "badge-unsub"
                          }`}
                        >
                          {loan.loan_type === "subsidized" ? "Subsidized" : "Unsubsidized"}
                        </span>
                        <span className="badge badge-neutral">
                          {loan.status_mode === "auto" ? "Auto Timeline" : loan.status_mode}
                        </span>
                        {loan.current_daily_interest !== undefined &&
                          loan.current_daily_interest !== null && (
                            <span className="badge badge-violet">
                              ${loan.current_daily_interest.toFixed(2)}/day
                            </span>
                          )}
                        {loan.auto_accrued_to_today && loan.disbursement_date && (
                          <span className="badge badge-primary">
                            Auto Today ({loan.disbursement_date})
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 2 }}>
                      <button
                        type="button"
                        className="btn-icon"
                        title="Edit loan"
                        onClick={() => startEdit(loan)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn-icon danger"
                        title="Remove loan"
                        onClick={() => onDeleteLoan(loan.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  <div className="loan-metrics tabular">
                    <div>
                      <div className="loan-metric-label">Principal</div>
                      <div className="loan-metric-val">{formatCurrency(loan.principal, 0)}</div>
                    </div>
                    <div>
                      <div className="loan-metric-label">Accrued Int</div>
                      <div className="loan-metric-val">{formatCurrency(loan.accrued_interest, 0)}</div>
                    </div>
                    <div>
                      <div className="loan-metric-label">APR</div>
                      <div className="loan-metric-val">{loan.apr.toFixed(2)}%</div>
                    </div>
                    <div>
                      <div className="loan-metric-label">Min Due</div>
                      <div className="loan-metric-val">{formatCurrency(loan.minimum_payment, 0)}</div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </aside>
  );
};
