"""Core Debt Avalanche simulation engine with school/grace/deferment handling."""

from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date
from typing import Literal

from backend.models import (
    EffectiveStatus,
    KpiSummary,
    LoanInput,
    LoanMonthDetail,
    LoanPayoffSummary,
    MonthPaymentRecord,
    MonthSnapshot,
    PaymentStatus,
    PlanConfig,
    SimulationResult,
    YearlyPlanSummary,
)


def parse_ym(ym: str) -> tuple[int, int]:
    """Parse a YYYY-MM string into (year, month)."""
    year_str, month_str = ym.split("-")
    return int(year_str), int(month_str)


def ym_to_index(ym: str) -> int:
    """Convert YYYY-MM into a monotonic integer month index."""
    year, month = parse_ym(ym)
    return year * 12 + (month - 1)


def index_to_ym(idx: int) -> str:
    """Convert a monotonic integer month index back into YYYY-MM."""
    year = idx // 12
    month = (idx % 12) + 1
    return f"{year:04d}-{month:02d}"


def add_months(ym: str, offset: int) -> str:
    """Add `offset` months to a YYYY-MM string."""
    return index_to_ym(ym_to_index(ym) + offset)


def _round_cents(val: float) -> float:
    """Round monetary values cleanly to 2 decimal places."""
    rounded = round(val + 1e-12, 2)
    return 0.0 if abs(rounded) < 0.005 else rounded


@dataclass
class _LoanState:
    spec: LoanInput
    principal: float
    accrued_interest: float
    daily_rate_factor: float = 0.0
    prev_status: EffectiveStatus | None = None
    total_paid: float = 0.0
    total_interest_paid: float = 0.0
    subsidized_interest_covered: float = 0.0
    payoff_month: str | None = None
    months_to_payoff: int | None = None
    first_month_payment: float = 0.0
    first_month_status: EffectiveStatus = "repayment"
    initial_daily_interest: float = 0.0


def get_loan_daily_rate_factor(loan: LoanInput) -> float:
    """Return daily interest rate factor per dollar of principal.

    If user entered a custom `current_daily_interest` ($/day) on a positive principal,
    preserve that exact ratio so daily interest scales down proportionally as principal shrinks.
    Otherwise use standard federal student loan simple daily factor: APR / 100 / 365.25.
    """
    if loan.current_daily_interest is not None and loan.principal > 0:
        return loan.current_daily_interest / loan.principal
    return (loan.apr / 100.0) / 365.25


def compute_accrued_interest_to_today(
    loan: LoanInput,
    config: PlanConfig,
    as_of: date | None = None,
) -> tuple[float, int, float]:
    """Compute unpaid accrued interest from disbursement_date up to `as_of` (default: today).

    Returns:
        (accrued_interest_dollars, days_accruing, current_active_daily_dollars)
    """
    ref_date = as_of or date.today()
    daily_rate = get_loan_daily_rate_factor(loan)
    raw_daily_dollars = loan.principal * daily_rate

    # Determine whether the loan is currently accruing interest as of ref_date
    ref_ym = ref_date.strftime("%Y-%m")
    ref_idx = ym_to_index(ref_ym)
    curr_status = determine_loan_status(
        loan, config, ref_idx, 0, _round_cents(loan.principal + loan.accrued_interest)
    )
    active_daily = (
        0.0
        if (loan.loan_type == "subsidized" and curr_status in ("in_school", "grace", "deferment"))
        else raw_daily_dollars
    )

    if not loan.disbursement_date:
        return _round_cents(loan.accrued_interest), 0, round(active_daily, 3)

    disb_date = date.fromisoformat(loan.disbursement_date)
    if disb_date >= ref_date or loan.principal <= 0:
        return 0.0, 0, round(active_daily, 3)

    if loan.loan_type == "unsubsidized":
        days_accruing = (ref_date - disb_date).days
    else:
        if loan.status_mode in ("in_school", "grace", "deferment"):
            days_accruing = 0
        elif loan.status_mode == "repayment" or not config.graduation_month:
            days_accruing = (ref_date - disb_date).days
        else:
            rep_start_ym = add_months(
                config.graduation_month,
                config.grace_period_months
                + config.post_grace_deferment_months
                + loan.custom_deferment_months
                + 1,
            )
            rep_y, rep_m = parse_ym(rep_start_ym)
            rep_start_date = date(rep_y, rep_m, 1)
            if ref_date <= rep_start_date:
                days_accruing = 0
            else:
                eff_start = max(disb_date, rep_start_date)
                days_accruing = max(0, (ref_date - eff_start).days)

    accrued = _round_cents(days_accruing * raw_daily_dollars)
    return accrued, days_accruing, round(active_daily, 3)


def determine_loan_status(
    loan: LoanInput,
    config: PlanConfig,
    curr_ym_idx: int,
    month_offset: int,
    total_balance: float,
) -> EffectiveStatus:
    """Determine the loan's status for a specific simulation month."""
    if total_balance <= 0.005:
        return "paid_off"

    if loan.status_mode != "auto":
        return loan.status_mode

    if config.graduation_month:
        grad_idx = ym_to_index(config.graduation_month)
        grace_end_idx = grad_idx + config.grace_period_months
        defer_end_idx = (
            grace_end_idx
            + config.post_grace_deferment_months
            + loan.custom_deferment_months
        )
        if curr_ym_idx <= grad_idx:
            return "in_school"
        if curr_ym_idx <= grace_end_idx:
            return "grace"
        if curr_ym_idx <= defer_end_idx:
            return "deferment"
        return "repayment"

    total_defer = config.post_grace_deferment_months + loan.custom_deferment_months
    if month_offset < total_defer:
        return "deferment"
    return "repayment"


def autopay_rate_reduction(
    curr_ym: str, status: EffectiveStatus, autopay_enabled: bool
) -> float:
    """Return APR percentage-point reduction from auto-debit enrollment.

    Legislation effective July 1, 2026 through June 30, 2028 provides a temporary
    1.00% APR reduction (up from 0.25%) while enrolled in auto-debit during active
    repayment, reverting to 0.25% starting July 1, 2028.
    """
    if not autopay_enabled or status != "repayment":
        return 0.0
    if "2026-07" <= curr_ym <= "2028-06":
        return 1.00
    return 0.25


def _effective_apr(
    loan_type: str,
    stated_apr: float,
    status: EffectiveStatus,
    curr_ym: str = "",
    autopay_enabled: bool = False,
) -> float:
    """Return effective current APR including subsidized 0% deferment and auto-debit relief."""
    if loan_type == "subsidized" and status in ("in_school", "grace", "deferment"):
        return 0.0
    if status == "paid_off":
        return 0.0
    discount = autopay_rate_reduction(curr_ym, status, autopay_enabled) if curr_ym else 0.0
    return round(max(0.0, stated_apr - discount), 3)


def _avalanche_sort_key(
    state: _LoanState,
    status: EffectiveStatus,
    curr_ym: str = "",
    autopay_enabled: bool = False,
) -> tuple:
    """Sort key descending by effective APR, then stated APR, ascending by balance."""
    eff_apr = _effective_apr(
        state.spec.loan_type, state.spec.apr, status, curr_ym, autopay_enabled
    )
    total_bal = state.principal + state.accrued_interest
    type_rank = 0 if state.spec.loan_type == "unsubsidized" else 1
    return (-eff_apr, -state.spec.apr, total_bal, type_rank, state.spec.name.lower())


def _allocate_payments(
    states: list[_LoanState],
    statuses: dict[str, EffectiveStatus],
    monthly_budget: float,
    strategy: Literal["avalanche", "minimum_only"],
    curr_ym: str = "",
    autopay_enabled: bool = False,
) -> tuple[dict[str, float], dict[str, float], dict[str, float], float, str | None]:
    """Allocate monthly payments across loans according to the chosen strategy.

    Returns:
        payments: total payment allocated per loan_id
        minimums: required minimum due per loan_id
        extras: extra avalanche payment above minimum per loan_id
        shortfall: positive if monthly_budget < sum of required minimums
        target_loan_id: the primary avalanche target loan receiving extra payment
    """
    minimums: dict[str, float] = {}
    payments: dict[str, float] = {}
    extras: dict[str, float] = {}

    for st in states:
        lid = st.spec.id
        status = statuses[lid]
        payoff = _round_cents(st.principal + st.accrued_interest)
        if status == "repayment" and payoff > 0:
            minimums[lid] = min(_round_cents(st.spec.minimum_payment), payoff)
        else:
            minimums[lid] = 0.0
        payments[lid] = 0.0
        extras[lid] = 0.0

    if strategy == "minimum_only":
        for st in states:
            lid = st.spec.id
            payments[lid] = minimums[lid]
        return payments, minimums, extras, 0.0, None

    total_min_due = _round_cents(sum(minimums.values()))
    budget = _round_cents(monthly_budget)

    if budget < total_min_due and total_min_due > 0:
        shortfall = _round_cents(total_min_due - budget)
        # Allocate available budget proportionally toward required minimums
        remaining_budget = budget
        active_min_loans = [st for st in states if minimums[st.spec.id] > 0]
        for idx, st in enumerate(active_min_loans):
            lid = st.spec.id
            if idx == len(active_min_loans) - 1:
                alloc = min(remaining_budget, minimums[lid])
            else:
                share = budget * (minimums[lid] / total_min_due)
                alloc = min(_round_cents(share), minimums[lid], remaining_budget)
            payments[lid] = _round_cents(alloc)
            remaining_budget = _round_cents(remaining_budget - payments[lid])
        return payments, minimums, extras, shortfall, None

    # Budget covers all required minimums
    for st in states:
        lid = st.spec.id
        payments[lid] = minimums[lid]

    extra_pool = _round_cents(budget - total_min_due)
    unpaid_states = [
        st
        for st in states
        if _round_cents(st.principal + st.accrued_interest - payments[st.spec.id]) > 0
    ]
    unpaid_states.sort(
        key=lambda s: _avalanche_sort_key(s, statuses[s.spec.id], curr_ym, autopay_enabled)
    )

    target_loan_id: str | None = unpaid_states[0].spec.id if (unpaid_states and extra_pool > 0) else None

    for st in unpaid_states:
        if extra_pool <= 0:
            break
        lid = st.spec.id
        payoff_left = _round_cents(st.principal + st.accrued_interest - payments[lid])
        if payoff_left <= 0:
            continue
        extra_amt = min(extra_pool, payoff_left)
        extras[lid] = _round_cents(extra_amt)
        payments[lid] = _round_cents(payments[lid] + extra_amt)
        extra_pool = _round_cents(extra_pool - extra_amt)

    return payments, minimums, extras, 0.0, target_loan_id


def _apply_explicit_payments(
    states: list[_LoanState],
    statuses: dict[str, EffectiveStatus],
    loan_payments: dict[str, float],
    curr_ym: str = "",
    autopay_enabled: bool = False,
) -> tuple[dict[str, float], dict[str, float], dict[str, float], float, str | None]:
    """Apply explicit per-loan payment amounts recorded by the user for a month."""
    minimums: dict[str, float] = {}
    payments: dict[str, float] = {}
    extras: dict[str, float] = {}

    for st in states:
        lid = st.spec.id
        status = statuses[lid]
        payoff = _round_cents(st.principal + st.accrued_interest)
        if status == "repayment" and payoff > 0:
            minimums[lid] = min(_round_cents(st.spec.minimum_payment), payoff)
        else:
            minimums[lid] = 0.0

        desired = _round_cents(max(0.0, float(loan_payments.get(lid, 0.0))))
        payments[lid] = _round_cents(min(desired, payoff))
        extras[lid] = _round_cents(max(0.0, payments[lid] - minimums[lid]))

    total_min_due = _round_cents(sum(minimums.values()))
    total_paid = _round_cents(sum(payments.values()))
    shortfall = _round_cents(max(0.0, total_min_due - total_paid))

    extra_candidates = [st for st in states if extras[st.spec.id] > 0]
    if extra_candidates:
        extra_candidates.sort(
            key=lambda s: _avalanche_sort_key(s, statuses[s.spec.id], curr_ym, autopay_enabled)
        )
        target_loan_id: str | None = extra_candidates[0].spec.id
    else:
        target_loan_id = None

    return payments, minimums, extras, shortfall, target_loan_id


def _resolve_initial_loans(loans: list[LoanInput], config: PlanConfig) -> list[LoanInput]:
    """Resolve auto-computed unpaid accrued interest to today where enabled."""
    resolved: list[LoanInput] = []
    for loan in loans:
        if loan.auto_accrued_to_today and loan.disbursement_date:
            accrued, _, _ = compute_accrued_interest_to_today(loan, config)
            resolved.append(loan.model_copy(update={"accrued_interest": accrued}))
        else:
            resolved.append(loan)
    return resolved


def _run_simulation(
    loans: list[LoanInput],
    config: PlanConfig,
    strategy: Literal["avalanche", "minimum_only"],
    payment_records: dict[str, MonthPaymentRecord] | None = None,
) -> tuple[list[MonthSnapshot], list[_LoanState], bool]:
    """Run month-by-month simulation for either avalanche or minimum-only baseline."""
    states = [
        _LoanState(
            spec=loan,
            principal=_round_cents(loan.principal),
            accrued_interest=_round_cents(loan.accrued_interest),
            daily_rate_factor=get_loan_daily_rate_factor(loan),
        )
        for loan in loans
    ]

    if not states or all(_round_cents(s.principal + s.accrued_interest) <= 0 for s in states):
        return [], states, True

    start_idx = ym_to_index(config.start_month)
    schedule: list[MonthSnapshot] = []
    paid_off_all = False

    for month_offset in range(config.max_months):
        curr_idx = start_idx + month_offset
        curr_ym = index_to_ym(curr_idx)
        year, month_num = parse_ym(curr_ym)
        days_in_month = calendar.monthrange(year, month_num)[1]

        # Check if everything is already paid off
        if all(_round_cents(s.principal + s.accrued_interest) <= 0 for s in states):
            paid_off_all = True
            break

        # 1. Determine status and handle optional capitalization on transition to repayment
        statuses: dict[str, EffectiveStatus] = {}
        starting_principals: dict[str, float] = {}
        starting_accrued: dict[str, float] = {}
        interest_accrued_map: dict[str, float] = {}
        sub_covered_map: dict[str, float] = {}
        daily_dollars_map: dict[str, float] = {}
        autopay_discount_map: dict[str, float] = {}

        for st in states:
            lid = st.spec.id
            total_bal = _round_cents(st.principal + st.accrued_interest)
            status = determine_loan_status(st.spec, config, curr_idx, month_offset, total_bal)
            statuses[lid] = status

            if (
                config.capitalize_at_repayment
                and status == "repayment"
                and st.prev_status in ("in_school", "grace", "deferment")
                and st.accrued_interest > 0
            ):
                st.principal = _round_cents(st.principal + st.accrued_interest)
                st.accrued_interest = 0.0

            starting_principals[lid] = st.principal
            starting_accrued[lid] = st.accrued_interest

            # 2. Accrue interest (accounts for subsidized status, autopay relief, and shrinking principal)
            discount_apr = autopay_rate_reduction(curr_ym, status, config.autopay_enabled)
            autopay_discount_map[lid] = discount_apr
            adj_apr = max(0.0, st.spec.apr - discount_apr)

            if st.principal > 0 and status != "paid_off":
                if discount_apr > 0:
                    if st.spec.current_daily_interest is not None and st.spec.apr > 0:
                        eff_daily_rate = st.daily_rate_factor * (adj_apr / st.spec.apr)
                    elif st.spec.current_daily_interest is not None:
                        eff_daily_rate = max(0.0, st.daily_rate_factor - (discount_apr / 100.0 / 365.25))
                    else:
                        eff_daily_rate = (adj_apr / 100.0) / 365.25
                else:
                    eff_daily_rate = st.daily_rate_factor

                raw_daily_dollars = st.principal * eff_daily_rate
                if config.interest_accrual_mode == "daily":
                    potential_interest = _round_cents(raw_daily_dollars * days_in_month)
                else:
                    potential_interest = _round_cents(st.principal * (adj_apr / 100.0 / 12.0))

                if st.spec.loan_type == "subsidized" and status in ("in_school", "grace", "deferment"):
                    interest_accrued_map[lid] = 0.0
                    sub_covered_map[lid] = potential_interest
                    daily_dollars_map[lid] = 0.0
                    st.subsidized_interest_covered = _round_cents(
                        st.subsidized_interest_covered + potential_interest
                    )
                else:
                    interest_accrued_map[lid] = potential_interest
                    sub_covered_map[lid] = 0.0
                    daily_dollars_map[lid] = raw_daily_dollars
                    st.accrued_interest = _round_cents(st.accrued_interest + potential_interest)
            else:
                interest_accrued_map[lid] = 0.0
                sub_covered_map[lid] = 0.0
                daily_dollars_map[lid] = 0.0

        # 3. Allocate payments (applying user-recorded actuals if present for this month)
        record = (
            payment_records.get(curr_ym)
            if (strategy == "avalanche" and payment_records)
            else None
        )
        payment_status: PaymentStatus = "planned"
        if record is not None:
            if record.mode == "custom_total":
                payment_status = "paid_custom"
                actual_budget = (
                    record.total_paid if record.total_paid is not None else config.monthly_budget
                )
                payments, minimums, extras, shortfall, target_loan_id = _allocate_payments(
                    states, statuses, actual_budget, "avalanche", curr_ym, config.autopay_enabled
                )
            elif record.mode == "suggested" and not record.loan_payments:
                payment_status = "paid_suggested"
                payments, minimums, extras, shortfall, target_loan_id = _allocate_payments(
                    states,
                    statuses,
                    config.monthly_budget,
                    "avalanche",
                    curr_ym,
                    config.autopay_enabled,
                )
            else:
                payment_status = "paid_suggested" if record.mode == "suggested" else "paid_custom"
                payments, minimums, extras, shortfall, target_loan_id = _apply_explicit_payments(
                    states, statuses, record.loan_payments, curr_ym, config.autopay_enabled
                )
        else:
            payments, minimums, extras, shortfall, target_loan_id = _allocate_payments(
                states, statuses, config.monthly_budget, strategy, curr_ym, config.autopay_enabled
            )

        # 4. Apply payments and record details
        loan_details: list[LoanMonthDetail] = []
        total_start_bal = 0.0
        total_int_acc = 0.0
        total_sub_cov = 0.0
        total_daily_raw = 0.0
        total_min_due = 0.0
        total_payment = 0.0
        total_extra = 0.0
        total_paid_int = 0.0
        total_paid_prin = 0.0
        total_end_bal = 0.0
        total_end_prin = 0.0
        total_end_int = 0.0

        target_loan_name: str | None = None

        for st in states:
            lid = st.spec.id
            status = statuses[lid]
            start_p = starting_principals[lid]
            start_i = starting_accrued[lid]
            int_acc = interest_accrued_map[lid]
            sub_cov = sub_covered_map[lid]
            pmt = payments[lid]
            min_due = minimums[lid]
            ext = extras[lid]

            paid_to_int = min(pmt, st.accrued_interest)
            st.accrued_interest = _round_cents(st.accrued_interest - paid_to_int)

            rem_pmt = _round_cents(pmt - paid_to_int)
            paid_to_prin = min(rem_pmt, st.principal)
            st.principal = _round_cents(st.principal - paid_to_prin)

            actual_pmt = _round_cents(paid_to_int + paid_to_prin)
            end_bal = _round_cents(st.principal + st.accrued_interest)

            st.total_paid = _round_cents(st.total_paid + actual_pmt)
            st.total_interest_paid = _round_cents(st.total_interest_paid + paid_to_int)

            if month_offset == 0:
                st.first_month_payment = actual_pmt
                st.first_month_status = status
                st.initial_daily_interest = round(daily_dollars_map[lid], 3)

            paid_off_now = False
            if status != "paid_off" and end_bal <= 0.0 and (start_p + start_i) > 0:
                paid_off_now = True
                st.payoff_month = curr_ym
                st.months_to_payoff = month_offset + 1

            is_target = lid == target_loan_id
            if is_target:
                target_loan_name = st.spec.name

            st.prev_status = status if end_bal > 0 else "paid_off"

            loan_details.append(
                LoanMonthDetail(
                    loan_id=lid,
                    loan_name=st.spec.name,
                    loan_type=st.spec.loan_type,
                    status=status,
                    effective_apr=_effective_apr(
                        st.spec.loan_type,
                        st.spec.apr,
                        status,
                        curr_ym,
                        config.autopay_enabled,
                    ),
                    stated_apr=st.spec.apr,
                    autopay_discount_apr=autopay_discount_map[lid],
                    starting_principal=start_p,
                    starting_accrued_interest=start_i,
                    interest_accrued=int_acc,
                    subsidized_interest_covered=sub_cov,
                    daily_interest_dollars=round(daily_dollars_map[lid], 3),
                    days_in_month=days_in_month,
                    minimum_due=min_due,
                    recommended_payment=actual_pmt,
                    extra_avalanche_payment=ext,
                    paid_to_interest=paid_to_int,
                    paid_to_principal=paid_to_prin,
                    ending_principal=st.principal,
                    ending_accrued_interest=st.accrued_interest,
                    ending_total_balance=end_bal,
                    is_avalanche_target=is_target,
                    paid_off_this_month=paid_off_now,
                )
            )

            total_start_bal = _round_cents(total_start_bal + start_p + start_i)
            total_int_acc = _round_cents(total_int_acc + int_acc)
            total_sub_cov = _round_cents(total_sub_cov + sub_cov)
            total_daily_raw += daily_dollars_map[lid]
            total_min_due = _round_cents(total_min_due + min_due)
            total_payment = _round_cents(total_payment + actual_pmt)
            total_extra = _round_cents(total_extra + ext)
            total_paid_int = _round_cents(total_paid_int + paid_to_int)
            total_paid_prin = _round_cents(total_paid_prin + paid_to_prin)
            total_end_prin = _round_cents(total_end_prin + st.principal)
            total_end_int = _round_cents(total_end_int + st.accrued_interest)
            total_end_bal = _round_cents(total_end_bal + end_bal)

        schedule.append(
            MonthSnapshot(
                month_index=month_offset + 1,
                month=curr_ym,
                year=year,
                month_num=month_num,
                total_starting_balance=total_start_bal,
                total_interest_accrued=total_int_acc,
                total_subsidized_interest_covered=total_sub_cov,
                total_daily_interest=_round_cents(total_daily_raw),
                total_minimum_due=total_min_due,
                total_payment=total_payment,
                total_extra_payment=total_extra,
                total_paid_to_interest=total_paid_int,
                total_paid_to_principal=total_paid_prin,
                total_ending_balance=total_end_bal,
                total_ending_principal=total_end_prin,
                total_ending_accrued_interest=total_end_int,
                budget_shortfall=shortfall,
                active_target_loan_id=target_loan_id,
                active_target_loan_name=target_loan_name,
                payment_status=payment_status,
                loans=loan_details,
            )
        )

        if total_end_bal <= 0:
            paid_off_all = True
            break

    return schedule, states, paid_off_all


def _build_yearly_plans(schedule: list[MonthSnapshot]) -> list[YearlyPlanSummary]:
    """Group monthly snapshots into 12-month plan-year summaries relative to plan start."""
    if not schedule:
        return []

    yearly: list[YearlyPlanSummary] = []
    for idx in range(0, len(schedule), 12):
        months = schedule[idx : idx + 12]
        plan_year = (idx // 12) + 1
        paid_off_names: list[str] = []
        for snap in months:
            for ld in snap.loans:
                if ld.paid_off_this_month:
                    paid_off_names.append(ld.loan_name)

        yearly.append(
            YearlyPlanSummary(
                year=plan_year,
                start_month=months[0].month,
                end_month=months[-1].month,
                months_in_year=len(months),
                starting_balance=months[0].total_starting_balance,
                ending_balance=months[-1].total_ending_balance,
                total_paid=_round_cents(sum(m.total_payment for m in months)),
                total_paid_to_principal=_round_cents(sum(m.total_paid_to_principal for m in months)),
                total_paid_to_interest=_round_cents(sum(m.total_paid_to_interest for m in months)),
                subsidized_interest_covered=_round_cents(
                    sum(m.total_subsidized_interest_covered for m in months)
                ),
                loans_paid_off_in_year=paid_off_names,
                months=months,
            )
        )
    return yearly


def simulate_repayment(
    loans: list[LoanInput],
    config: PlanConfig,
    payment_records: dict[str, MonthPaymentRecord] | None = None,
) -> SimulationResult:
    """Simulate Debt Avalanche repayment and compare against Minimum-Only baseline."""
    resolved_loans = _resolve_initial_loans(loans, config)
    avalanche_schedule, av_states, av_paid_off = _run_simulation(
        resolved_loans, config, "avalanche", payment_records
    )
    baseline_schedule, base_states, base_paid_off = _run_simulation(
        resolved_loans, config, "minimum_only"
    )

    total_init_principal = _round_cents(sum(l.principal for l in resolved_loans))
    total_init_accrued = _round_cents(sum(l.accrued_interest for l in resolved_loans))
    total_init_debt = _round_cents(total_init_principal + total_init_accrued)

    if total_init_principal > 0:
        weighted_apr = round(
            sum(l.principal * l.apr for l in resolved_loans) / total_init_principal, 3
        )
    else:
        weighted_apr = 0.0

    confirmed_snaps = [s for s in avalanche_schedule if s.payment_status != "planned"]
    confirmed_months_count = len(confirmed_snaps)
    remaining_debt_after_confirmed = (
        confirmed_snaps[-1].total_ending_balance if confirmed_snaps else None
    )

    first_unpaid_idx = next(
        (i for i, s in enumerate(avalanche_schedule) if s.payment_status == "planned"),
        len(avalanche_schedule) - 1 if avalanche_schedule else 0,
    )
    active_snap = avalanche_schedule[first_unpaid_idx] if avalanche_schedule else None

    current_min_due = active_snap.total_minimum_due if active_snap else 0.0
    first_extra = active_snap.total_extra_payment if active_snap else 0.0

    peak_min_due = 0.0
    peak_min_month: str | None = None
    first_shortfall_month: str | None = None
    max_shortfall = 0.0

    for snap in avalanche_schedule:
        if snap.total_minimum_due > peak_min_due:
            peak_min_due = snap.total_minimum_due
            peak_min_month = snap.month
        if snap.budget_shortfall > 0 and snap.payment_status == "planned":
            if first_shortfall_month is None:
                first_shortfall_month = snap.month
            if snap.budget_shortfall > max_shortfall:
                max_shortfall = snap.budget_shortfall

    av_total_paid = _round_cents(sum(s.total_paid for s in av_states))
    av_total_int = _round_cents(sum(s.total_interest_paid for s in av_states))
    av_sub_covered = _round_cents(sum(s.subsidized_interest_covered for s in av_states))
    av_months = len(avalanche_schedule) if av_paid_off and avalanche_schedule else None
    av_payoff_month = avalanche_schedule[-1].month if av_paid_off and avalanche_schedule else None

    base_total_paid = _round_cents(sum(s.total_paid for s in base_states))
    base_total_int = _round_cents(sum(s.total_interest_paid for s in base_states))
    base_months = len(baseline_schedule) if base_paid_off and baseline_schedule else None
    base_payoff_month = baseline_schedule[-1].month if base_paid_off and baseline_schedule else None

    if av_paid_off and base_paid_off and av_months is not None and base_months is not None:
        interest_saved = _round_cents(base_total_int - av_total_int)
        months_saved = max(0, base_months - av_months)
    elif av_paid_off:
        interest_saved = _round_cents(max(0.0, base_total_int - av_total_int))
        months_saved = max(0, len(baseline_schedule) - (av_months or 0))
    else:
        interest_saved = 0.0
        months_saved = 0

    first_target_name = active_snap.active_target_loan_name if active_snap else None
    first_target_apr: float | None = None
    if active_snap and active_snap.active_target_loan_id:
        tid = active_snap.active_target_loan_id
        for ld in active_snap.loans:
            if ld.loan_id == tid:
                first_target_apr = ld.stated_apr
                break

    warnings: list[str] = []
    if not loans:
        warnings.append("Add at least one loan (or import a JSON/TXT file) to generate a plan.")
    if first_shortfall_month is not None:
        warnings.append(
            f"Budget shortfall: starting {first_shortfall_month}, your ${config.monthly_budget:,.2f}/mo "
            f"budget is up to ${max_shortfall:,.2f}/mo below the required minimum payments (${peak_min_due:,.2f}/mo peak)."
        )
    if loans and any(l.principal > 0 and l.minimum_payment == 0 for l in loans):
        warnings.append(
            "One or more loans have a $0 minimum payment; the minimum-only baseline assumes $0 due in repayment for those loans."
        )
    if loans and not av_paid_off:
        warnings.append(
            f"At ${config.monthly_budget:,.2f}/mo, loans are not fully paid off within {config.max_months} months. "
            "Try increasing your monthly payment budget."
        )

    loan_summaries: list[LoanPayoffSummary] = []
    for loan, st in zip(resolved_loans, av_states):
        loan_summaries.append(
            LoanPayoffSummary(
                loan_id=loan.id,
                loan_name=loan.name,
                loan_type=loan.loan_type,
                stated_apr=loan.apr,
                initial_total_balance=_round_cents(loan.principal + loan.accrued_interest),
                total_paid=st.total_paid,
                total_interest_paid=st.total_interest_paid,
                subsidized_interest_covered=st.subsidized_interest_covered,
                payoff_month=st.payoff_month,
                months_to_payoff=st.months_to_payoff,
                first_month_payment=st.first_month_payment,
                first_month_status=st.first_month_status,
                initial_daily_interest=st.initial_daily_interest,
            )
        )

    current_total_daily = active_snap.total_daily_interest if active_snap else 0.0
    if avalanche_schedule:
        yr1_idx = min(first_unpaid_idx + 11, len(avalanche_schedule) - 1)
        year1_ending_daily = avalanche_schedule[yr1_idx].total_daily_interest
    else:
        year1_ending_daily = 0.0

    kpis = KpiSummary(
        total_initial_principal=total_init_principal,
        total_initial_accrued_interest=total_init_accrued,
        total_initial_debt=total_init_debt,
        weighted_average_apr=weighted_apr,
        monthly_budget=_round_cents(config.monthly_budget),
        current_month_minimum_due=current_min_due,
        peak_minimum_due=peak_min_due,
        peak_minimum_month=peak_min_month,
        first_month_extra_avalanche=first_extra,
        budget_covers_all_minimums=(first_shortfall_month is None),
        first_shortfall_month=first_shortfall_month,
        max_monthly_shortfall=max_shortfall,
        avalanche_payoff_month=av_payoff_month,
        avalanche_months_to_payoff=av_months,
        avalanche_total_interest_paid=av_total_int,
        avalanche_total_paid=av_total_paid,
        avalanche_paid_off=av_paid_off,
        baseline_payoff_month=base_payoff_month,
        baseline_months_to_payoff=base_months,
        baseline_total_interest_paid=base_total_int,
        baseline_total_paid=base_total_paid,
        baseline_paid_off=base_paid_off,
        interest_saved=interest_saved,
        months_saved=months_saved,
        subsidized_interest_covered=av_sub_covered,
        current_total_daily_interest=current_total_daily,
        year1_ending_daily_interest=year1_ending_daily,
        first_avalanche_target_name=first_target_name,
        first_avalanche_target_apr=first_target_apr,
        confirmed_months_count=confirmed_months_count,
        remaining_debt_after_confirmed=remaining_debt_after_confirmed,
    )

    yearly_plans = _build_yearly_plans(avalanche_schedule)

    return SimulationResult(
        config=config,
        kpis=kpis,
        loan_summaries=loan_summaries,
        avalanche_schedule=avalanche_schedule,
        baseline_schedule=baseline_schedule,
        yearly_plans=yearly_plans,
        warnings=warnings,
    )
