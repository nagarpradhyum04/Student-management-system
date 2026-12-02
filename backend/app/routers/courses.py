from collections import defaultdict

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import (
    AttendanceRecord,
    ClassSession,
    Course,
    Enrollment,
    FaceEmbedding,
    Role,
    StudentProfile,
    User,
    UserStatus,
)
from ..schemas import CourseIn, CourseOut, CourseUpdate, EnrollIn
from ..security import client_ip, get_current_user, require_roles
from ..services.analytics import ATTENDED, course_summary, pct, weekly_trend
from ..services.common import audit

router = APIRouter(prefix="/api/courses", tags=["courses"])
settings = get_settings()
admin_only = require_roles(Role.admin)


def get_course_for(db: Session, user: User, course_id: int, manage: bool = False) -> Course:
    """Fetch a course and enforce access. manage=True → admin or owning teacher only."""
    c = db.get(Course, course_id)
    if not c:
        raise HTTPException(404, "Course not found")
    if user.role == Role.admin:
        return c
    if user.role == Role.teacher and c.teacher_id == user.id:
        return c
    if not manage and user.role == Role.student and db.query(Enrollment).filter_by(course_id=c.id, student_id=user.id).first():
        return c
    raise HTTPException(403, "You do not have access to this course")


def course_out(db: Session, c: Course) -> CourseOut:
    return CourseOut(
        id=c.id, code=c.code, name=c.name, department=c.department, semester=c.semester,
        teacher_id=c.teacher_id, teacher_name=c.teacher.full_name if c.teacher else None,
        schedule=c.schedule, room=c.room, student_count=len(c.enrollments), **course_summary(db, c),
    )


def _validate_teacher(db: Session, teacher_id: int | None):
    if teacher_id is None:
        return
    t = db.get(User, teacher_id)
    if not t or t.role != Role.teacher or t.status != UserStatus.active:
        raise HTTPException(422, "teacher_id must refer to an active teacher")


@router.get("", response_model=list[CourseOut])
def list_courses(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = db.query(Course)
    if user.role == Role.teacher:
        q = q.filter(Course.teacher_id == user.id)
    elif user.role == Role.student:
        q = q.join(Enrollment).filter(Enrollment.student_id == user.id)
    elif user.role == Role.parent:
        raise HTTPException(403, "Parents view courses through their child's dashboard")
    return [course_out(db, c) for c in q.order_by(Course.code).all()]


@router.post("", response_model=CourseOut, status_code=201)
def create_course(data: CourseIn, request: Request, db: Session = Depends(get_db), admin=Depends(admin_only)):
    code = data.code.strip().upper()
    if db.query(Course).filter_by(code=code).first():
        raise HTTPException(409, "A course with this code already exists")
    _validate_teacher(db, data.teacher_id)
    c = Course(**{**data.model_dump(), "code": code})
    db.add(c)
    db.flush()
    audit(db, admin.id, "course.create", "course", c.id, {"code": code}, client_ip(request))
    db.commit()
    db.refresh(c)
    return course_out(db, c)


@router.get("/{course_id}", response_model=CourseOut)
def get_course(course_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return course_out(db, get_course_for(db, user, course_id))


@router.patch("/{course_id}", response_model=CourseOut)
def update_course(course_id: int, data: CourseUpdate, request: Request, db: Session = Depends(get_db),
                  admin=Depends(admin_only)):
    c = db.get(Course, course_id)
    if not c:
        raise HTTPException(404, "Course not found")
    changes = data.model_dump(exclude_unset=True)
    if "teacher_id" in changes:
        _validate_teacher(db, changes["teacher_id"])
    for k, v in changes.items():
        setattr(c, k, v)
    audit(db, admin.id, "course.update", "course", c.id, {k: str(v) for k, v in changes.items()}, client_ip(request))
    db.commit()
    db.refresh(c)
    return course_out(db, c)


@router.delete("/{course_id}", status_code=204)
def delete_course(course_id: int, request: Request, db: Session = Depends(get_db), admin=Depends(admin_only)):
    c = db.get(Course, course_id)
    if not c:
        raise HTTPException(404, "Course not found")
    audit(db, admin.id, "course.delete", "course", c.id, {"code": c.code}, client_ip(request))
    db.delete(c)
    db.commit()


@router.post("/{course_id}/enroll")
def enroll(course_id: int, data: EnrollIn, request: Request, db: Session = Depends(get_db), admin=Depends(admin_only)):
    c = db.get(Course, course_id)
    if not c:
        raise HTTPException(404, "Course not found")
    ids = set(data.student_ids)
    not_found = []
    for roll in data.roll_nos:
        sp = db.query(StudentProfile).filter_by(roll_no=roll.strip().upper()).first()
        if sp:
            ids.add(sp.user_id)
        else:
            not_found.append(roll)
    added = 0
    for sid in ids:
        u = db.get(User, sid)
        if not u or u.role != Role.student:
            not_found.append(str(sid))
            continue
        if not db.query(Enrollment).filter_by(course_id=c.id, student_id=sid).first():
            db.add(Enrollment(course_id=c.id, student_id=sid))
            added += 1
    audit(db, admin.id, "course.enroll", "course", c.id, {"added": added}, client_ip(request))
    db.commit()
    return {"added": added, "not_found": not_found}


@router.delete("/{course_id}/students/{student_id}", status_code=204)
def unenroll(course_id: int, student_id: int, request: Request, db: Session = Depends(get_db),
             admin=Depends(admin_only)):
    e = db.query(Enrollment).filter_by(course_id=course_id, student_id=student_id).first()
    if not e:
        raise HTTPException(404, "Enrollment not found")
    db.delete(e)
    audit(db, admin.id, "course.unenroll", "course", course_id, {"student_id": student_id}, client_ip(request))
    db.commit()


@router.get("/{course_id}/students")
def course_students(course_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    c = get_course_for(db, user, course_id, manage=True)
    recs = (db.query(AttendanceRecord).join(ClassSession)
            .filter(ClassSession.course_id == c.id).all())
    stats: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    for r in recs:
        stats[r.student_id][1] += 1
        if r.status in ATTENDED:
            stats[r.student_id][0] += 1
    face_ids = {sid for (sid,) in db.query(FaceEmbedding.student_id).distinct()}
    out = []
    for e in c.enrollments:
        s = e.student
        a, t = stats.get(s.id, [0, 0])
        p = pct(a, t)
        out.append({"student_id": s.id, "full_name": s.full_name,
                    "roll_no": s.student_profile.roll_no if s.student_profile else None,
                    "attended": a, "total": t, "attendance_pct": p,
                    "below_threshold": p is not None and p < settings.attendance_threshold,
                    "has_face": s.id in face_ids})
    return sorted(out, key=lambda x: x["roll_no"] or "")


@router.get("/{course_id}/analytics")
def course_analytics(course_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    c = get_course_for(db, user, course_id, manage=True)
    students = course_students(course_id, db, user)
    return {
        "course": course_out(db, c),
        "weekly_trend": weekly_trend(db, course_id=c.id),
        "defaulters": [s for s in students if s["below_threshold"]],
        "threshold": settings.attendance_threshold,
    }
