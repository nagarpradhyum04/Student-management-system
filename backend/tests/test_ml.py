"""AI/ML integration tests using real face photos and the real models."""
import pytest
from conftest import HAVE_FACES, img_b64

faces = pytest.mark.skipif(not HAVE_FACES, reason="face fixture images could not be downloaded")


def enroll(client, student, *names):
    return client.post("/api/face/enroll", json={"images_base64": [img_b64(n) for n in names], "consent": True},
                       headers=student["h"])


def test_ml_status(client, admin_h):
    st = client.get("/api/ml/status", headers=admin_h).json()
    assert st["face"]["available"] is True
    assert st["risk"]["available"] is True and "synthetic" in st["risk"]["training_data"]


@faces
def test_face_enrollment_validation(world, client):
    s0, s1 = world["students"][0], world["students"][1]
    r = client.post("/api/face/enroll", json={"images_base64": [img_b64("obama.jpg")], "consent": False},
                    headers=s0["h"])
    assert r.status_code == 422  # consent required
    r = enroll(client, s0, "people.jpg")
    assert r.status_code == 422 and "More than one face" in r.json()["detail"]
    r = enroll(client, s0, "obama.jpg", "biden2.jpg")
    assert r.status_code == 422 and "same person" in r.json()["detail"]
    r = client.post("/api/face/enroll", json={"images_base64": ["bm90IGFuIGltYWdl" * 20], "consent": True},
                    headers=s0["h"])
    assert r.status_code == 422
    r = enroll(client, s0, "obama.jpg", "obama2.jpg")
    assert r.status_code == 200 and r.json()["samples"] == 2
    # same face cannot be enrolled for a different student (anti-impersonation)
    assert enroll(client, s1, "obama3.jpg").status_code == 409
    st = client.get("/api/face/status", headers=s0["h"]).json()
    assert st["enrolled"] and st["consent"]
    # teachers cannot enrol faces
    assert client.post("/api/face/enroll", json={"images_base64": [img_b64("obama.jpg")], "consent": True},
                       headers=world["teacher"]["h"]).status_code == 403


@faces
def test_group_recognition_and_confirm(world, client):
    s0, s1, s2 = world["students"]
    th = world["teacher"]["h"]
    assert enroll(client, s0, "obama.jpg").status_code == 200
    assert enroll(client, s1, "biden2.jpg").status_code == 200
    sess = client.post("/api/sessions/start", json={"course_id": world["course"]["id"]}, headers=th).json()
    r = client.post(f"/api/sessions/{sess['id']}/recognize", json={"image_base64": img_b64("people.jpg")}, headers=th)
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["faces_detected"] == 2 and res["is_mock"] is False
    got = {m["student_id"] for m in res["matches"]}
    assert got == {s0["id"], s1["id"]}
    assert all(m["confidence"] >= res["threshold"] for m in res["matches"])
    # recognition alone does not mark attendance
    assert client.get(f"/api/sessions/{sess['id']}", headers=th).json()["present"] == 0
    det = client.post(f"/api/sessions/{sess['id']}/confirm-recognition",
                      json={"matches": [{"student_id": m["student_id"], "confidence": m["confidence"]}
                                        for m in res["matches"]]}, headers=th).json()
    assert det["present"] == 2
    rec = {x["student_id"]: x for x in det["records"]}
    assert rec[s0["id"]]["method"] == "face_group" and rec[s2["id"]]["status"] is None
    # photo with no enrolled person in it → no matches
    r = client.post(f"/api/sessions/{sess['id']}/recognize", json={"image_base64": img_b64("people.jpg")},
                    headers=world["teacher2"]["h"])
    assert r.status_code == 403


@faces
def test_self_checkin_face_verification(world, client):
    s0, s1 = world["students"][0], world["students"][1]
    th = world["teacher"]["h"]
    enroll(client, s0, "obama.jpg")
    enroll(client, s1, "biden2.jpg")
    sess = client.post("/api/sessions/start", json={"course_id": world["course"]["id"]}, headers=th).json()
    code = sess["checkin_code"]
    # s1 tries to check in using s0's face (proxy attempt) → rejected
    r = client.post("/api/attendance/check-in", json={"code": code, "image_base64": img_b64("obama2.jpg")},
                    headers=s1["h"])
    assert r.status_code == 403 and "verification failed" in r.json()["detail"]
    r = client.post("/api/attendance/check-in", json={"code": code, "image_base64": img_b64("obama2.jpg")},
                    headers=s0["h"])
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "present" and r.json()["similarity"] > 0.4
    assert client.post("/api/attendance/check-in", json={"code": code, "image_base64": img_b64("obama2.jpg")},
                       headers=s0["h"]).status_code == 409
    logs = client.get("/api/admin/audit-logs?action=checkin", headers=world["admin"]).json()
    assert {l["action"] for l in logs} == {"attendance.checkin", "attendance.checkin_face_fail"}


@faces
def test_geofenced_checkin(world, client):
    s0 = world["students"][0]
    th = world["teacher"]["h"]
    enroll(client, s0, "obama.jpg")
    sess = client.post("/api/sessions/start", json={"course_id": world["course"]["id"], "latitude": 23.2599,
                                                    "longitude": 77.4126, "radius_m": 100}, headers=th).json()
    body = {"code": sess["checkin_code"], "image_base64": img_b64("obama2.jpg")}
    assert client.post("/api/attendance/check-in", json=body, headers=s0["h"]).status_code == 422
    far = client.post("/api/attendance/check-in", json={**body, "latitude": 23.30, "longitude": 77.41}, headers=s0["h"])
    assert far.status_code == 403 and "away" in far.json()["detail"]
    ok = client.post("/api/attendance/check-in", json={**body, "latitude": 23.2601, "longitude": 77.4127},
                     headers=s0["h"])
    assert ok.status_code == 200


@faces
def test_face_delete(world, client):
    s0 = world["students"][0]
    enroll(client, s0, "obama.jpg")
    assert client.delete("/api/face", headers=s0["h"]).json()["deleted"] == 1
    assert client.get("/api/face/status", headers=s0["h"]).json()["enrolled"] is False


def test_risk_prediction(world, client):
    th = world["teacher"]["h"]
    s0, s1 = world["students"][0], world["students"][1]
    r = client.get("/api/me/risk", headers=s0["h"]).json()
    assert r["risk_level"] == "insufficient_data" and r["risk_score"] is None
    for _ in range(6):
        sess = client.post("/api/sessions/start", json={"course_id": world["course"]["id"]}, headers=th).json()
        client.post(f"/api/sessions/{sess['id']}/mark", json={"marks": [{"student_id": s1["id"], "status": "present"}]},
                    headers=th)
        client.post(f"/api/sessions/{sess['id']}/close", headers=th)
    bad = client.get("/api/me/risk", headers=s0["h"]).json()
    good = client.get("/api/me/risk", headers=s1["h"]).json()
    assert bad["risk_level"] == "high" and good["risk_level"] == "low"
    assert bad["factors"] and bad["features"]["current_absence_streak"] == 6
    assert "synthetic" in bad["training_data"] and bad["is_mock"] is False
    ranked = client.get("/api/teacher/at-risk", headers=th).json()
    assert ranked[0]["risk_level"] == "high"
    assert client.get(f"/api/students/{s0['id']}/risk", headers=world["parent"]["h"]).status_code == 200
    kids = client.get("/api/parent/children", headers=world["parent"]["h"]).json()
    assert kids[0]["risk_level"] == "high" and kids[0]["overall_pct"] == 0.0


def test_retrain(client, admin_h):
    r = client.post("/api/ml/risk/retrain", json={"n_samples": 1000, "seed": 7}, headers=admin_h)
    assert r.status_code == 200 and r.json()["metrics"]["roc_auc"] > 0.8
    assert client.post("/api/ml/risk/retrain", json={"n_samples": 10}, headers=admin_h).status_code == 422
    assert client.post("/api/ml/risk/retrain", json={"rows": [{"overall_pct": 1}]}, headers=admin_h).status_code == 422
    rows = [{"overall_pct": p, "recent_pct": p, "trend": 0, "current_absence_streak": 0, "late_ratio": 0,
             "courses_below_threshold": int(p < 75), "min_course_pct": p, "sessions_so_far": 20,
             "label": int(p < 75)} for p in range(40, 100)]
    r = client.post("/api/ml/risk/retrain", json={"rows": rows}, headers=admin_h)
    assert r.status_code == 200 and "institution-provided" in r.json()["training_data"]
    client.post("/api/ml/risk/retrain", json={}, headers=admin_h)  # restore default synthetic model


def test_risk_history_is_deduplicated(world, client):
    from app.database import SessionLocal
    from app.models import RiskPrediction
    th = world["teacher"]["h"]
    for _ in range(3):
        sess = client.post("/api/sessions/start", json={"course_id": world["course"]["id"]}, headers=th).json()
        client.post(f"/api/sessions/{sess['id']}/close", headers=th)
    for _ in range(5):
        client.get("/api/teacher/at-risk", headers=th)
    db = SessionLocal()
    try:
        assert db.query(RiskPrediction).count() == 3  # one row per student, not one per request
    finally:
        db.close()
