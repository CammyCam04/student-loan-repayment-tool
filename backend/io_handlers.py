"""JSON and TXT import/export handlers for loan profiles and repayment reports."""

from __future__ import annotations

import csv
import io
import json
import uuid
from datetime import date

from backend.models import LoanInput, LoanProfile, MonthPaymentRecord, PlanConfig, SimulationResult


def export_profile_json(profile: LoanProfile) -> str:
    """Serialize a LoanProfile to formatted JSON."""
    return json.dumps(profile.model_dump(mode="json"), indent=2)


def import_profile_json(raw_text: str) -> LoanProfile:
    """Parse a JSON string into a validated LoanProfile."""
    data = json.loads(raw_text)
    if isinstance(data, list):
        today_ym = date.today().strftime("%Y-%m")
        loans = [LoanInput.model_validate(_ensure_loan_id(item, idx)) for idx, item in enumerate(data)]
        return LoanProfile(
            config=PlanConfig(monthly_budget=500.0, start_month=today_ym),
            loans=loans,
        )
    if isinstance(data, dict) and "loans" in data:
        loans_raw = data.get("loans", [])
        data["loans"] = [_ensure_loan_id(item, idx) for idx, item in enumerate(loans_raw)]
        return LoanProfile.model_validate(data)
    raise ValueError("JSON must be a profile object with 'config' and 'loans', or an array of loans.")


def _ensure_loan_id(item: dict, idx: int) -> dict:
    copy = dict(item)
    if not copy.get("id"):
        copy["id"] = f"loan-{idx + 1}-{uuid.uuid4().hex[:6]}"
    return copy


def export_profile_txt(profile: LoanProfile) -> str:
    """Export a LoanProfile as a clean, reloadable plain-text (.txt) file."""
    cfg = profile.config
    lines = [
        "# Student Loan Debt Avalanche Profile (TXT Format)",
        "# Lines starting with # are comments. Config uses KEY=VALUE.",
        f"MONTHLY_BUDGET={cfg.monthly_budget:.2f}",
        f"START_MONTH={cfg.start_month}",
        f"GRADUATION_MONTH={cfg.graduation_month or ''}",
        f"GRACE_PERIOD_MONTHS={cfg.grace_period_months}",
        f"POST_GRACE_DEFERMENT_MONTHS={cfg.post_grace_deferment_months}",
        f"CAPITALIZE_AT_REPAYMENT={'true' if cfg.capitalize_at_repayment else 'false'}",
        f"INTEREST_ACCRUAL_MODE={cfg.interest_accrual_mode}",
        f"AUTOPAY_ENABLED={'true' if cfg.autopay_enabled else 'false'}",
        "",
        "# Loans: name | loan_type (subsidized/unsubsidized) | principal | apr | minimum_payment | accrued_interest | status_mode | custom_deferment_months | current_daily_interest | disbursement_date | auto_accrued_to_today | loan_id",
    ]
    for loan in profile.loans:
        safe_name = loan.name.replace("|", "/")
        daily_str = f"{loan.current_daily_interest:.4f}" if loan.current_daily_interest is not None else ""
        disb_str = loan.disbursement_date or ""
        auto_str = "true" if loan.auto_accrued_to_today else "false"
        lines.append(
            f"{safe_name} | {loan.loan_type} | {loan.principal:.2f} | {loan.apr:.3f} | "
            f"{loan.minimum_payment:.2f} | {loan.accrued_interest:.2f} | "
            f"{loan.status_mode} | {loan.custom_deferment_months} | "
            f"{daily_str} | {disb_str} | {auto_str} | {loan.id}"
        )
    if profile.payment_records:
        lines.append("")
        lines.append("# Recorded Payments: PAYMENT=YYYY-MM | mode | total_paid | loan_id=amount;...")
        for ym in sorted(profile.payment_records.keys()):
            rec = profile.payment_records[ym]
            total_str = f"{rec.total_paid:.2f}" if rec.total_paid is not None else ""
            loan_str = ";".join(
                f"{lid}={amt:.2f}" for lid, amt in sorted(rec.loan_payments.items())
            )
            lines.append(f"PAYMENT={ym} | {rec.mode} | {total_str} | {loan_str}")
    return "\n".join(lines) + "\n"


def import_profile_txt(raw_text: str) -> LoanProfile:
    """Parse a plain-text (.txt) loan profile (pipe-delimited or CSV) into a LoanProfile."""
    today_ym = date.today().strftime("%Y-%m")
    cfg_dict: dict[str, object] = {
        "monthly_budget": 500.0,
        "start_month": today_ym,
        "graduation_month": None,
        "grace_period_months": 6,
        "post_grace_deferment_months": 0,
        "capitalize_at_repayment": False,
        "interest_accrual_mode": "monthly",
        "autopay_enabled": False,
    }
    loans: list[LoanInput] = []
    payment_records: dict[str, MonthPaymentRecord] = {}

    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue

        if line.upper().startswith("PAYMENT="):
            payload = line.split("=", 1)[1].strip()
            parts = [p.strip() for p in payload.split("|")]
            if parts and parts[0]:
                ym = parts[0]
                mode = parts[1] if len(parts) > 1 and parts[1] in ("suggested", "custom_total", "custom_per_loan") else "suggested"
                total_paid = float(parts[2]) if len(parts) > 2 and parts[2] else None
                loan_payments: dict[str, float] = {}
                if len(parts) > 3 and parts[3]:
                    for pair in parts[3].split(";"):
                        if "=" in pair:
                            lid, amt = pair.split("=", 1)
                            if lid.strip():
                                loan_payments[lid.strip()] = float(amt.strip())
                payment_records[ym] = MonthPaymentRecord(
                    mode=mode,  # type: ignore[arg-type]
                    total_paid=total_paid,
                    loan_payments=loan_payments,
                )
            continue

        if "=" in line and "|" not in line and "," not in line:
            key, val = line.split("=", 1)
            k = key.strip().upper()
            v = val.strip()
            if k == "MONTHLY_BUDGET":
                cfg_dict["monthly_budget"] = float(v)
            elif k == "START_MONTH" and v:
                cfg_dict["start_month"] = v
            elif k == "GRADUATION_MONTH":
                cfg_dict["graduation_month"] = v if v else None
            elif k == "GRACE_PERIOD_MONTHS":
                cfg_dict["grace_period_months"] = int(v)
            elif k == "POST_GRACE_DEFERMENT_MONTHS":
                cfg_dict["post_grace_deferment_months"] = int(v)
            elif k == "CAPITALIZE_AT_REPAYMENT":
                cfg_dict["capitalize_at_repayment"] = v.lower() in ("true", "1", "yes")
            elif k == "INTEREST_ACCRUAL_MODE" and v.lower() in ("daily", "monthly"):
                cfg_dict["interest_accrual_mode"] = v.lower()
            elif k == "AUTOPAY_ENABLED":
                cfg_dict["autopay_enabled"] = v.lower() in ("true", "1", "yes")
            continue

        # Parse loan line (either pipe-delimited or comma-delimited)
        if "|" in line:
            parts = [p.strip() for p in line.split("|")]
        else:
            parts = [p.strip() for p in next(csv.reader(io.StringIO(line)))]

        if not parts:
            continue

        # Skip header row if present
        first_lower = parts[0].lower()
        if first_lower in ("name", "loan_name", "loan"):
            continue

        if len(parts) < 4:
            raise ValueError(
                f"Invalid loan line '{line}'. Expected at least: name | type | principal | apr"
            )

        name = parts[0]
        loan_type_raw = parts[1].lower()
        if loan_type_raw in ("sub", "subsidized"):
            loan_type = "subsidized"
        elif loan_type_raw in ("unsub", "unsubsidized"):
            loan_type = "unsubsidized"
        else:
            raise ValueError(
                f"Invalid loan type '{parts[1]}' on line '{line}'. Use 'subsidized' or 'unsubsidized'."
            )

        principal = float(parts[2].replace("$", "").replace(",", ""))
        apr = float(parts[3].replace("%", ""))
        minimum_payment = (
            float(parts[4].replace("$", "").replace(",", "")) if len(parts) > 4 and parts[4] else 0.0
        )
        accrued_interest = (
            float(parts[5].replace("$", "").replace(",", "")) if len(parts) > 5 and parts[5] else 0.0
        )
        status_mode = parts[6].lower() if len(parts) > 6 and parts[6] else "auto"
        custom_defer = int(parts[7]) if len(parts) > 7 and parts[7] else 0
        current_daily = (
            float(parts[8].replace("$", "").replace(",", ""))
            if len(parts) > 8 and parts[8]
            else None
        )
        disbursement_date = parts[9] if len(parts) > 9 and parts[9] else None
        auto_accrued = (
            parts[10].lower() in ("true", "1", "yes") if len(parts) > 10 and parts[10] else False
        )
        loan_id = (
            parts[11]
            if len(parts) > 11 and parts[11]
            else f"loan-{len(loans) + 1}-{uuid.uuid4().hex[:6]}"
        )

        loans.append(
            LoanInput(
                id=loan_id,
                name=name,
                loan_type=loan_type,  # type: ignore[arg-type]
                principal=principal,
                apr=apr,
                minimum_payment=minimum_payment,
                accrued_interest=accrued_interest,
                status_mode=status_mode,  # type: ignore[arg-type]
                custom_deferment_months=custom_defer,
                current_daily_interest=current_daily,
                disbursement_date=disbursement_date,
                auto_accrued_to_today=auto_accrued,
            )
        )

    if not loans:
        raise ValueError("No valid loan entries found in TXT file.")

    config = PlanConfig.model_validate(cfg_dict)
    return LoanProfile(config=config, loans=loans, payment_records=payment_records)


def export_repayment_report_txt(result: SimulationResult) -> str:
    """Export a comprehensive, human-readable Debt Avalanche repayment report (.txt)."""
    k = result.kpis
    cfg = result.config
    lines: list[str] = [
        "=" * 84,
        "STUDENT LOAN DEBT AVALANCHE REPAYMENT REPORT",
        "=" * 84,
        f"Start Month:            {cfg.start_month}",
        f"Graduation Month:       {cfg.graduation_month or 'Already Graduated / N/A'}",
        f"Grace Period:           {cfg.grace_period_months} months",
        f"Post-Grace Deferment:   {cfg.post_grace_deferment_months} months",
        f"Monthly Budget:         ${cfg.monthly_budget:,.2f}",
        f"Capitalize After Grace: {'Yes' if cfg.capitalize_at_repayment else 'No'}",
        f"Interest Accrual Mode:  {cfg.interest_accrual_mode.title()}",
        f"Auto-Debit (Autopay):   {'Enabled (1.00% off Jul 2026-Jun 2028, 0.25% after)' if cfg.autopay_enabled else 'Disabled'}",
        f"Current Daily Interest: ${k.current_total_daily_interest:,.2f}/day (Year 1 End: ${k.year1_ending_daily_interest:,.2f}/day)",
        "",
        "--- KEY PERFORMANCE INDICATORS ---",
        f"Total Initial Debt:           ${k.total_initial_debt:,.2f} (Principal ${k.total_initial_principal:,.2f} + Accrued ${k.total_initial_accrued_interest:,.2f})",
        f"Weighted Average APR:         {k.weighted_average_apr:.3f}%",
        f"Avalanche Payoff Date:        {k.avalanche_payoff_month or 'Not paid off within horizon'} ({k.avalanche_months_to_payoff or '-'} months)",
        f"Minimum-Only Payoff Date:     {k.baseline_payoff_month or 'Not paid off within horizon'} ({k.baseline_months_to_payoff or '-'} months)",
        f"Total Interest (Avalanche):   ${k.avalanche_total_interest_paid:,.2f}",
        f"Total Interest (Min-Only):    ${k.baseline_total_interest_paid:,.2f}",
        f"Interest Saved vs Min-Only:   ${k.interest_saved:,.2f}",
        f"Months Saved vs Min-Only:     {k.months_saved} months",
        f"Subsidized Interest Covered:  ${k.subsidized_interest_covered:,.2f}",
        f"Peak Required Minimum Due:    ${k.peak_minimum_due:,.2f} (in {k.peak_minimum_month or 'N/A'})",
    ]

    if result.warnings:
        lines.append("")
        lines.append("--- WARNINGS ---")
        for w in result.warnings:
            lines.append(f"! {w}")

    lines.append("")
    lines.append("--- LOAN PAYOFF SUMMARY ---")
    lines.append(
        f"{'Loan Name':<24} {'Type':<13} {'APR':>7} {'Initial':>11} {'1st Pmt':>10} {'Payoff':>10} {'Int Paid':>11}"
    )
    lines.append("-" * 92)
    for ls in result.loan_summaries:
        lines.append(
            f"{ls.loan_name[:23]:<24} {ls.loan_type:<13} {ls.stated_apr:>6.2f}% "
            f"${ls.initial_total_balance:>9,.2f} ${ls.first_month_payment:>8,.2f} "
            f"{(ls.payoff_month or 'N/A'):>10} ${ls.total_interest_paid:>9,.2f}"
        )

    lines.append("")
    lines.append("--- ANNUAL REPAYMENT OVERVIEW ---")
    for yp in result.yearly_plans:
        paid_off_str = ", ".join(yp.loans_paid_off_in_year) if yp.loans_paid_off_in_year else "None"
        span = (
            f" ({yp.start_month})"
            if yp.start_month == yp.end_month
            else f" ({yp.start_month} to {yp.end_month})"
        ) if yp.start_month else ""
        lines.append(
            f"Year {yp.year}{span}: Paid ${yp.total_paid:,.2f} "
            f"(Principal ${yp.total_paid_to_principal:,.2f} | Interest ${yp.total_paid_to_interest:,.2f}) | "
            f"End Balance: ${yp.ending_balance:,.2f} | Paid Off: {paid_off_str}"
        )

    lines.append("")
    lines.append("--- MONTH-BY-MONTH PAYMENT ALLOCATION ---")
    for snap in result.avalanche_schedule:
        target_info = f"Target: {snap.active_target_loan_name}" if snap.active_target_loan_name else "Minimums/Final"
        paid_tag = ""
        if snap.payment_status == "paid_suggested":
            paid_tag = " [PAID AS SUGGESTED]"
        elif snap.payment_status == "paid_custom":
            paid_tag = " [PAID CUSTOM]"
        lines.append(
            f"\n[{snap.month}]{paid_tag} Total Payment: ${snap.total_payment:,.2f} | "
            f"Interest: ${snap.total_interest_accrued:,.2f} | "
            f"End Balance: ${snap.total_ending_balance:,.2f} | {target_info}"
        )
        for ld in snap.loans:
            if ld.recommended_payment > 0 or ld.ending_total_balance > 0 or ld.paid_off_this_month:
                tag = " *TARGET*" if ld.is_avalanche_target else ""
                done = " [PAID OFF]" if ld.paid_off_this_month else ""
                lines.append(
                    f"   - {ld.loan_name:<22} ({ld.status:<9}, eff {ld.effective_apr:.2f}%): "
                    f"Pay ${ld.recommended_payment:>8,.2f} (Min ${ld.minimum_due:>7,.2f}, Extra ${ld.extra_avalanche_payment:>7,.2f}) "
                    f"-> End ${ld.ending_total_balance:>9,.2f}{tag}{done}"
                )

    return "\n".join(lines) + "\n"
