"""Unit tests for the Debt Avalanche financial engine and JSON/TXT I/O."""

from __future__ import annotations

from backend.io_handlers import (
    export_profile_json,
    export_profile_txt,
    export_repayment_report_txt,
    import_profile_json,
    import_profile_txt,
)
from backend.loan_engine import determine_loan_status, simulate_repayment
from backend.models import LoanInput, LoanProfile, MonthPaymentRecord, PlanConfig


def test_graduation_and_grace_period_status_transitions() -> None:
    loan = LoanInput(
        id="l1",
        name="Sub Loan",
        loan_type="subsidized",
        principal=4000.0,
        apr=5.0,
        minimum_payment=50.0,
        status_mode="auto",
    )
    config = PlanConfig(
        monthly_budget=300.0,
        start_month="2026-12",
        graduation_month="2027-02",
        grace_period_months=6,
        post_grace_deferment_months=0,
    )
    res = simulate_repayment([loan], config)
    months = {m.month: m.loans[0] for m in res.avalanche_schedule}

    # 2026-12 through 2027-02: in_school (subsidized -> 0% effective APR, $0 interest accrued)
    assert months["2026-12"].status == "in_school"
    assert months["2026-12"].interest_accrued == 0.0
    assert months["2026-12"].subsidized_interest_covered > 0.0
    assert months["2027-02"].status == "in_school"

    # 2027-03 through 2027-08 (6 months): grace
    assert months["2027-03"].status == "grace"
    assert months["2027-08"].status == "grace"
    assert months["2027-08"].minimum_due == 0.0
    assert months["2027-08"].interest_accrued == 0.0

    # 2027-09: repayment starts (if still has balance, or earlier if paid off by avalanche)
    # Check using determine_loan_status directly for 2027-09:
    from backend.loan_engine import ym_to_index

    assert (
        determine_loan_status(loan, config, ym_to_index("2027-09"), 9, 1000.0)
        == "repayment"
    )


def test_avalanche_prioritizes_unsubsidized_over_in_school_subsidized() -> None:
    """Even if Subsidized has a higher stated APR, while in school its effective APR is 0%,
    so Avalanche must target the Unsubsidized loan first."""
    sub_loan = LoanInput(
        id="sub",
        name="High APR Subsidized",
        loan_type="subsidized",
        principal=5000.0,
        apr=7.5,
        minimum_payment=60.0,
        status_mode="auto",
    )
    unsub_loan = LoanInput(
        id="unsub",
        name="Lower APR Unsubsidized",
        loan_type="unsubsidized",
        principal=3000.0,
        apr=5.5,
        minimum_payment=40.0,
        status_mode="auto",
    )
    config = PlanConfig(
        monthly_budget=500.0,
        start_month="2026-12",
        graduation_month="2027-12",
        grace_period_months=6,
    )
    res = simulate_repayment([sub_loan, unsub_loan], config)
    first_month = res.avalanche_schedule[0]
    assert first_month.active_target_loan_id == "unsub"
    details = {d.loan_id: d for d in first_month.loans}
    assert details["unsub"].recommended_payment == 500.0
    assert details["sub"].recommended_payment == 0.0
    assert details["sub"].interest_accrued == 0.0
    assert details["unsub"].interest_accrued > 0.0


def test_avalanche_saves_interest_vs_minimum_only() -> None:
    loans = [
        LoanInput(
            id="low",
            name="Low APR",
            loan_type="unsubsidized",
            principal=6000.0,
            apr=4.0,
            minimum_payment=70.0,
            status_mode="repayment",
        ),
        LoanInput(
            id="high",
            name="High APR",
            loan_type="unsubsidized",
            principal=6000.0,
            apr=8.5,
            minimum_payment=80.0,
            status_mode="repayment",
        ),
    ]
    config = PlanConfig(
        monthly_budget=450.0,
        start_month="2026-12",
    )
    res = simulate_repayment(loans, config)
    assert res.kpis.avalanche_paid_off is True
    assert res.kpis.baseline_paid_off is True
    assert res.kpis.first_avalanche_target_name == "High APR"
    assert res.kpis.interest_saved > 0
    assert res.kpis.months_saved > 0
    assert res.kpis.avalanche_total_interest_paid < res.kpis.baseline_total_interest_paid

    # Verify Month 1 pays Low APR its exact $70 minimum and puts all $300 extra into High APR ($80 min + $300 extra = $380)
    m1_by_id = {d.loan_id: d for d in res.avalanche_schedule[0].loans}
    assert m1_by_id["low"].minimum_due == 70.0
    assert m1_by_id["low"].extra_avalanche_payment == 0.0
    assert m1_by_id["low"].recommended_payment == 70.0
    assert m1_by_id["high"].minimum_due == 80.0
    assert m1_by_id["high"].extra_avalanche_payment == 300.0
    assert m1_by_id["high"].recommended_payment == 380.0


def test_budget_shortfall_warning() -> None:
    loans = [
        LoanInput(
            id="l1",
            name="Loan 1",
            loan_type="unsubsidized",
            principal=5000.0,
            apr=6.0,
            minimum_payment=200.0,
            status_mode="repayment",
        ),
        LoanInput(
            id="l2",
            name="Loan 2",
            loan_type="subsidized",
            principal=5000.0,
            apr=5.0,
            minimum_payment=150.0,
            status_mode="repayment",
        ),
    ]
    config = PlanConfig(monthly_budget=250.0, start_month="2026-12")
    res = simulate_repayment(loans, config)
    assert res.kpis.budget_covers_all_minimums is False
    assert res.kpis.max_monthly_shortfall == 100.0
    assert res.kpis.first_shortfall_month == "2026-12"
    assert any("Budget shortfall" in w for w in res.warnings)


def test_capitalize_at_repayment_toggle() -> None:
    loan = LoanInput(
        id="u1",
        name="Unsub",
        loan_type="unsubsidized",
        principal=10000.0,
        accrued_interest=0.0,
        apr=6.0,
        minimum_payment=120.0,
        status_mode="auto",
    )
    cfg_no_cap = PlanConfig(
        monthly_budget=0.0,
        start_month="2026-12",
        graduation_month="2026-12",
        grace_period_months=1,
        capitalize_at_repayment=False,
        max_months=12,
    )
    cfg_cap = cfg_no_cap.model_copy(update={"capitalize_at_repayment": True})

    # Wait: with $0 budget and $120 min payment, month 3 (2027-02) enters repayment.
    res_no_cap = simulate_repayment([loan], cfg_no_cap)
    res_cap = simulate_repayment([loan], cfg_cap)

    m_no_cap = res_no_cap.avalanche_schedule[2].loans[0]
    m_cap = res_cap.avalanche_schedule[2].loans[0]
    assert m_no_cap.starting_principal == 10000.0
    assert m_no_cap.starting_accrued_interest == 100.0
    assert m_cap.starting_principal == 10100.0
    assert m_cap.starting_accrued_interest == 0.0


def test_json_and_txt_roundtrip_and_report() -> None:
    profile = LoanProfile(
        config=PlanConfig(
            monthly_budget=750.0,
            start_month="2026-12",
            graduation_month="2027-05",
            grace_period_months=6,
            post_grace_deferment_months=1,
            capitalize_at_repayment=True,
        ),
        loans=[
            LoanInput(
                id="a",
                name="Sub 1",
                loan_type="subsidized",
                principal=4000.0,
                accrued_interest=0.0,
                apr=4.5,
                minimum_payment=45.0,
                status_mode="auto",
            ),
            LoanInput(
                id="b",
                name="Unsub 1",
                loan_type="unsubsidized",
                principal=6000.0,
                accrued_interest=150.0,
                apr=6.8,
                minimum_payment=70.0,
                status_mode="repayment",
            ),
        ],
    )

    json_str = export_profile_json(profile)
    restored_json = import_profile_json(json_str)
    assert restored_json.config == profile.config
    assert len(restored_json.loans) == 2
    assert restored_json.loans[1].accrued_interest == 150.0

    txt_str = export_profile_txt(profile)
    restored_txt = import_profile_txt(txt_str)
    assert restored_txt.config.monthly_budget == 750.0
    assert restored_txt.config.graduation_month == "2027-05"
    assert restored_txt.config.capitalize_at_repayment is True
    assert len(restored_txt.loans) == 2
    assert restored_txt.loans[0].loan_type == "subsidized"
    assert restored_txt.loans[1].status_mode == "repayment"

    sim = simulate_repayment(profile.loans, profile.config)
    report = export_repayment_report_txt(sim)
    assert "STUDENT LOAN DEBT AVALANCHE REPAYMENT REPORT" in report
    assert "Sub 1" in report
    assert "Unsub 1" in report


def test_daily_interest_accrual_scales_as_principal_shrinks() -> None:
    """User-provided current_daily_interest must accrue by calendar days and scale down as principal drops."""
    loan = LoanInput(
        id="d1",
        name="Daily Loan",
        loan_type="unsubsidized",
        principal=10000.0,
        accrued_interest=0.0,
        apr=7.305,
        minimum_payment=200.0,
        status_mode="repayment",
        current_daily_interest=2.00,  # $2.00/day on $10,000 initial principal
    )
    config = PlanConfig(
        monthly_budget=1000.0,
        start_month="2027-01",
        interest_accrual_mode="daily",
    )
    res = simulate_repayment([loan], config)
    m1 = res.avalanche_schedule[0]
    m2 = res.avalanche_schedule[1]

    # Month 1 (Jan, 31 days): $2.00/day * 31 = $62.00
    assert m1.total_daily_interest == 2.00
    assert m1.loans[0].days_in_month == 31
    assert m1.loans[0].interest_accrued == 62.00

    # After $1000 payment ($62 int + $938 principal), remaining principal is $9062
    # Month 2 (Feb 2027, 28 days): daily interest shrinks proportionally (~$1.8124/day)
    assert m2.loans[0].starting_principal == 9062.00
    assert m2.loans[0].days_in_month == 28
    assert m2.total_daily_interest < m1.total_daily_interest
    assert m2.total_daily_interest == 1.81


def test_auto_accrued_interest_to_today() -> None:
    from datetime import date, timedelta
    from backend.loan_engine import compute_accrued_interest_to_today

    ref_today = date(2026, 11, 30)
    disb_100_days_ago = (ref_today - timedelta(days=100)).isoformat()

    unsub = LoanInput(
        id="u1",
        name="Unsub",
        loan_type="unsubsidized",
        principal=5000.0,
        accrued_interest=0.0,
        apr=7.305,
        minimum_payment=60.0,
        status_mode="auto",
        current_daily_interest=1.00,
        disbursement_date=disb_100_days_ago,
        auto_accrued_to_today=True,
    )
    sub_in_school = LoanInput(
        id="s1",
        name="Sub",
        loan_type="subsidized",
        principal=5000.0,
        accrued_interest=0.0,
        apr=6.0,
        minimum_payment=60.0,
        status_mode="auto",
        disbursement_date=disb_100_days_ago,
        auto_accrued_to_today=True,
    )
    config = PlanConfig(
        monthly_budget=300.0,
        start_month="2026-12",
        graduation_month="2027-05",
        grace_period_months=6,
        interest_accrual_mode="daily",
    )

    acc_unsub, days_u, daily_u = compute_accrued_interest_to_today(unsub, config, as_of=ref_today)
    assert days_u == 100
    assert acc_unsub == 100.00
    assert daily_u == 1.0

    acc_sub, days_s, daily_s = compute_accrued_interest_to_today(sub_in_school, config, as_of=ref_today)
    assert days_s == 0
    assert acc_sub == 0.0
    assert daily_s == 0.0


def test_autopay_temporary_and_standard_relief_and_json_config_roundtrip() -> None:
    """Verify 1.00% autopay reduction Jul 2026-Jun 2028, 0.25% Jul 2028+, and full JSON config save."""
    loan = LoanInput(
        id="ap1",
        name="Repay Loan",
        loan_type="unsubsidized",
        principal=12000.0,
        accrued_interest=0.0,
        apr=7.0,
        minimum_payment=150.0,
        status_mode="repayment",
    )
    cfg_no_autopay = PlanConfig(
        monthly_budget=400.0,
        start_month="2028-05",
        graduation_month="2026-05",
        grace_period_months=6,
        post_grace_deferment_months=2,
        capitalize_at_repayment=True,
        interest_accrual_mode="daily",
        autopay_enabled=False,
    )
    cfg_autopay = cfg_no_autopay.model_copy(update={"autopay_enabled": True})

    # Verify full Monthly Budget & Timeline config round-trips cleanly in JSON
    profile = LoanProfile(config=cfg_autopay, loans=[loan])
    restored = import_profile_json(export_profile_json(profile))
    assert restored.config == cfg_autopay

    res_off = simulate_repayment([loan], cfg_no_autopay)
    res_on = simulate_repayment([loan], cfg_autopay)

    assert res_on.kpis.avalanche_total_interest_paid < res_off.kpis.avalanche_total_interest_paid

    by_month = {m.month: m.loans[0] for m in res_on.avalanche_schedule}
    # 2028-05 and 2028-06 are within Jul 1, 2026 - Jun 30, 2028 -> 1.00% off -> 6.00% effective APR
    assert by_month["2028-05"].autopay_discount_apr == 1.00
    assert by_month["2028-05"].effective_apr == 6.00
    assert by_month["2028-06"].autopay_discount_apr == 1.00
    assert by_month["2028-06"].effective_apr == 6.00
    # 2028-07 reverts to 0.25% off -> 6.75% effective APR
    assert by_month["2028-07"].autopay_discount_apr == 0.25
    assert by_month["2028-07"].effective_apr == 6.75


def test_payment_records_recalculate_kpis_and_roundtrip() -> None:
    """Confirming suggested or custom monthly payments updates balances, payoff date, and KPIs."""
    loans = [
        LoanInput(
            id="l_low",
            name="Low APR",
            loan_type="unsubsidized",
            principal=3000.0,
            apr=4.0,
            minimum_payment=50.0,
            status_mode="repayment",
        ),
        LoanInput(
            id="l_high",
            name="High APR",
            loan_type="unsubsidized",
            principal=4000.0,
            apr=9.0,
            minimum_payment=60.0,
            status_mode="repayment",
        ),
    ]
    config = PlanConfig(monthly_budget=400.0, start_month="2026-12")
    base_res = simulate_repayment(loans, config)
    assert base_res.kpis.confirmed_months_count == 0
    assert base_res.kpis.remaining_debt_after_confirmed is None

    # Record a large custom total payment in Month 1 ($2,500) and custom per-loan in Month 2
    records = {
        "2026-12": MonthPaymentRecord(mode="custom_total", total_paid=2500.0),
        "2027-01": MonthPaymentRecord(
            mode="custom_per_loan",
            total_paid=200.0,
            loan_payments={"l_low": 50.0, "l_high": 150.0},
        ),
    }
    custom_res = simulate_repayment(loans, config, records)
    assert custom_res.avalanche_schedule[0].payment_status == "paid_custom"
    assert custom_res.avalanche_schedule[0].total_payment == 2500.0
    assert custom_res.avalanche_schedule[1].payment_status == "paid_custom"
    assert custom_res.avalanche_schedule[1].total_payment == 200.0
    assert custom_res.avalanche_schedule[2].payment_status == "planned"
    assert custom_res.kpis.confirmed_months_count == 2
    assert custom_res.kpis.remaining_debt_after_confirmed == custom_res.avalanche_schedule[1].total_ending_balance
    assert custom_res.kpis.avalanche_months_to_payoff < base_res.kpis.avalanche_months_to_payoff
    assert custom_res.kpis.avalanche_total_interest_paid < base_res.kpis.avalanche_total_interest_paid
    assert custom_res.kpis.interest_saved > base_res.kpis.interest_saved

    # Verify suggested mode freezes exact per-loan payments even if future monthly_budget changes
    first_snap = base_res.avalanche_schedule[0]
    frozen_splits = {ld.loan_id: ld.recommended_payment for ld in first_snap.loans}
    suggested_record = {
        "2026-12": MonthPaymentRecord(
            mode="suggested",
            total_paid=first_snap.total_payment,
            loan_payments=frozen_splits,
        )
    }
    higher_budget_cfg = config.model_copy(update={"monthly_budget": 1000.0})
    frozen_res = simulate_repayment(loans, higher_budget_cfg, suggested_record)
    assert frozen_res.avalanche_schedule[0].payment_status == "paid_suggested"
    assert frozen_res.avalanche_schedule[0].total_payment == 400.0
    assert frozen_res.avalanche_schedule[1].total_payment == 1000.0

    # Roundtrip payment_records through JSON and TXT
    profile = LoanProfile(config=config, loans=loans, payment_records=records)
    restored_json = import_profile_json(export_profile_json(profile))
    assert restored_json.payment_records["2026-12"].total_paid == 2500.0
    assert restored_json.payment_records["2027-01"].loan_payments["l_high"] == 150.0

    txt_out = export_profile_txt(profile)
    restored_txt = import_profile_txt(txt_out)
    assert restored_txt.payment_records["2026-12"].mode == "custom_total"
    assert restored_txt.payment_records["2026-12"].total_paid == 2500.0
    assert restored_txt.payment_records["2027-01"].loan_payments["l_high"] == 150.0


def test_yearly_plans_group_by_12_month_plan_years_from_start() -> None:
    """Visual yearly plan groups rolling 12-month periods from start_month, not Jan-Dec calendar stubs."""
    loan = LoanInput(
        id="y1",
        name="Loan",
        loan_type="unsubsidized",
        principal=5000.0,
        apr=6.0,
        minimum_payment=100.0,
        status_mode="repayment",
    )
    config = PlanConfig(monthly_budget=300.0, start_month="2026-12")
    res = simulate_repayment([loan], config)

    assert len(res.yearly_plans) >= 2
    yr1 = res.yearly_plans[0]
    assert yr1.year == 1
    assert yr1.months_in_year == 12
    assert yr1.start_month == "2026-12"
    assert yr1.end_month == "2027-11"
    assert res.yearly_plans[1].year == 2
    assert res.yearly_plans[1].start_month == "2027-12"
