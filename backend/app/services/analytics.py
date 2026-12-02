"""Attendance statistics and ML feature extraction from database records."""
from __future__ import annotations

from collections import defaultdict
from datetime import timedelta

from sqlalchemy.orm import Session

from ..config import get_settings
from ..ml.risk_engine import get_risk_engine
from ..models import (
    AttendanceRecord,
    AttendanceStatus,
    ClassSession,
    Course,
    Enrollment,
    RiskPrediction,
    SessionStatus,
    User,
    utcnow,
)

settings = get_settings()
ATTENDED = {AttendanceStatus.present, AttendanceStatus.late, AttendanceStatus.excused}


def pct(attended: int, total: int) -> float | None:
    return round(100 * attended / total, 1) if total else None


def _student_records(db: Session, student_id: int):
    return (
        db.query(AttendanceRecord, ClassSession)
        .join(ClassSession, AttendanceRecord.session_id == ClassSession.id)
        .filter(AttendanceRecord.student_id == student_id)
        .order_by(ClassSession.started_at)
        .all()
    )


def student_summary(db: Session, student_id: int) -> dict:
    """Per-course and overall attendance for a student."""
    enrollments = db.query(Enrollment).filter_by(student_id=student_id).all()
    recs = _student_records(db, student_id)
    by_course: dict[int, dict] = defaultdict(lambda: {"present": 0, "late": 0, "absent": 0, "excused": 0})
    for r, s in recs:
        by_course[s.course_id][r.status.value] += 1
    courses = []
    tot = att = 0
    for e in enrollments:
        c = e.course
        b = by_course.get(c.id, {"present": 0, "late": 0, "absent": 0, "excused": 0})
        total = sum(b.values())
        attended = b["present"] + b["late"] + b["excused"]
        tot += total
        att += attended
        p = pct(attended, total)
        # sessions the student may still miss while staying eligible
        need = settings.attendance_threshold / 100
        can_miss = max(0, int(attended / need - total)) if total else 0
        courses.append({
            "course_id": c.id, "code": c.code, "name": c.name,
            "teacher_name": c.teacher.full_name if c.teacher else None,
            "total": total, **b, "attendance_pct": p,
            "eligible": p is None or p >= settings.attendance_threshold,
            "can_miss": can_miss,
        })
    overall = pct(att, tot)
    return {
        "overall_pct": overall, "total_sessions": tot, "attended": att,
        "threshold": settings.attendance_threshold,
        "eligible": overall is None or overall >= settings.attendance_threshold,
        "courses": courses,
    }


def student_history(db: Session, student_id: int, course_id: int | None = None, limit: int = 100) -> list[dict]:
    q = (
        db.query(AttendanceRecord, ClassSession, Course)
        .join(ClassSession, AttendanceRecord.session_id == ClassSession.id)
        .join(Course, ClassSession.course_id == Course.id)
        .filter(AttendanceRecord.student_id == student_id)
    )
    if course_id:
        q = q.filter(Course.id == course_id)
    rows = q.order_by(ClassSession.started_at.desc()).limit(limit).all()
    return [{
        "session_id": s.id, "course_id": c.id, "course_code": c.code, "course_name": c.name,
        "date": s.started_at, "topic": s.topic, "status": r.status.value, "method": r.method.value,
        "confidence": r.confidence,
    } for r, s, c in rows]


def weekly_trend(db: Session, student_id: int | None = None, course_id: int | None = None, weeks: int = 8) -> list[dict]:
    since = utcnow() - timedelta(weeks=weeks)
    q = (
        db.query(AttendanceRecord, ClassSession)
        .join(ClassSession, AttendanceRecord.session_id == ClassSession.id)
        .filter(ClassSession.started_at >= since)
    )
    if student_id:
        q = q.filter(AttendanceRecord.student_id == student_id)
    if course_id:
        q = q.filter(ClassSession.course_id == course_id)
    buckets: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for r, s in q.all():
        monday = (s.started_at - timedelta(days=s.started_at.weekday())).date().isoformat()
        buckets[monday][1] += 1
        if r.status in ATTENDED:
            buckets[monday][0] += 1
    return [{"week": k, "attendance_pct": pct(a, t), "sessions": t} for k, (a, t) in sorted(buckets.items())]


def risk_features(db: Session, student_id: int) -> dict:
    recs = _student_records(db, student_id)
    n = len(recs)
    if n == 0:
        return {"overall_pct": 0.0, "recent_pct": 0.0, "trend": 0.0, "current_absence_streak": 0,
                "late_ratio": 0.0, "courses_below_threshold": 0, "min_course_pct": 0.0, "sessions_so_far": 0}
    attended = [r.status in ATTENDED for r, _ in recs]
    overall = 100 * sum(attended) / n
    cutoff = utcnow() - timedelta(days=14)
    recent = [a for a, (_, s) in zip(attended, recs) if s.started_at >= cutoff]
    earlier = [a for a, (_, s) in zip(attended, recs) if s.started_at < cutoff]
    recent_pct = 100 * sum(recent) / len(recent) if recent else overall
    earlier_pct = 100 * sum(earlier) / len(earlier) if earlier else recent_pct
    streak = 0
    for a in reversed(attended):
        if a:
            break
        streak += 1
    late = sum(1 for r, _ in recs if r.status == AttendanceStatus.late)
    per_course: dict[int, list[bool]] = defaultdict(list)
    for (r, s), a in zip(recs, attended):
        per_course[s.course_id].append(a)
    course_pcts = [100 * sum(v) / len(v) for v in per_course.values()]
    return {
        "overall_pct": round(overall, 2), "recent_pct": round(recent_pct, 2),
        "trend": round(recent_pct - earlier_pct, 2), "current_absence_streak": streak,
        "late_ratio": round(late / max(sum(attended), 1), 4),
        "courses_below_threshold": sum(1 for p in course_pcts if p < settings.attendance_threshold),
        "min_course_pct": round(min(course_pcts), 2), "sessions_so_far": n,
    }


def _should_store(db: Session, student_id: int, pred) -> bool:
    """Keep a history of predictions without writing a row on every dashboard view:
    store when the score/model changed or the last stored prediction is > 6 h old."""
    last = (db.query(RiskPrediction).filter_by(student_id=student_id)
            .order_by(RiskPrediction.created_at.desc()).first())
    if last is None or last.model_version != pred.model_version:
        return True
    return abs(last.risk_score - pred.risk_score) >= 0.01 or last.created_at < utcnow() - timedelta(hours=6)


def predict_risk(db: Session, student: User, persist: bool = True) -> dict:
    engine = get_risk_engine()
    pred = engine.predict(risk_features(db, student.id))
    if persist and pred.risk_score is not None and _should_store(db, student.id, pred):
        db.add(RiskPrediction(student_id=student.id, risk_score=pred.risk_score, risk_level=pred.risk_level,
                              features=pred.features, factors=pred.factors, model_version=pred.model_version))
    sp = student.student_profile
    return {
        "student_id": student.id, "full_name": student.full_name,
        "roll_no": sp.roll_no if sp else None,
        "risk_score": pred.risk_score, "risk_level": pred.risk_level, "factors": pred.factors,
        "features": pred.features, "model_version": pred.model_version,
        "training_data": pred.training_data, "is_mock": False,
    }


def course_summary(db: Session, course: Course) -> dict:
    sessions = db.query(ClassSession).filter_by(course_id=course.id).all()
    closed = [s for s in sessions if s.status == SessionStatus.closed]
    recs = (
        db.query(AttendanceRecord)
        .join(ClassSession, AttendanceRecord.session_id == ClassSession.id)
        .filter(ClassSession.course_id == course.id)
        .all()
    )
    att = sum(1 for r in recs if r.status in ATTENDED)
    open_s = next((s for s in sessions if s.status == SessionStatus.open), None)
    return {
        "sessions_held": len(closed),
        "attendance_pct": pct(att, len(recs)),
        "open_session_id": open_s.id if open_s else None,
    }
