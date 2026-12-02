"""Role-based authorization: every role is denied what it must not access."""
import pytest


def test_unauthenticated_denied(client):
    for path in ["/api/courses", "/api/admin/users", "/api/notifications", "/api/me/attendance/summary"]:
        assert client.get(path).status_code == 401


@pytest.mark.parametrize("role", ["teacher", "student", "parent"])
def test_non_admin_cannot_use_admin_api(world, client, role):
    h = {"teacher": world["teacher"], "student": world["students"][0], "parent": world["parent"]}[role]["h"]
    assert client.get("/api/admin/users", headers=h).status_code == 403
    assert client.get("/api/admin/audit-logs", headers=h).status_code == 403
    assert client.get("/api/admin/overview", headers=h).status_code == 403
    assert client.post("/api/courses", json={"code": "X1", "name": "Xx", "department": "CSE"}, headers=h).status_code == 403
    assert client.post("/api/ml/risk/retrain", json={}, headers=h).status_code == 403
    assert client.post(f"/api/courses/{world['course']['id']}/enroll", json={"student_ids": []},
                       headers=h).status_code == 403


def test_teacher_isolation(world, client):
    cid = world["course"]["id"]
    other = world["teacher2"]["h"]
    assert client.get("/api/courses", headers=other).json() == []
    assert client.get(f"/api/courses/{cid}", headers=other).status_code == 403
    assert client.get(f"/api/courses/{cid}/students", headers=other).status_code == 403
    assert client.post("/api/sessions/start", json={"course_id": cid}, headers=other).status_code == 403
    sid = client.post("/api/sessions/start", json={"course_id": cid}, headers=world["teacher"]["h"]).json()["id"]
    assert client.get(f"/api/sessions/{sid}", headers=other).status_code == 403
    assert client.post(f"/api/sessions/{sid}/close", headers=other).status_code == 403


def test_student_restrictions(world, client):
    s0, s1 = world["students"][0], world["students"][1]
    cid = world["course"]["id"]
    assert client.post("/api/sessions/start", json={"course_id": cid}, headers=s0["h"]).status_code == 403
    assert client.get(f"/api/courses/{cid}/students", headers=s0["h"]).status_code == 403
    assert client.get(f"/api/students/{s1['id']}/summary", headers=s0["h"]).status_code == 403
    assert client.get(f"/api/students/{s0['id']}/summary", headers=s0["h"]).status_code == 200
    assert client.get("/api/teacher/at-risk", headers=s0["h"]).status_code == 403
    # student sees only their courses
    assert [c["code"] for c in client.get("/api/courses", headers=s0["h"]).json()] == ["CS301"]


def test_parent_sees_only_linked_child(world, client):
    p = world["parent"]["h"]
    s0, s1 = world["students"][0], world["students"][1]
    kids = client.get("/api/parent/children", headers=p).json()
    assert [k["student_id"] for k in kids] == [s0["id"]]
    assert client.get(f"/api/students/{s0['id']}/summary", headers=p).status_code == 200
    assert client.get(f"/api/students/{s1['id']}/summary", headers=p).status_code == 403
    assert client.get("/api/courses", headers=p).status_code == 403


def test_teacher_sees_only_own_students(world, client):
    s0 = world["students"][0]
    assert client.get(f"/api/students/{s0['id']}/summary", headers=world["teacher"]["h"]).status_code == 200
    assert client.get(f"/api/students/{s0['id']}/summary", headers=world["teacher2"]["h"]).status_code == 403


def test_notifications_are_private(world, client):
    client.post("/api/notices", json={"course_id": world["course"]["id"], "title": "Quiz", "body": "Quiz on Friday"},
                headers=world["teacher"]["h"])
    n = client.get("/api/notifications", headers=world["students"][0]["h"]).json()[0]
    assert client.post(f"/api/notifications/{n['id']}/read", headers=world["students"][1]["h"]).status_code == 404
