from datetime import date

from app.database import SessionLocal
from app.models import ClassSession


def start(client, world, **kw):
    r = client.post("/api/sessions/start", json={"course_id": world["course"]["id"], "topic": "Intro", **kw},
                    headers=world["teacher"]["h"])
    assert r.status_code == 201, r.text
    return r.json()


def test_session_lifecycle_manual_and_close(world, client):
    th = world["teacher"]["h"]
    s0, s1, s2 = world["students"]
    sess = start(client, world)
    assert len(sess["checkin_code"]) == 6 and sess["total"] == 3 and len(sess["records"]) == 3
    assert client.post("/api/sessions/start", json={"course_id": world["course"]["id"]}, headers=th).status_code == 409
    r = client.post(f"/api/sessions/{sess['id']}/mark", json={"marks": [
        {"student_id": s0["id"], "status": "present"}, {"student_id": s1["id"], "status": "late"}]}, headers=th)
    assert r.status_code == 200 and r.json()["present"] == 1 and r.json()["late"] == 1
    # cannot mark a student who isn't enrolled
    r = client.post(f"/api/sessions/{sess['id']}/mark", json={"marks": [
        {"student_id": world["parent"]["id"], "status": "present"}]}, headers=th)
    assert r.status_code == 422
    closed = client.post(f"/api/sessions/{sess['id']}/close", headers=th).json()
    assert closed["status"] == "closed" and closed["absent"] == 1 and closed["checkin_code"] is None
    assert client.post(f"/api/sessions/{sess['id']}/close", headers=th).status_code == 409
    # absentee + parent of s0? (s0 was present → parent gets nothing; s2 absent)
    n2 = client.get("/api/notifications", headers=s2["h"]).json()
    assert any(x["type"] == "absence" for x in n2)
    assert not any(x["type"] == "absence" for x in client.get("/api/notifications", headers=world["parent"]["h"]).json())
    summ = client.get("/api/me/attendance/summary", headers=s1["h"]).json()
    assert summ["overall_pct"] == 100.0 and summ["courses"][0]["late"] == 1
    hist = client.get("/api/me/attendance/history", headers=s2["h"]).json()
    assert hist[0]["status"] == "absent" and hist[0]["method"] == "auto_absent"


def test_parent_notified_on_child_absence_and_low_attendance(world, client):
    th = world["teacher"]["h"]
    for _ in range(3):
        s = start(client, world)
        client.post(f"/api/sessions/{s['id']}/close", headers=th)
    n = client.get("/api/notifications", headers=world["parent"]["h"]).json()
    types = {x["type"] for x in n}
    assert "absence" in types and "low_attendance" in types
    assert client.get("/api/notifications/unread-count", headers=world["parent"]["h"]).json()["count"] == len(n)
    client.post("/api/notifications/read-all", headers=world["parent"]["h"])
    assert client.get("/api/notifications/unread-count", headers=world["parent"]["h"]).json()["count"] == 0


def test_leave_flow_excuses_absence(world, client):
    th = world["teacher"]["h"]
    s0 = world["students"][0]
    sess = start(client, world)
    client.post(f"/api/sessions/{sess['id']}/close", headers=th)
    today = date.today().isoformat()
    bad = client.post("/api/leave", json={"from_date": today, "to_date": "2000-01-01", "reason": "Fever and cold"},
                      headers=s0["h"])
    assert bad.status_code == 422
    lr = client.post("/api/leave", json={"course_id": world["course"]["id"], "from_date": today, "to_date": today,
                                         "reason": "Medical appointment"}, headers=s0["h"])
    assert lr.status_code == 201
    lid = lr.json()["id"]
    assert client.get("/api/leave?status=pending", headers=th).json()[0]["id"] == lid
    # other teacher can't review; student can't review
    assert client.post(f"/api/leave/{lid}/review", json={"status": "approved"},
                       headers=world["teacher2"]["h"]).status_code == 403
    assert client.post(f"/api/leave/{lid}/review", json={"status": "approved"}, headers=s0["h"]).status_code == 403
    r = client.post(f"/api/leave/{lid}/review", json={"status": "approved", "note": "Get well"}, headers=th)
    assert r.status_code == 200 and r.json()["status"] == "approved"
    assert client.post(f"/api/leave/{lid}/review", json={"status": "rejected"}, headers=th).status_code == 409
    hist = client.get("/api/me/attendance/history", headers=s0["h"]).json()
    assert hist[0]["status"] == "excused"
    # future sessions within leave window are auto-excused on close
    sess2 = start(client, world)
    closed = client.post(f"/api/sessions/{sess2['id']}/close", headers=th).json()
    assert closed["excused"] == 1


def test_course_crud_and_analytics(world, client):
    ah = world["admin"]
    r = client.post("/api/courses", json={"code": "cs301", "name": "Dup", "department": "CSE"}, headers=ah)
    assert r.status_code == 409
    r = client.post("/api/courses", json={"code": "MA101", "name": "Maths", "department": "SCI",
                                          "teacher_id": world["students"][0]["id"]}, headers=ah)
    assert r.status_code == 422  # teacher_id must be a teacher
    c = client.post("/api/courses", json={"code": "MA101", "name": "Maths", "department": "SCI"}, headers=ah).json()
    r = client.patch(f"/api/courses/{c['id']}", json={"teacher_id": world["teacher2"]["id"], "room": "B-12"}, headers=ah)
    assert r.json()["teacher_name"] == world["teacher2"]["full_name"] and r.json()["room"] == "B-12"
    r = client.post(f"/api/courses/{c['id']}/enroll", json={"roll_nos": [world["students"][0]["student_profile"]["roll_no"], "ZZZ"]},
                    headers=ah)
    assert r.json() == {"added": 1, "not_found": ["ZZZ"]}
    assert client.delete(f"/api/courses/{c['id']}/students/{world['students'][0]['id']}", headers=ah).status_code == 204
    assert client.delete(f"/api/courses/{c['id']}", headers=ah).status_code == 204
    th = world["teacher"]["h"]
    sess = start(client, world)
    client.post(f"/api/sessions/{sess['id']}/close", headers=th)
    a = client.get(f"/api/courses/{world['course']['id']}/analytics", headers=th).json()
    assert a["course"]["sessions_held"] == 1 and len(a["defaulters"]) == 3
    ov = client.get("/api/admin/overview", headers=ah).json()
    assert ov["sessions_total"] == 1 and ov["users"]["student"] == 3
    logs = client.get("/api/admin/audit-logs?action=session", headers=ah).json()
    assert {l["action"] for l in logs} >= {"session.start", "session.close"}


def test_expired_code_rejected(world, client):
    sess = start(client, world)
    db = SessionLocal()
    s = db.get(ClassSession, sess["id"])
    from datetime import datetime
    s.code_expires_at = datetime(2000, 1, 1)
    db.commit()
    db.close()
    r = client.post("/api/attendance/check-in", json={"code": sess["checkin_code"], "image_base64": "A" * 200},
                    headers=world["students"][0]["h"])
    assert r.status_code == 410
    r = client.post(f"/api/sessions/{sess['id']}/regenerate-code", headers=world["teacher"]["h"])
    assert r.status_code == 200 and r.json()["checkin_code"] != sess["checkin_code"]


def test_checkin_wrong_code_and_not_enrolled(world, client, admin_h):
    from conftest import create_user
    sess = start(client, world)
    outsider = create_user(client, admin_h, "student")
    wrong = "000000" if sess["checkin_code"] != "000000" else "111111"
    r = client.post("/api/attendance/check-in", json={"code": wrong, "image_base64": "A" * 200},
                    headers=world["students"][0]["h"])
    assert r.status_code == 404
    r = client.post("/api/attendance/check-in", json={"code": sess["checkin_code"], "image_base64": "A" * 200},
                    headers=outsider["h"])
    assert r.status_code == 403
    # enrolled but no face enrolled yet → 412
    r = client.post("/api/attendance/check-in", json={"code": sess["checkin_code"], "image_base64": "A" * 200},
                    headers=world["students"][0]["h"])
    assert r.status_code == 412
