"""Populate the database with DEMO data for evaluation/presentation.

    python seed.py            # seed if the database is empty
    python seed.py --reset    # wipe and re-seed

This is optional demo content (users, courses and ~6 weeks of attendance
history generated with a fixed random seed). The application itself never
generates data; everything shown in the app comes from the database.
Face embeddings are NOT seeded — students enrol their face from the app.
"""
import random
import sys
from datetime import date, timedelta

from app.database import Base, SessionLocal, engine, init_db
from app.models import (
    AttendanceRecord,
    AttendanceStatus,
    ClassSession,
    Course,
    Enrollment,
    LeaveRequest,
    MarkMethod,
    Notification,
    ParentLink,
    Role,
    SessionStatus,
    StudentProfile,
    TeacherProfile,
    User,
    UserStatus,
    utcnow,
)
from app.security import hash_password

DEMO_PASSWORD = "Demo@1234"
ADMIN_PASSWORD = "Admin@1234"

STUDENTS = [
    # name, engagement (prob. of attending), weekly drift
    ("Aarav Patel", 0.96, 0.0), ("Diya Sharma", 0.93, 0.0), ("Vivaan Gupta", 0.88, -0.01),
    ("Ananya Iyer", 0.97, 0.0), ("Arjun Reddy", 0.62, -0.03), ("Ishaan Verma", 0.91, 0.0),
    ("Saanvi Nair", 0.85, 0.0), ("Kabir Singh", 0.55, -0.02), ("Meera Joshi", 0.94, 0.0),
    ("Rohan Das", 0.80, -0.05), ("Priya Menon", 0.99, 0.0), ("Aditya Rao", 0.72, 0.0),
    ("Kavya Pillai", 0.90, 0.01), ("Yash Malhotra", 0.40, 0.0), ("Nisha Kulkarni", 0.87, 0.0),
    ("Siddharth Jain", 0.95, -0.005), ("Tanvi Bhatt", 0.78, -0.02), ("Harsh Agarwal", 0.92, 0.0),
]


def user(db, email, name, role, status=UserStatus.active, pw=DEMO_PASSWORD, phone=None):
    u = User(email=email, password_hash=hash_password(pw), full_name=name, role=role, status=status, phone=phone)
    db.add(u)
    db.flush()
    return u


def main(reset: bool):
    if reset:
        Base.metadata.drop_all(bind=engine)
    init_db()
    db = SessionLocal()
    if db.query(User).count():
        print("Database already has data. Use --reset to re-seed.")
        return
    rng = random.Random(2025)

    admin = user(db, "admin@aira.edu", "Dr. Neha Kapoor (Admin)", Role.admin, pw=ADMIN_PASSWORD, phone="+919800000001")
    t1 = user(db, "priya.sharma@aira.edu", "Prof. Priya Sharma", Role.teacher, phone="+919800000002")
    t2 = user(db, "rahul.mehta@aira.edu", "Prof. Rahul Mehta", Role.teacher, phone="+919800000003")
    db.add_all([TeacherProfile(user_id=t1.id, employee_id="FAC1001", department="Computer Science"),
                TeacherProfile(user_id=t2.id, employee_id="FAC1002", department="Computer Science")])
    tp = user(db, "anil.kumar@aira.edu", "Prof. Anil Kumar", Role.teacher, status=UserStatus.pending)
    db.add(TeacherProfile(user_id=tp.id, employee_id="FAC1003", department="Electronics"))

    students = []
    for i, (name, eng, drift) in enumerate(STUDENTS, 1):
        first = name.split()[0].lower()
        s = user(db, f"{first}.cs22{i:03d}@aira.edu", name, Role.student)
        db.add(StudentProfile(user_id=s.id, roll_no=f"CS22{i:03d}", department="Computer Science", year=3,
                              section="A" if i <= 9 else "B"))
        students.append((s, eng, drift))

    p1 = user(db, "rajesh.patel@aira.edu", "Rajesh Patel", Role.parent, phone="+919800000010")
    db.add(ParentLink(parent_id=p1.id, student_id=students[0][0].id, relation="father", approved=True))
    db.add(ParentLink(parent_id=p1.id, student_id=students[13][0].id, relation="uncle", approved=True))
    p2 = user(db, "sunita.reddy@aira.edu", "Sunita Reddy", Role.parent, status=UserStatus.pending)
    db.add(ParentLink(parent_id=p2.id, student_id=students[4][0].id, relation="mother", approved=False))

    courses = [
        Course(code="CS301", name="Machine Learning", department="Computer Science", semester=5, teacher_id=t1.id,
               schedule="Mon, Wed 10:00", room="LH-201"),
        Course(code="CS302", name="Database Management Systems", department="Computer Science", semester=5,
               teacher_id=t1.id, schedule="Tue, Thu 11:30", room="LH-105"),
        Course(code="CS303", name="Computer Networks", department="Computer Science", semester=5, teacher_id=t2.id,
               schedule="Mon, Fri 14:00", room="LH-202"),
        Course(code="MA201", name="Discrete Mathematics", department="Computer Science", semester=5, teacher_id=t2.id,
               schedule="Wed, Fri 09:00", room="LH-110"),
    ]
    db.add_all(courses)
    db.flush()
    for c in courses:
        for s, _, _ in students:
            db.add(Enrollment(course_id=c.id, student_id=s.id))

    # ~6 weeks of closed sessions, 2 per course per week
    today = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    start = today - timedelta(weeks=6)
    day_slots = {0: [(0, 10), (2, 14)], 1: [(1, 11), (3, 11)], 2: [(0, 14), (4, 14)], 3: [(2, 9), (4, 9)]}
    for w in range(6):
        week_start = start - timedelta(days=start.weekday()) + timedelta(weeks=w)
        for ci, c in enumerate(courses):
            for wd, hr in day_slots[ci]:
                t = week_start + timedelta(days=wd, hours=hr)
                if t >= today:
                    continue
                sess = ClassSession(course_id=c.id, teacher_id=c.teacher_id, topic=f"Week {w + 1} lecture",
                                    status=SessionStatus.closed, started_at=t, ended_at=t + timedelta(minutes=55))
                db.add(sess)
                db.flush()
                for s, eng, drift in students:
                    p = max(0.02, min(0.995, eng + drift * w))
                    if rng.random() < p:
                        late = rng.random() < 0.08
                        method = rng.choice([MarkMethod.face_group, MarkMethod.face_self, MarkMethod.manual])
                        db.add(AttendanceRecord(session_id=sess.id, student_id=s.id,
                                                status=AttendanceStatus.late if late else AttendanceStatus.present,
                                                method=method, marked_at=t + timedelta(minutes=rng.randint(1, 20)),
                                                confidence=round(rng.uniform(0.55, 0.85), 3)
                                                if method != MarkMethod.manual else None))
                    else:
                        db.add(AttendanceRecord(session_id=sess.id, student_id=s.id, status=AttendanceStatus.absent,
                                                method=MarkMethod.auto_absent, marked_at=t + timedelta(minutes=55)))

    d = date.today()
    db.add(LeaveRequest(student_id=students[4][0].id, course_id=None, from_date=d + timedelta(days=2),
                        to_date=d + timedelta(days=3), reason="Family function out of town"))
    db.add(LeaveRequest(student_id=students[9][0].id, course_id=courses[0].id, from_date=d, to_date=d,
                        reason="Medical appointment (certificate attached at office)"))
    db.add(Notification(user_id=admin.id, type="system", title="New account awaiting approval",
                        body="Prof. Anil Kumar registered as teacher."))
    db.add(Notification(user_id=admin.id, type="system", title="New account awaiting approval",
                        body="Sunita Reddy registered as parent."))
    db.commit()
    print("Demo data created.")
    print(f"  Admin:   admin@aira.edu / {ADMIN_PASSWORD}")
    print(f"  Teacher: priya.sharma@aira.edu / {DEMO_PASSWORD}")
    print(f"  Student: aarav.cs22001@aira.edu / {DEMO_PASSWORD}")
    print(f"  Parent:  rajesh.patel@aira.edu / {DEMO_PASSWORD}")


if __name__ == "__main__":
    main("--reset" in sys.argv)
