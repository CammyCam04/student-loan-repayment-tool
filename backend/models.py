"""Data models for student loan configuration, repayment simulation, and reporting."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field, field_validator


LoanType = Literal["subsidized", "unsubsidized"]
StatusMode = Literal["auto", "repayment", "in_school", "grace", "deferment"]
EffectiveStatus = Literal["in_school", "grace", "deferment", "repayment", "paid_off"]
InterestAccrualMode = Literal["monthly", "daily"]
PaymentRecordMode = Literal["suggested", "custom_total", "custom_per_loan"]
PaymentStatus = Literal["planned", "paid_suggested", "paid_custom"]


class LoanInput(BaseModel):
    """Represents a single student loan configured by the user."""

    id: str = Field(..., min_length=1, description="Unique identifier for the loan")
    name: str = Field(..., min_length=1, description="Display name of the loan")
    loan_type: LoanType = Field(
        default="unsubsidized",
        description="subsidized (0% interest during school/grace/deferment) or unsubsidized",
    )
    principal: float = Field(..., ge=0.0, description="Current principal balance ($)")
    accrued_interest: float = Field(
        default=0.0, ge=0.0, description="Existing unpaid accrued interest ($)"
    )
    apr: float = Field(..., ge=0.0, le=100.0, description="Annual Percentage Rate (%)")
    minimum_payment: float = Field(
        default=0.0, ge=0.0, description="Required monthly minimum payment once in repayment ($)"
    )
    status_mode: StatusMode = Field(
        default="auto",
        description="auto derives status from graduation date & grace period, or override manually",
    )
    custom_deferment_months: int = Field(
        default=0,
        ge=0,
        le=120,
        description="Extra deferment months after grace period for this specific loan",
    )
    current_daily_interest: float | None = Field(
        default=None,
        ge=0.0,
        description="Optional current daily interest accrual ($/day); auto-derived from principal & APR if omitted",
    )
    disbursement_date: str | None = Field(
        default=None,
        pattern=r"^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$",
        description="Optional disbursement/reset date (YYYY-MM-DD) for calculating unpaid accrued interest to today",
    )
    auto_accrued_to_today: bool = Field(
        default=False,
        description="If true and disbursement_date is provided, automatically compute unpaid accrued interest to today",
    )

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Loan name cannot be empty")
        return cleaned


class PlanConfig(BaseModel):
    """Global repayment configuration including budget and academic timeline."""

    monthly_budget: float = Field(..., ge=0.0, description="Total monthly payment budget ($)")
    start_month: str = Field(
        ...,
        pattern=r"^\d{4}-(0[1-9]|1[0-2])$",
        description="Simulation start month in YYYY-MM format",
    )
    graduation_month: str | None = Field(
        default=None,
        pattern=r"^\d{4}-(0[1-9]|1[0-2])$",
        description="Expected or past graduation month in YYYY-MM format",
    )
    grace_period_months: int = Field(
        default=6, ge=0, le=36, description="Months of grace period after graduation"
    )
    post_grace_deferment_months: int = Field(
        default=0, ge=0, le=120, description="Global additional deferment months after grace"
    )
    capitalize_at_repayment: bool = Field(
        default=False,
        description="Whether unpaid accrued interest capitalizes into principal upon entering repayment",
    )
    interest_accrual_mode: InterestAccrualMode = Field(
        default="monthly",
        description="'daily' accrues simple daily interest by exact calendar days/month; 'monthly' uses APR/12",
    )
    autopay_enabled: bool = Field(
        default=False,
        description="Enrolled in Auto-Debit: 1.00% APR reduction Jul 2026–Jun 2028 (enrollment by Dec 31, 2026), 0.25% thereafter during active repayment",
    )
    max_months: int = Field(
        default=600, ge=12, le=1200, description="Safety cap on simulation horizon in months"
    )


class MonthPaymentRecord(BaseModel):
    """User-confirmed payment entry for a specific simulation month (YYYY-MM)."""

    mode: PaymentRecordMode = Field(
        default="suggested",
        description="suggested (frozen recommended split), custom_total (auto-split total), or custom_per_loan",
    )
    total_paid: float | None = Field(
        default=None,
        ge=0.0,
        description="Total dollars paid in this month when mode is custom_total (or summary total)",
    )
    loan_payments: dict[str, float] = Field(
        default_factory=dict,
        description="Exact dollars paid per loan_id for suggested or custom_per_loan modes",
    )


class LoanProfile(BaseModel):
    """Serializable profile containing plan configuration, loans, and recorded payments."""

    config: PlanConfig
    loans: list[LoanInput]
    payment_records: dict[str, MonthPaymentRecord] = Field(
        default_factory=dict,
        description="Optional per-month (YYYY-MM) confirmed or custom actual payment records",
    )


class LoanMonthDetail(BaseModel):
    """Per-loan breakdown for a single simulated month."""

    loan_id: str
    loan_name: str
    loan_type: LoanType
    status: EffectiveStatus
    effective_apr: float
    stated_apr: float
    autopay_discount_apr: float = 0.0
    starting_principal: float
    starting_accrued_interest: float
    interest_accrued: float
    subsidized_interest_covered: float
    daily_interest_dollars: float = 0.0
    days_in_month: int = 30
    minimum_due: float
    recommended_payment: float
    extra_avalanche_payment: float
    paid_to_interest: float
    paid_to_principal: float
    ending_principal: float
    ending_accrued_interest: float
    ending_total_balance: float
    is_avalanche_target: bool = False
    paid_off_this_month: bool = False


class MonthSnapshot(BaseModel):
    """Aggregate monthly snapshot across all loans."""

    month_index: int
    month: str  # YYYY-MM
    year: int
    month_num: int
    total_starting_balance: float
    total_interest_accrued: float
    total_subsidized_interest_covered: float
    total_daily_interest: float = 0.0
    total_minimum_due: float
    total_payment: float
    total_extra_payment: float
    total_paid_to_interest: float
    total_paid_to_principal: float
    total_ending_balance: float
    total_ending_principal: float
    total_ending_accrued_interest: float
    budget_shortfall: float
    active_target_loan_id: str | None = None
    active_target_loan_name: str | None = None
    payment_status: PaymentStatus = "planned"
    loans: list[LoanMonthDetail]


class LoanPayoffSummary(BaseModel):
    """Summary payoff metrics for each individual loan."""

    loan_id: str
    loan_name: str
    loan_type: LoanType
    stated_apr: float
    initial_total_balance: float
    total_paid: float
    total_interest_paid: float
    subsidized_interest_covered: float
    payoff_month: str | None
    months_to_payoff: int | None
    first_month_payment: float
    first_month_status: EffectiveStatus
    initial_daily_interest: float = 0.0


class KpiSummary(BaseModel):
    """Top-level KPIs comparing the Debt Avalanche plan against Minimum-Only."""

    total_initial_principal: float
    total_initial_accrued_interest: float
    total_initial_debt: float
    weighted_average_apr: float
    monthly_budget: float
    current_month_minimum_due: float
    peak_minimum_due: float
    peak_minimum_month: str | None
    first_month_extra_avalanche: float
    budget_covers_all_minimums: bool
    first_shortfall_month: str | None
    max_monthly_shortfall: float

    # Avalanche outcomes
    avalanche_payoff_month: str | None
    avalanche_months_to_payoff: int | None
    avalanche_total_interest_paid: float
    avalanche_total_paid: float
    avalanche_paid_off: bool

    # Minimum-only baseline outcomes
    baseline_payoff_month: str | None
    baseline_months_to_payoff: int | None
    baseline_total_interest_paid: float
    baseline_total_paid: float
    baseline_paid_off: bool

    # Savings
    interest_saved: float
    months_saved: int
    subsidized_interest_covered: float
    current_total_daily_interest: float = 0.0
    year1_ending_daily_interest: float = 0.0
    first_avalanche_target_name: str | None
    first_avalanche_target_apr: float | None
    confirmed_months_count: int = 0
    remaining_debt_after_confirmed: float | None = None


class YearlyPlanSummary(BaseModel):
    """Annual summary grouping monthly repayment snapshots into 12-month plan years."""

    year: int
    start_month: str = ""
    end_month: str = ""
    months_in_year: int
    starting_balance: float
    ending_balance: float
    total_paid: float
    total_paid_to_principal: float
    total_paid_to_interest: float
    subsidized_interest_covered: float
    loans_paid_off_in_year: list[str]
    months: list[MonthSnapshot]


class SimulationResult(BaseModel):
    """Full response returned to the frontend for visualization and export."""

    config: PlanConfig
    kpis: KpiSummary
    loan_summaries: list[LoanPayoffSummary]
    avalanche_schedule: list[MonthSnapshot]
    baseline_schedule: list[MonthSnapshot]
    yearly_plans: list[YearlyPlanSummary]
    warnings: list[str]
