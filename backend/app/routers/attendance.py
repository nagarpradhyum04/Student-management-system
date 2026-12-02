import math
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..ml.face_engine import FaceError, decode_image, from_bytes, get_face_engine
from ..models import (
    AttendanceRecord,
    AttendanceStatus,
    ClassSession,
    Course,
    Enrollment,
    FaceEmbedding,
    LeaveRequest,
    LeaveStatus,
    MarkMethod,
    Role,
    SessionStatus,
    User,
    utcnow,
)
from ..schemas import (
    BulkMarkIn,
    CheckInIn,
    GroupConfirmIn,
    ImageIn,
    RecordOut,
    SessionDetailOut,
    SessionOut,
    SessionStartIn,
)
from ..security import client_ip, get_current_user, require_roles
from ..services.analytics import student_summary
from ..services.common import audit, notify_student_and_parents
from .courses import get_course_for

router = APIRouter(prefix="/api", tags=["attendance"])
settings = get_settings()
teacher_or_admin = require_roles(Role.teacher, Role.admin)
student_only = require_roles(Role.student)


# ------------------------------------------------------------------ helpers
def _new_code(db: Session) -> str:
    for _ in range(50):
        code = f"{secrets.randbelow(1_000_000):06d}"
        if not db.query(ClassSession).filter_by(checkin_code=code, status=SessionStatus.open).first():
            return code
    raise HTTPException(500, "Could not allocate a check-in code")


def _haversine_m(lat1, lon1, lat2, lon2) -> float:
    r = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def _get_session(db: Session, user: User, session_id: int) -> ClassSession:
    s = db.get(ClassSession, session_id)
    if not s:
        raise HTTPException(404, "Session not found")
    get_course_for(db, user, s.course_id, manage=True)
    return s


def _require_open(s: ClassSession):
    if s.status != SessionStatus.open:
        raise HTTPException(409, "This session is closed")


def _arrival_status(s: ClassSession) -> AttendanceStatus:
    late = utcnow() - s.started_at > timedelta(minutes=settings.late_after_minutes)
    return AttendanceStatus.late if late else AttendanceStatus.present


def _upsert(db: Session, s: ClassSession, student_id: int, status: AttendanceStatus, method: MarkMethod,
            marked_by: int | None, confidence: float | None = None, note: str | None = None) -> AttendanceRecord:
    r = db.query(AttendanceRecord).filter_by(session_id=s.id, student_id=student_id).first()
    if r is None:
        r = AttendanceRecord(session_id=s.id, student_id=student_id, status=status, method=method)
        db.add(r)
    r.status, r.method, r.marked_by, r.confidence, r.note = status, method, marked_by, confidence, note
    r.marked_at = utcnow()
    return r


def _enrolled_ids(db: Session, course_id: int) -> set[int]:
    return {sid for (sid,) in db.query(Enrollment.student_id).filter_by(course_id=course_id)}


def session_out(db: Session, s: ClassSession, detail: bool = False, show_code: bool = True):
    counts = {k.value: 0 for k in AttendanceStatus}
    for r in s.records:
        counts[r.status.value] += 1
    enrolled = _enrolled_ids(db, s.course_id)
    base = dict(
        id=s.id, course_id=s.course_id, course_code=s.course.code, course_name=s.course.name, topic=s.topic,
        status=s.status.value, started_at=s.started_at, ended_at=s.ended_at,
        checkin_code=s.checkin_code if show_code and s.status == SessionStatus.open else None,
        code_expires_at=s.code_expires_at if show_code else None,
        geofenced=s.latitude is not None, total=len(enrolled), **counts,
    )
    if not detail:
        return SessionOut(**base)
    recs = {r.student_id: r for r in s.records}
    face_ids = {sid for (sid,) in db.query(FaceEmbedding.student_id).filter(FaceEmbedding.student_id.in_(enrolled)).distinct()}
    rows = []
    for sid in enrolled:
        u = db.get(User, sid)
        r = recs.get(sid)
        rows.append(RecordOut(student_id=sid, full_name=u.full_name,
                              roll_no=u.student_profile.roll_no if u.student_profile else None,
                              status=r.status if r else None, method=r.method.value if r else None,
                              confidence=r.confidence if r else None, marked_at=r.marked_at if r else None,
                              has_face=sid in face_ids))
    rows.sort(key=lambda x: x.roll_no or "")
    return SessionDetailOut(**base, records=rows)


# ------------------------------------------------------------------ teacher: sessions
@router.post("/sessions/start", response_model=SessionDetailOut, status_code=201)
def start_session(data: SessionStartIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(require_roles(Role.teacher))):
    c = get_course_for(db, user, data.course_id, manage=True)
    existing = db.query(ClassSession).filter_by(course_id=c.id, status=SessionStatus.open).first()
    if existing:
        raise HTTPException(409, f"A session is already open for {c.code} (id {existing.id})")
    if (data.latitude is None) != (data.longitude is None):
        raise HTTPException(422, "Provide both latitude and longitude, or neither")
    s = ClassSession(course_id=c.id, teacher_id=user.id, topic=data.topic, checkin_code=_new_code(db),
                     code_expires_at=utcnow() + timedelta(minutes=settings.checkin_code_minutes),
                     latitude=data.latitude, longitude=data.longitude,
                     radius_m=(data.radius_m or settings.geofence_radius_m) if data.latitude is not None else None)
    db.add(s)
    db.flush()
    audit(db, user.id, "session.start", "session", s.id, {"course": c.code}, client_ip(request))
    db.commit()
    db.refresh(s)
    return session_out(db, s, detail=True)


@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(course_id: int | None = None, status: SessionStatus | None = None, limit: int = Query(50, le=200),
                  db: Session = Depends(get_db), user: User = Depends(teacher_or_admin)):
    q = db.query(ClassSession).join(Course)
    if user.role == Role.teacher:
        q = q.filter(Course.teacher_id == user.id)
    if course_id:
        q = q.filter(ClassSession.course_id == course_id)
    if status:
        q = q.filter(ClassSession.status == status)
    return [session_out(db, s) for s in q.order_by(ClassSession.started_at.desc()).limit(limit).all()]


@router.get("/sessions/{session_id}", response_model=SessionDetailOut)
def get_session(session_id: int, db: Session = Depends(get_db), user: User = Depends(teacher_or_admin)):
    return session_out(db, _get_session(db, user, session_id), detail=True)


@router.post("/sessions/{session_id}/regenerate-code", response_model=SessionOut)
def regenerate_code(session_id: int, db: Session = Depends(get_db), user: User = Depends(teacher_or_admin)):
    s = _get_session(db, user, session_id)
    _require_open(s)
    s.checkin_code = _new_code(db)
    s.code_expires_at = utcnow() + timedelta(minutes=settings.checkin_code_minutes)
    db.commit()
    return session_out(db, s)


@router.post("/sessions/{session_id}/mark", response_model=SessionDetailOut)
def manual_mark(session_id: int, data: BulkMarkIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(teacher_or_admin)):
    s = _get_session(db, user, session_id)
    enrolled = _enrolled_ids(db, s.course_id)
    for m in data.marks:
        if m.student_id not in enrolled:
            raise HTTPException(422, f"Student {m.student_id} is not enrolled in this course")
        _upsert(db, s, m.student_id, m.status, MarkMethod.manual, user.id, None, m.note)
    audit(db, user.id, "attendance.manual_mark", "session", s.id, {"count": len(data.marks)}, client_ip(request))
    db.commit()
    db.refresh(s)
    return session_out(db, s, detail=True)


def _course_gallery(db: Session, course_id: int) -> dict:
    gallery: dict[int, list] = {}
    rows = (db.query(FaceEmbedding).join(Enrollment, Enrollment.student_id == FaceEmbedding.student_id)
            .filter(Enrollment.course_id == course_id).all())
    for fe in rows:
        gallery.setdefault(fe.student_id, []).append(from_bytes(fe.vector))
    return gallery


@router.post("/sessions/{session_id}/recognize")
def recognize_class_photo(session_id: int, data: ImageIn, request: Request, db: Session = Depends(get_db),
                          user: User = Depends(teacher_or_admin)):
    """AI step 1: detect & identify faces in a class photo. Does NOT mark attendance —
    the teacher reviews and calls /confirm-recognition."""
    s = _get_session(db, user, session_id)
    _require_open(s)
    engine = get_face_engine()
    if not engine.available:
        raise HTTPException(503, f"Face recognition model unavailable: {engine.error}")
    try:
        img = decode_image(data.image_base64, settings.max_image_bytes)
    except FaceError as e:
        raise HTTPException(422, str(e))
    gallery = _course_gallery(db, s.course_id)
    result = engine.identify_group(img, gallery, settings.face_match_threshold)
    for m in result["matches"]:
        u = db.get(User, m["student_id"])
        m["full_name"] = u.full_name
        m["roll_no"] = u.student_profile.roll_no if u.student_profile else None
    result["enrolled_with_face"] = len(gallery)
    result["enrolled_total"] = len(_enrolled_ids(db, s.course_id))
    result["is_mock"] = False
    audit(db, user.id, "ml.recognize_group", "session", s.id,
          {"faces": result["faces_detected"], "matched": len(result["matches"])}, client_ip(request))
    db.commit()
    return result


@router.post("/sessions/{session_id}/confirm-recognition", response_model=SessionDetailOut)
def confirm_recognition(session_id: int, data: GroupConfirmIn, request: Request, db: Session = Depends(get_db),
                        user: User = Depends(teacher_or_admin)):
    s = _get_session(db, user, session_id)
    _require_open(s)
    enrolled = _enrolled_ids(db, s.course_id)
    status = _arrival_status(s)
    n = 0
    for m in data.matches:
        try:
            sid, conf = int(m["student_id"]), float(m.get("confidence") or 0)
        except (KeyError, TypeError, ValueError):
            raise HTTPException(422, "Each match needs student_id and confidence")
        if sid not in enrolled:
            raise HTTPException(422, f"Student {sid} is not enrolled in this course")
        _upsert(db, s, sid, status, MarkMethod.face_group, user.id, conf)
        n += 1
    audit(db, user.id, "attendance.face_group_confirm", "session", s.id, {"count": n}, client_ip(request))
    db.commit()
    db.refresh(s)
    return session_out(db, s, detail=True)


@router.post("/sessions/{session_id}/close", response_model=SessionDetailOut)
def close_session(session_id: int, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(teacher_or_admin)):
    s = _get_session(db, user, session_id)
    _require_open(s)
    marked = {r.student_id for r in s.records}
    session_date = s.started_at.date()
    for sid in _enrolled_ids(db, s.course_id) - marked:
        leave = (db.query(LeaveRequest)
                 .filter(LeaveRequest.student_id == sid, LeaveRequest.status == LeaveStatus.approved,
                         LeaveRequest.from_date <= session_date, LeaveRequest.to_date >= session_date)
                 .filter((LeaveRequest.course_id.is_(None)) | (LeaveRequest.course_id == s.course_id)).first())
        if leave:
            _upsert(db, s, sid, AttendanceStatus.excused, MarkMethod.leave, None, None, f"Leave #{leave.id}")
            continue
        _upsert(db, s, sid, AttendanceStatus.absent, MarkMethod.auto_absent, None)
        u = db.get(User, sid)
        notify_student_and_parents(
            db, sid, "absence", f"Marked absent in {s.course.code}",
            f"You were marked absent in {s.course.name} on {session_date:%d %b %Y}.",
            {"session_id": s.id, "course_id": s.course_id},
            parent_title=f"{u.full_name} was absent",
            parent_body=f"{u.full_name} was absent in {s.course.name} on {session_date:%d %b %Y}.")
    s.status = SessionStatus.closed
    s.ended_at = utcnow()
    s.checkin_code = None
    db.flush()
    # low-attendance alerts
    for sid in _enrolled_ids(db, s.course_id):
        summ = student_summary(db, sid)
        c = next((c for c in summ["courses"] if c["course_id"] == s.course_id), None)
        if c and c["attendance_pct"] is not None and c["total"] >= 3 and not c["eligible"]:
            u = db.get(User, sid)
            notify_student_and_parents(
                db, sid, "low_attendance", f"Low attendance in {s.course.code}",
                f"Your attendance in {s.course.name} is {c['attendance_pct']}%, below the "
                f"{settings.attendance_threshold:.0f}% requirement.", {"course_id": s.course_id},
                parent_title=f"Low attendance: {u.full_name}",
                parent_body=f"{u.full_name}'s attendance in {s.course.name} is {c['attendance_pct']}%.")
    audit(db, user.id, "session.close", "session", s.id, None, client_ip(request))
    db.commit()
    db.refresh(s)
    return session_out(db, s, detail=True)


# ------------------------------------------------------------------ student: self check-in
@router.post("/attendance/check-in")
def self_check_in(data: CheckInIn, request: Request, db: Session = Depends(get_db),
                  user: User = Depends(student_only)):
    s = db.query(ClassSession).filter_by(checkin_code=data.code, status=SessionStatus.open).first()
    if not s:
        raise HTTPException(404, "Invalid code or the session has ended")
    if s.code_expires_at and s.code_expires_at < utcnow():
        raise HTTPException(410, "This check-in code has expired. Ask your teacher for a new one.")
    if not db.query(Enrollment).filter_by(course_id=s.course_id, student_id=user.id).first():
        raise HTTPException(403, "You are not enrolled in this course")
    existing = db.query(AttendanceRecord).filter_by(session_id=s.id, student_id=user.id).first()
    if existing and existing.status in (AttendanceStatus.present, AttendanceStatus.late):
        raise HTTPException(409, "You are already marked present for this session")
    if s.latitude is not None:
        if data.latitude is None or data.longitude is None:
            raise HTTPException(422, "Location is required for this session")
        dist = _haversine_m(s.latitude, s.longitude, data.latitude, data.longitude)
        if dist > (s.radius_m or settings.geofence_radius_m):
            audit(db, user.id, "attendance.checkin_geofence_fail", "session", s.id, {"distance_m": round(dist)},
                  client_ip(request))
            db.commit()
            raise HTTPException(403, f"You appear to be {dist:.0f} m away from the classroom")
    gallery = [from_bytes(fe.vector) for fe in db.query(FaceEmbedding).filter_by(student_id=user.id)]
    if not gallery:
        raise HTTPException(412, "Enrol your face first (Profile → Face enrolment)")
    engine = get_face_engine()
    if not engine.available:
        raise HTTPException(503, f"Face recognition model unavailable: {engine.error}")
    try:
        img = decode_image(data.image_base64, settings.max_image_bytes)
        result = engine.verify(img, gallery, settings.face_verify_threshold)
    except FaceError as e:
        raise HTTPException(422, str(e))
    if not result["match"]:
        audit(db, user.id, "attendance.checkin_face_fail", "session", s.id, result, client_ip(request))
        db.commit()
        raise HTTPException(403, "Face verification failed. Make sure your face is clearly visible and try again.")
    status = _arrival_status(s)
    _upsert(db, s, user.id, status, MarkMethod.face_self, None, result["similarity"])
    audit(db, user.id, "attendance.checkin", "session", s.id, {"similarity": result["similarity"]}, client_ip(request))
    db.commit()
    return {"message": f"Checked in to {s.course.code} as {status.value}", "status": status.value,
            "course_code": s.course.code, "course_name": s.course.name, "similarity": result["similarity"],
            "threshold": result["threshold"], "model_version": get_face_engine().info()["model_version"]}
