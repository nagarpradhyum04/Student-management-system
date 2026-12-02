from conftest import ADMIN, auth, login


def reg(client, **kw):
    body = {"role": "student", "full_name": "Asha Verma", "email": "asha@test.edu", "password": "Secret123",
            "roll_no": "cs21001", "department": "CSE", "year": 3}
    body.update(kw)
    return client.post("/api/auth/register", json=body)


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_student_registration_and_login(client):
    r = reg(client)
    assert r.status_code == 201, r.text
    u = r.json()
    assert u["status"] == "active" and u["student_profile"]["roll_no"] == "CS21001"
    assert "password" not in str(u) and "hash" not in str(u)
    tok = login(client, "ASHA@test.edu", "Secret123", role="student")
    me = client.get("/api/auth/me", headers=auth(tok["access_token"]))
    assert me.json()["email"] == "asha@test.edu"


def test_registration_validation(client):
    assert reg(client, password="short").status_code == 422
    assert reg(client, password="allletters").status_code == 422
    assert reg(client, email="not-an-email").status_code == 422
    assert reg(client, roll_no=None).status_code == 422
    r = reg(client, phone="12ab")
    assert r.status_code == 422 and "phone" in r.json()["detail"].lower()
    assert reg(client, role="admin").status_code == 422  # cannot self-register as admin
    assert reg(client).status_code == 201
    assert reg(client).status_code == 409  # duplicate email
    assert reg(client, email="x@test.edu").status_code == 409  # duplicate roll no


def test_teacher_requires_approval(client, admin_h):
    r = reg(client, role="teacher", email="t@test.edu", employee_id="E9", roll_no=None)
    assert r.status_code == 201 and r.json()["status"] == "pending"
    r = client.post("/api/auth/login", json={"email": "t@test.edu", "password": "Secret123"})
    assert r.status_code == 403 and "approval" in r.json()["detail"]
    # admin got notified
    n = client.get("/api/notifications", headers=admin_h).json()
    assert any("awaiting approval" in x["title"] for x in n)
    uid = r_id = client.get("/api/admin/users?status=pending", headers=admin_h).json()[0]["id"]
    assert client.patch(f"/api/admin/users/{uid}", json={"status": "active"}, headers=admin_h).status_code == 200
    login(client, "t@test.edu", "Secret123", role="teacher")
    assert r_id


def test_parent_registration_requires_valid_child(client, admin_h):
    r = reg(client, role="parent", email="p@test.edu", child_roll_no="NOPE")
    assert r.status_code == 404
    reg(client)
    r = reg(client, role="parent", email="p@test.edu", child_roll_no="cs21001", roll_no=None)
    assert r.status_code == 201 and r.json()["status"] == "pending"
    links = client.get("/api/admin/parent-links", headers=admin_h).json()
    assert links[0]["approved"] is False and links[0]["student_roll_no"] == "CS21001"


def test_role_mismatch_and_bad_password(client):
    reg(client)
    r = client.post("/api/auth/login", json={"email": "asha@test.edu", "password": "Secret123", "role": "teacher"})
    assert r.status_code == 403 and "registered as student" in r.json()["detail"]
    r = client.post("/api/auth/login", json={"email": "asha@test.edu", "password": "wrong"})
    assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": "ghost@test.edu", "password": "wrong"})
    assert r.status_code == 401 and r.json()["detail"] == "Invalid email or password"


def test_lockout_after_failed_attempts(client):
    reg(client)
    for _ in range(5):
        client.post("/api/auth/login", json={"email": "asha@test.edu", "password": "bad"})
    r = client.post("/api/auth/login", json={"email": "asha@test.edu", "password": "Secret123"})
    assert r.status_code == 429


def test_refresh_rotation_and_logout(client):
    reg(client)
    tok = login(client, "asha@test.edu", "Secret123")
    r = client.post("/api/auth/refresh", json={"refresh_token": tok["refresh_token"]})
    assert r.status_code == 200
    new = r.json()
    # old refresh token is single-use
    assert client.post("/api/auth/refresh", json={"refresh_token": tok["refresh_token"]}).status_code == 401
    # access token cannot be used as refresh token
    assert client.post("/api/auth/refresh", json={"refresh_token": new["access_token"]}).status_code == 401
    assert client.post("/api/auth/logout", json={"refresh_token": new["refresh_token"]}).status_code == 204
    assert client.post("/api/auth/refresh", json={"refresh_token": new["refresh_token"]}).status_code == 401


def test_invalid_tokens(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers=auth("garbage")).status_code == 401


def test_forgot_and_reset_password(client):
    reg(client)
    r = client.post("/api/auth/forgot-password", json={"email": "asha@test.edu"})
    otp = r.json()["dev_otp"]
    # unknown email returns the same generic message, no OTP
    r2 = client.post("/api/auth/forgot-password", json={"email": "nobody@test.edu"})
    assert r2.json()["message"] == r.json()["message"] and "dev_otp" not in r2.json()
    bad = "000000" if otp != "000000" else "111111"
    assert client.post("/api/auth/reset-password", json={"email": "asha@test.edu", "otp": bad,
                                                         "new_password": "NewPass123"}).status_code == 400
    assert client.post("/api/auth/reset-password", json={"email": "asha@test.edu", "otp": otp,
                                                         "new_password": "NewPass123"}).status_code == 200
    # OTP cannot be reused
    assert client.post("/api/auth/reset-password", json={"email": "asha@test.edu", "otp": otp,
                                                         "new_password": "NewPass456"}).status_code == 400
    login(client, "asha@test.edu", "NewPass123")


def test_profile_update_and_change_password(client):
    reg(client)
    h = auth(login(client, "asha@test.edu", "Secret123")["access_token"])
    r = client.patch("/api/auth/me", json={"full_name": "Asha V.", "phone": "+919876543210"}, headers=h)
    assert r.json()["full_name"] == "Asha V." and r.json()["phone"] == "+919876543210"
    assert client.post("/api/auth/change-password", json={"current_password": "nope", "new_password": "Another123"},
                       headers=h).status_code == 400
    assert client.post("/api/auth/change-password", json={"current_password": "Secret123", "new_password": "Another123"},
                       headers=h).status_code == 200
    login(client, "asha@test.edu", "Another123")


def test_disabled_user_cannot_login_or_use_token(client, admin_h):
    reg(client)
    tok = login(client, "asha@test.edu", "Secret123")["access_token"]
    uid = client.get("/api/auth/me", headers=auth(tok)).json()["id"]
    client.patch(f"/api/admin/users/{uid}", json={"status": "disabled"}, headers=admin_h)
    assert client.get("/api/auth/me", headers=auth(tok)).status_code == 403
    r = client.post("/api/auth/login", json={"email": "asha@test.edu", "password": "Secret123"})
    assert r.status_code == 403


def test_admin_cannot_disable_self(client, admin_h):
    me = client.get("/api/auth/me", headers=admin_h).json()
    assert client.patch(f"/api/admin/users/{me['id']}", json={"status": "disabled"}, headers=admin_h).status_code == 400
    assert ADMIN["email"] == me["email"]
