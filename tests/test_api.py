"""FastAPI endpoint tests."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.api import create_app


def test_sample_simulate_and_export_endpoints() -> None:
    dist_path = Path(__file__).resolve().parent.parent / "frontend" / "dist"
    app = create_app(frontend_dist=dist_path)
    client = TestClient(app)

    index_resp = client.get("/")
    assert index_resp.status_code == 200
    assert "Student Loan Debt Avalanche Optimizer" in index_resp.text

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}

    sample_resp = client.get("/api/sample-profile")
    assert sample_resp.status_code == 200
    profile = sample_resp.json()
    assert len(profile["loans"]) == 5

    sim_resp = client.post("/api/simulate", json=profile)
    assert sim_resp.status_code == 200
    sim = sim_resp.json()
    assert sim["kpis"]["avalanche_paid_off"] is True
    assert len(sim["yearly_plans"]) >= 1

    # Simulate with a custom payment record via API
    profile_with_payment = {
        **profile,
        "payment_records": {
            sim["avalanche_schedule"][0]["month"]: {
                "mode": "custom_total",
                "total_paid": 2000.0,
                "loan_payments": {},
            }
        },
    }
    sim_custom = client.post("/api/simulate", json=profile_with_payment)
    assert sim_custom.status_code == 200
    sim_c = sim_custom.json()
    assert sim_c["kpis"]["confirmed_months_count"] == 1
    assert sim_c["avalanche_schedule"][0]["payment_status"] == "paid_custom"
    assert sim_c["avalanche_schedule"][0]["total_payment"] == 2000.0

    txt_export = client.post("/api/export/profile-txt", json=profile)
    assert txt_export.status_code == 200
    txt_content = txt_export.json()["content"]

    txt_import = client.post(
        "/api/import",
        json={"content": txt_content, "filename": "profile.txt", "format_hint": "auto"},
    )
    assert txt_import.status_code == 200
    assert len(txt_import.json()["loans"]) == 5

    report_resp = client.post("/api/export/report-txt", json=profile)
    assert report_resp.status_code == 200
    assert "KEY PERFORMANCE INDICATORS" in report_resp.json()["content"]

    accrued_resp = client.post(
        "/api/calculate-accrued-interest",
        json={
            "config": profile["config"],
            "loan": {
                **profile["loans"][1],
                "disbursement_date": "2026-01-01",
                "current_daily_interest": 1.25,
            },
        },
    )
    assert accrued_resp.status_code == 200
    acc_data = accrued_resp.json()
    assert acc_data["days_accruing"] > 0
    assert acc_data["accrued_interest"] > 0
    assert acc_data["daily_interest_dollars"] == 1.25


def test_session_cache_and_direct_save(tmp_path: Path, monkeypatch) -> None:
    session_file = tmp_path / "session.json"
    monkeypatch.setenv("STUDENT_LOAN_SESSION_PATH", str(session_file))

    app = create_app()
    client = TestClient(app)

    initial = client.get("/api/session")
    assert initial.status_code == 200
    assert initial.json()["profile"] is None
    assert initial.json()["theme"] == "light"

    sample = client.get("/api/sample-profile").json()
    target_file = tmp_path / "my_loans.json"
    payload = {
        "profile": sample,
        "active_file_path": str(target_file),
        "active_file_name": "my_loans.json",
        "active_file_format": "json",
        "theme": "dark",
    }
    saved_resp = client.post("/api/session", json=payload)
    assert saved_resp.status_code == 200

    reloaded = client.get("/api/session")
    assert reloaded.status_code == 200
    data = reloaded.json()
    assert data["theme"] == "dark"
    assert data["active_file_path"] == str(target_file)
    assert len(data["profile"]["loans"]) == 5

    from main import DesktopBridge

    bridge = DesktopBridge()
    write_res = bridge.save_to_path(str(target_file), '{"ok": true}')
    assert write_res["saved"] is True
    assert target_file.read_text(encoding="utf-8") == '{"ok": true}'
