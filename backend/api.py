"""FastAPI backend API for student loan simulation and JSON/TXT import-export."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.io_handlers import (
    export_profile_json,
    export_profile_txt,
    export_repayment_report_txt,
    import_profile_json,
    import_profile_txt,
)
from backend.loan_engine import compute_accrued_interest_to_today, simulate_repayment
from backend.models import LoanInput, LoanProfile, PlanConfig, SimulationResult
from backend.session_store import CachedSession, load_session, save_session


class AccruedPreviewRequest(BaseModel):
    """Payload to compute unpaid accrued interest up to today for a single loan."""

    loan: LoanInput
    config: PlanConfig


class AccruedPreviewResponse(BaseModel):
    """Computed unpaid accrued interest and active daily interest rate."""

    accrued_interest: float
    days_accruing: int
    daily_interest_dollars: float


class ImportTextRequest(BaseModel):
    """Payload for importing a JSON or TXT profile string."""

    content: str = Field(..., min_length=1)
    filename: str | None = None
    format_hint: Literal["auto", "json", "txt"] = "auto"


class ExportResponse(BaseModel):
    """Serialized file text ready to save or download."""

    filename: str
    content: str


def create_app(frontend_dist: Path | None = None) -> FastAPI:
    """Create and configure the FastAPI application."""
    app = FastAPI(title="Student Loan Debt Avalanche Optimizer", version="1.0.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/api/session", response_model=CachedSession)
    def get_session() -> CachedSession:
        """Return the last cached session (profile, linked file path, and theme)."""
        return load_session()

    @app.post("/api/session", response_model=CachedSession)
    def update_session(session: CachedSession) -> CachedSession:
        """Persist the active session to disk."""
        return save_session(session)

    @app.get("/api/sample-profile", response_model=LoanProfile)
    def sample_profile() -> LoanProfile:
        """Return a realistic sample portfolio demonstrating subsidized & unsubsidized loans."""
        return LoanProfile(
            config=PlanConfig(
                monthly_budget=850.0,
                start_month="2026-12",
                graduation_month="2027-05",
                grace_period_months=6,
                post_grace_deferment_months=0,
                capitalize_at_repayment=False,
                interest_accrual_mode="daily",
                autopay_enabled=False,
            ),
            loans=[
                LoanInput(
                    id="loan-sub-y1",
                    name="Direct Subsidized (Year 1)",
                    loan_type="subsidized",
                    principal=3500.0,
                    accrued_interest=0.0,
                    apr=4.99,
                    minimum_payment=38.0,
                    status_mode="auto",
                ),
                LoanInput(
                    id="loan-unsub-y1",
                    name="Direct Unsubsidized (Year 1)",
                    loan_type="unsubsidized",
                    principal=2000.0,
                    accrued_interest=240.0,
                    apr=6.53,
                    minimum_payment=25.0,
                    status_mode="auto",
                ),
                LoanInput(
                    id="loan-sub-y2",
                    name="Direct Subsidized (Year 2)",
                    loan_type="subsidized",
                    principal=4500.0,
                    accrued_interest=0.0,
                    apr=5.50,
                    minimum_payment=49.0,
                    status_mode="auto",
                ),
                LoanInput(
                    id="loan-unsub-y2",
                    name="Direct Unsubsidized (Year 2)",
                    loan_type="unsubsidized",
                    principal=6500.0,
                    accrued_interest=510.0,
                    apr=7.05,
                    minimum_payment=76.0,
                    status_mode="auto",
                ),
                LoanInput(
                    id="loan-grad-plus",
                    name="Private / PLUS Loan",
                    loan_type="unsubsidized",
                    principal=8200.0,
                    accrued_interest=320.0,
                    apr=8.25,
                    minimum_payment=105.0,
                    status_mode="repayment",
                ),
            ],
        )

    @app.post("/api/simulate", response_model=SimulationResult)
    def simulate(profile: LoanProfile) -> SimulationResult:
        """Run Debt Avalanche simulation and return KPIs, yearly plans, and schedules."""
        return simulate_repayment(profile.loans, profile.config, profile.payment_records)

    @app.post("/api/calculate-accrued-interest", response_model=AccruedPreviewResponse)
    def calculate_accrued_interest(req: AccruedPreviewRequest) -> AccruedPreviewResponse:
        """Compute unpaid accrued interest from disbursement date to today."""
        accrued, days_accruing, daily_dollars = compute_accrued_interest_to_today(
            req.loan, req.config
        )
        return AccruedPreviewResponse(
            accrued_interest=accrued,
            days_accruing=days_accruing,
            daily_interest_dollars=daily_dollars,
        )

    @app.post("/api/import", response_model=LoanProfile)
    def import_profile(req: ImportTextRequest) -> LoanProfile:
        """Import a LoanProfile from JSON or TXT text."""
        fmt = req.format_hint
        if fmt == "auto":
            stripped = req.content.lstrip()
            if req.filename and req.filename.lower().endswith(".json"):
                fmt = "json"
            elif req.filename and req.filename.lower().endswith(".txt"):
                fmt = "txt"
            elif stripped.startswith("{") or stripped.startswith("["):
                fmt = "json"
            else:
                fmt = "txt"

        try:
            if fmt == "json":
                return import_profile_json(req.content)
            return import_profile_txt(req.content)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Failed to parse {fmt.upper()} file: {exc}") from exc

    @app.post("/api/export/profile-json", response_model=ExportResponse)
    def export_json(profile: LoanProfile) -> ExportResponse:
        return ExportResponse(
            filename="student_loans_profile.json",
            content=export_profile_json(profile),
        )

    @app.post("/api/export/profile-txt", response_model=ExportResponse)
    def export_txt(profile: LoanProfile) -> ExportResponse:
        return ExportResponse(
            filename="student_loans_profile.txt",
            content=export_profile_txt(profile),
        )

    @app.post("/api/export/report-txt", response_model=ExportResponse)
    def export_report(profile: LoanProfile) -> ExportResponse:
        result = simulate_repayment(profile.loans, profile.config, profile.payment_records)
        return ExportResponse(
            filename="debt_avalanche_repayment_plan.txt",
            content=export_repayment_report_txt(result),
        )

    @app.post("/api/export/report-txt/raw", response_class=PlainTextResponse)
    def export_report_raw(profile: LoanProfile) -> str:
        result = simulate_repayment(profile.loans, profile.config, profile.payment_records)
        return export_repayment_report_txt(result)

    if frontend_dist and frontend_dist.exists():
        app.mount("/", StaticFiles(directory=str(frontend_dist), html=True), name="frontend")

    return app
