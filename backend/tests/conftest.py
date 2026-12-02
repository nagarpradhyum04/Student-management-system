import base64
import os
import tempfile
import urllib.request
from pathlib import Path

import pytest

_tmp = tempfile.mkdtemp()
os.environ.update({
    "ENVIRONMENT": "test",
    "DATABASE_URL": f"sqlite:///{_tmp}/test.db",
    "DEV_EXPOSE_OTP": "true",
})

from fastapi.testclient import TestClient  # noqa: E402

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Role, User, UserStatus  # noqa: E402
from app.security import hash_password  # noqa: E402

FIXTURES = Path(__file__).parent / "fixtures"
_SRC = "https://raw.githubusercontent.com/ageitgey/face_recognition/master/"
FACE_FILES = {
    "obama.jpg": "tests/test_images/obama.jpg", "obama2.jpg": "tests/test_images/obama2.jpg",
    "obama3.jpg": "tests/test_images/obama3.jpg", "biden.jpg": "tests/test_images/biden.jpg",
    "biden2.jpg": "examples/knn_examples/train/biden/biden2.jpg", "people.jpg": "examples/two_people.jpg",
}
ADMIN = {"email": "admin@test.edu", "password": "Admin@1234"}


def _ensure_fixtures() -> bool:
    FIXTURES.mkdir(exist_ok=True)
    try:
        for name, src in FACE_FILES.items():
            p = FIXTURES / name
            if not p.exists():
                urllib.request.urlretrieve(_SRC + src, p)
        return True
    except Exception:
        return False


HAVE_FACES = _ensure_fixtures()


def img_b64(name: str) -> str:
    return base64.b64encode((FIXTURES / name).read_bytes()).decode()


@pytest.fixture()
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    db.add(User(email=ADMIN["email"], password_hash=hash_password(ADMIN["password"]), full_name="Admin",
                role=Role.admin, status=UserStatus.active))
    db.commit()
    db.close()
    with TestClient(app) as c:
        yield c


def login(client, email, password, role=None):
    r = client.post("/api/auth/login", json={"email": email, "password": password, **({"role": role} if role else {})})
    assert r.status_code == 200, r.text
    return r.json()


def auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def admin_h(client):
    return auth(login(client, ADMIN["email"], ADMIN["password"])["access_token"])


_counter = {"n": 0}


def create_user(client, admin_h, role, **extra):
    _counter["n"] += 1
    n = _counter["n"]
    body = {"role": role, "full_name": f"{role.title()} {n}", "email": f"{role}{n}@test.edu", "password": "Passw0rd!"}
    if role == "student":
        body |= {"roll_no": f"R{n:03d}", "department": "CSE", "year": 2}
    if role == "teacher":
        body |= {"employee_id": f"E{n:03d}", "department": "CSE"}
    body |= extra
    r = client.post("/api/admin/users", json=body, headers=admin_h)
    assert r.status_code == 201, r.text
    u = r.json()
    u["token"] = login(client, body["email"], body["password"])["access_token"]
    u["h"] = auth(u["token"])
    return u


@pytest.fixture()
def world(client, admin_h):
    """Admin, 1 teacher (+1 other), 3 students, 1 parent of student 0, one course with all 3 enrolled."""
    t = create_user(client, admin_h, "teacher")
    t2 = create_user(client, admin_h, "teacher")
    students = [create_user(client, admin_h, "student") for _ in range(3)]
    parent = create_user(client, admin_h, "parent", child_roll_no=students[0]["student_profile"]["roll_no"])
    c = client.post("/api/courses", json={"code": "CS301", "name": "Machine Learning", "department": "CSE",
                                          "teacher_id": t["id"]}, headers=admin_h).json()
    r = client.post(f"/api/courses/{c['id']}/enroll", json={"student_ids": [s["id"] for s in students]}, headers=admin_h)
    assert r.json()["added"] == 3
    return {"admin": admin_h, "teacher": t, "teacher2": t2, "students": students, "parent": parent, "course": c}
