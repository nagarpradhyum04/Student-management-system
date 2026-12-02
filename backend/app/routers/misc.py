"""Leave requests, notifications, teacher notices and ML model administration."""
from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from ..database import get_db
from ..ml.face_engine import get_face_engine
from ..ml.risk_engine import FEATURES, get_risk_engine
from ..models import (
    AttendanceRecord,
    AttendanceStatus,
    ClassSession,
    Course,
    Enrollment,
    LeaveRequest,
    LeaveStatus,
    MarkMethod,
    Notification,
    ParentLink,
    Role,
    User,
    utcnow,
)
from ..schemas import LeaveIn, LeaveOut, LeaveReviewIn, NoticeIn, NotificationOut
from ..security import client_ip, get_current_user, require_roles
from ..services.common import audit, notify, notify_student_and_parents
from .courses import get_course_for

router = APIRouter(prefix="/api", tags=["leave", "notifications", "ml"])


# ------------------------------------------------------------------ leave
def leave_out(lr: LeaveRequest) -> LeaveOut:
    return LeaveOut(id=lr.id, student_id=lr.student_id, student_name=lr.student.full_name,
                    roll_no=lr.student.student_profile.roll_no if lr.student.student_profile else None,
                    course_id=lr.course_id, course_code=lr.course.code if lr.course else None,
                    from_date=lr.from_date, to_date=lr.to_date, reason=lr.reason, status=lr.status,
                    review_note=lr.review_note, created_at=lr.created_at, reviewed_at=lr.reviewed_at)


@router.post("/leave", response_model=LeaveOut, status_code=201)
def create_leave(data: LeaveIn, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_roles(Role.student))):
    if data.course_id and not db.query(Enrollment).filter_by(course_id=data.course_id, student_id=user.id).first():
        raise HTTPException(403, "You are not enrolled in this course")
    lr = LeaveRequest(student_id=user.id, **data.model_dump())
    db.add(lr)
    db.flush()
    # notify the relevant teacher(s)
    q = db.query(Course).join(Enrollment).filter(Enrollment.student_id == user.id)
    if data.course_id:
        q = q.filter(Course.id == data.course_id)
    for c in q.all():
        if c.teacher_id:
            notify(db, c.teacher_id, "leave", "New leave request",
                   f"{user.full_name} requested leave {data.from_date:%d %b}–{data.to_date:%d %b}.", {"leave_id": lr.id})
    audit(db, user.id, "leave.create", "leave", lr.id, None, client_ip(request))
    db.commit()
    db.refresh(lr)
    return leave_out(lr)


@router.get("/leave", response_model=list[LeaveOut])
def list_leave(status: LeaveStatus | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = db.query(LeaveRequest)
    if user.role == Role.student:
        q = q.filter(LeaveRequest.student_id == user.id)
    elif user.role == Role.teacher:
        my_students = db.query(Enrollment.student_id).join(Course).filter(Course.teacher_id == user.id)
        my_courses = db.query(Course.id).filter(Course.teacher_id == user.id)
        q = q.filter(LeaveRequest.student_id.in_(my_students)).filter(
            (LeaveRequest.course_id.is_(None)) | (LeaveRequest.course_id.in_(my_courses)))
    elif user.role == Role.parent:
        kids = db.query(ParentLink.student_id).filter_by(parent_id=user.id, approved=True)
        q = q.filter(LeaveRequest.student_id.in_(kids))
    if status:
        q = q.filter(LeaveRequest.status == status)
    return [leave_out(lr) for lr in q.order_by(LeaveRequest.created_at.desc()).limit(200).all()]


@router.post("/leave/{leave_id}/review", response_model=LeaveOut)
def review_leave(leave_id: int, data: LeaveReviewIn, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_roles(Role.teacher, Role.admin))):
    lr = db.get(LeaveRequest, leave_id)
    if not lr:
        raise HTTPException(404, "Leave request not found")
    if user.role == Role.teacher:
        allowed = (get_course_for(db, user, lr.course_id, manage=True) if lr.course_id else
                   db.query(Course).join(Enrollment).filter(Course.teacher_id == user.id,
                                                            Enrollment.student_id == lr.student_id).first())
        if not allowed:
            raise HTTPException(403, "You cannot review this request")
    if lr.status != LeaveStatus.pending:
        raise HTTPException(409, "This request has already been reviewed")
    lr.status = LeaveStatus(data.status)
    lr.reviewed_by, lr.reviewed_at, lr.review_note = user.id, utcnow(), data.note
    excused = 0
    if lr.status == LeaveStatus.approved:
        # retroactively excuse absences inside the leave window
        q = (db.query(AttendanceRecord).join(ClassSession)
             .filter(AttendanceRecord.student_id == lr.student_id,
                     AttendanceRecord.status == AttendanceStatus.absent))
        if lr.course_id:
            q = q.filter(ClassSession.course_id == lr.course_id)
        for r in q.all():
            if lr.from_date <= r.session.started_at.date() <= lr.to_date:
                r.status, r.method, r.note = AttendanceStatus.excused, MarkMethod.leave, f"Leave #{lr.id}"
                excused += 1
    notify_student_and_parents(db, lr.student_id, "leave", f"Leave request {lr.status.value}",
                               f"Your leave {lr.from_date:%d %b}–{lr.to_date:%d %b} was {lr.status.value}."
                               + (f" Note: {data.note}" if data.note else ""), {"leave_id": lr.id})
    audit(db, user.id, f"leave.{lr.status.value}", "leave", lr.id, {"excused": excused}, client_ip(request))
    db.commit()
    db.refresh(lr)
    return leave_out(lr)


# ------------------------------------------------------------------ notifications
@router.get("/notifications", response_model=list[NotificationOut])
def list_notifications(unread_only: bool = False, limit: int = Query(50, le=200), offset: int = 0,
                       db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    q = db.query(Notification).filter_by(user_id=user.id)
    if unread_only:
        q = q.filter_by(is_read=False)
    return q.order_by(Notification.created_at.desc(), Notification.id.desc()).offset(offset).limit(limit).all()


@router.get("/notifications/unread-count")
def unread_count(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return {"count": db.query(Notification).filter_by(user_id=user.id, is_read=False).count()}


@router.post("/notifications/{nid}/read")
def mark_read(nid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = db.query(Notification).filter_by(id=nid, user_id=user.id).first()
    if not n:
        raise HTTPException(404, "Notification not found")
    n.is_read = True
    db.commit()
    return {"ok": True}


@router.post("/notifications/read-all")
def mark_all_read(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    n = db.query(Notification).filter_by(user_id=user.id, is_read=False).update({"is_read": True})
    db.commit()
    return {"updated": n}


@router.post("/notices", status_code=201)
def send_notice(data: NoticeIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(require_roles(Role.teacher, Role.admin))):
    c = get_course_for(db, user, data.course_id, manage=True)
    n = 0
    for e in c.enrollments:
        if data.include_parents:
            notify_student_and_parents(db, e.student_id, "notice", f"[{c.code}] {data.title}", data.body,
                                       {"course_id": c.id})
        else:
            notify(db, e.student_id, "notice", f"[{c.code}] {data.title}", data.body, {"course_id": c.id})
        n += 1
    audit(db, user.id, "notice.send", "course", c.id, {"recipients": n}, client_ip(request))
    db.commit()
    return {"recipients": n}


# ------------------------------------------------------------------ ML administration
@router.get("/ml/status")
def ml_status(_=Depends(get_current_user)):
    return {"face": get_face_engine().info(), "risk": get_risk_engine().info()}


@router.post("/ml/risk/retrain")
def retrain(request: Request, payload: dict = Body(default={}), db: Session = Depends(get_db),
            admin: User = Depends(require_roles(Role.admin))):
    """Retrain the risk model. Body: {"rows": [{<features>, "label": 0|1}, ...]} for real data,
    or {"n_samples": 4000, "seed": 42} to retrain on the synthetic simulation."""
    rows = payload.get("rows")
    if rows is not None:
        if not isinstance(rows, list):
            raise HTTPException(422, "rows must be a list")
        for r in rows:
            missing = [f for f in FEATURES + ["label"] if f not in r]
            if missing:
                raise HTTPException(422, f"Row missing fields: {missing}")
    try:
        n = int(payload.get("n_samples", 4000))
        seed = int(payload.get("seed", 42))
    except (TypeError, ValueError):
        raise HTTPException(422, "n_samples and seed must be integers")
    if not 500 <= n <= 50000:
        raise HTTPException(422, "n_samples must be between 500 and 50000")
    try:
        meta = get_risk_engine().train(rows=rows, n_samples=n, seed=seed)
    except ValueError as e:
        raise HTTPException(422, str(e))
    audit(db, admin.id, "ml.risk_retrain", "ml", None, {"version": meta["version"], "metrics": meta["metrics"]},
          client_ip(request))
    db.commit()
    return meta
