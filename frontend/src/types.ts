export type LoanType = "subsidized" | "unsubsidized";
export type StatusMode = "auto" | "repayment" | "in_school" | "grace" | "deferment";
export type EffectiveStatus = "in_school" | "grace" | "deferment" | "repayment" | "paid_off";
export type InterestAccrualMode = "monthly" | "daily";
export type PaymentRecordMode = "suggested" | "custom_total" | "custom_per_loan";
export type PaymentStatus = "planned" | "paid_suggested" | "paid_custom";

export interface MonthPaymentRecord {
  mode: PaymentRecordMode;
  total_paid?: number | null;
  loan_payments: Record<string, number>;
}

export interface LoanInput {
  id: string;
  name: string;
  loan_type: LoanType;
  principal: number;
  accrued_interest: number;
  apr: number;
  minimum_payment: number;
  status_mode: StatusMode;
  custom_deferment_months: number;
  current_daily_interest?: number | null;
  disbursement_date?: string | null;
  auto_accrued_to_today?: boolean;
}

export interface PlanConfig {
  monthly_budget: number;
  start_month: string;
  graduation_month: string | null;
  grace_period_months: number;
  post_grace_deferment_months: number;
  capitalize_at_repayment: boolean;
  interest_accrual_mode: InterestAccrualMode;
  autopay_enabled: boolean;
  max_months?: number;
}

export interface LoanProfile {
  config: PlanConfig;
  loans: LoanInput[];
  payment_records?: Record<string, MonthPaymentRecord>;
}

export interface LoanMonthDetail {
  loan_id: string;
  loan_name: string;
  loan_type: LoanType;
  status: EffectiveStatus;
  effective_apr: number;
  stated_apr: number;
  autopay_discount_apr: number;
  starting_principal: number;
  starting_accrued_interest: number;
  interest_accrued: number;
  subsidized_interest_covered: number;
  daily_interest_dollars: number;
  days_in_month: number;
  minimum_due: number;
  recommended_payment: number;
  extra_avalanche_payment: number;
  paid_to_interest: number;
  paid_to_principal: number;
  ending_principal: number;
  ending_accrued_interest: number;
  ending_total_balance: number;
  is_avalanche_target: boolean;
  paid_off_this_month: boolean;
}

export interface MonthSnapshot {
  month_index: number;
  month: string;
  year: number;
  month_num: number;
  total_starting_balance: number;
  total_interest_accrued: number;
  total_subsidized_interest_covered: number;
  total_daily_interest: number;
  total_minimum_due: number;
  total_payment: number;
  total_extra_payment: number;
  total_paid_to_interest: number;
  total_paid_to_principal: number;
  total_ending_balance: number;
  total_ending_principal: number;
  total_ending_accrued_interest: number;
  budget_shortfall: number;
  active_target_loan_id: string | null;
  active_target_loan_name: string | null;
  payment_status?: PaymentStatus;
  loans: LoanMonthDetail[];
}

export interface LoanPayoffSummary {
  loan_id: string;
  loan_name: string;
  loan_type: LoanType;
  stated_apr: number;
  initial_total_balance: number;
  total_paid: number;
  total_interest_paid: number;
  subsidized_interest_covered: number;
  payoff_month: string | null;
  months_to_payoff: number | null;
  first_month_payment: number;
  first_month_status: EffectiveStatus;
  initial_daily_interest: number;
}

export interface KpiSummary {
  total_initial_principal: number;
  total_initial_accrued_interest: number;
  total_initial_debt: number;
  weighted_average_apr: number;
  monthly_budget: number;
  current_month_minimum_due: number;
  peak_minimum_due: number;
  peak_minimum_month: string | null;
  first_month_extra_avalanche: number;
  budget_covers_all_minimums: boolean;
  first_shortfall_month: string | null;
  max_monthly_shortfall: number;
  avalanche_payoff_month: string | null;
  avalanche_months_to_payoff: number | null;
  avalanche_total_interest_paid: number;
  avalanche_total_paid: number;
  avalanche_paid_off: boolean;
  baseline_payoff_month: string | null;
  baseline_months_to_payoff: number | null;
  baseline_total_interest_paid: number;
  baseline_total_paid: number;
  baseline_paid_off: boolean;
  interest_saved: number;
  months_saved: number;
  subsidized_interest_covered: number;
  current_total_daily_interest: number;
  year1_ending_daily_interest: number;
  first_avalanche_target_name: string | null;
  first_avalanche_target_apr: number | null;
  confirmed_months_count?: number;
  remaining_debt_after_confirmed?: number | null;
}

export interface YearlyPlanSummary {
  year: number;
  start_month?: string;
  end_month?: string;
  months_in_year: number;
  starting_balance: number;
  ending_balance: number;
  total_paid: number;
  total_paid_to_principal: number;
  total_paid_to_interest: number;
  subsidized_interest_covered: number;
  loans_paid_off_in_year: string[];
  months: MonthSnapshot[];
}

export interface SimulationResult {
  config: PlanConfig;
  kpis: KpiSummary;
  loan_summaries: LoanPayoffSummary[];
  avalanche_schedule: MonthSnapshot[];
  baseline_schedule: MonthSnapshot[];
  yearly_plans: YearlyPlanSummary[];
  warnings: string[];
}

export type ThemeMode = "light" | "dark";

export interface CachedSession {
  profile: LoanProfile | null;
  active_file_path: string | null;
  active_file_name: string | null;
  active_file_format: "json" | "txt" | null;
  theme: ThemeMode;
}
