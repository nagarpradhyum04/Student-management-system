"""Student self-service, parent views, face enrolment and risk endpoints."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..ml.face_engine import MODEL_VERSION, FaceError, decode_image, get_face_engine, to_bytes
from ..models import Course, Enrollment, FaceEmbedding, ParentLink, Role, User
from ..schemas import FaceEnrollIn
from ..security import client_ip, get_current_user, require_roles
from ..services.analytics import predict_risk, student_history, student_summary, weekly_trend
from ..services.common import audit

router = APIRouter(prefix="/api", tags=["students"])
settings = get_settings()
student_only = require_roles(Role.student)


def can_view_student(db: Session, viewer: User, student_id: int) -> User:
    st = db.get(User, student_id)
    if not st or st.role != Role.student:
        raise HTTPException(404, "Student not found")
    if viewer.role == Role.admin or viewer.id == student_id:
        return st
    if viewer.role == Role.parent and db.query(ParentLink).filter_by(
            parent_id=viewer.id, student_id=student_id, approved=True).first():
        return st
    if viewer.role == Role.teacher and (db.query(Enrollment).join(Course)
                                        .filter(Enrollment.student_id == student_id, Course.teacher_id == viewer.id)
                                        .first()):
        return st
    raise HTTPException(403, "You do not have access to this student")


# ------------------------------------------------------------------ student self
@router.get("/me/attendance/summary")
def my_summary(db: Session = Depends(get_db), user: User = Depends(student_only)):
    return student_summary(db, user.id)


@router.get("/me/attendance/history")
def my_history(course_id: int | None = None, limit: int = Query(100, le=500),
               db: Session = Depends(get_db), user: User = Depends(student_only)):
    return student_history(db, user.id, course_id, limit)


@router.get("/me/attendance/trend")
def my_trend(db: Session = Depends(get_db), user: User = Depends(student_only)):
    return weekly_trend(db, student_id=user.id)


@router.get("/me/risk")
def my_risk(db: Session = Depends(get_db), user: User = Depends(student_only)):
    out = predict_risk(db, user)
    db.commit()
    return out


# ------------------------------------------------------------------ any authorised viewer
@router.get("/students/{student_id}/summary")
def student_summary_ep(student_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    st = can_view_student(db, user, student_id)
    return {"student": {"id": st.id, "full_name": st.full_name,
                        "roll_no": st.student_profile.roll_no if st.student_profile else None,
                        "department": st.student_profile.department if st.student_profile else None},
            **student_summary(db, student_id), "trend": weekly_trend(db, student_id=student_id),
            "recent": student_history(db, student_id, limit=15)}


@router.get("/students/{student_id}/risk")
def student_risk(student_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    st = can_view_student(db, user, student_id)
    out = predict_risk(db, st)
    db.commit()
    return out


# ------------------------------------------------------------------ parent
@router.get("/parent/children")
def my_children(db: Session = Depends(get_db), user: User = Depends(require_roles(Role.parent))):
    out = []
    for link in db.query(ParentLink).filter_by(parent_id=user.id).all():
        st = db.get(User, link.student_id)
        item = {"student_id": st.id, "full_name": st.full_name, "relation": link.relation,
                "approved": link.approved,
                "roll_no": st.student_profile.roll_no if st.student_profile else None,
                "department": st.student_profile.department if st.student_profile else None}
        if link.approved:
            s = student_summary(db, st.id)
            item.update(overall_pct=s["overall_pct"], eligible=s["eligible"], total_sessions=s["total_sessions"])
            r = predict_risk(db, st, persist=False)
            item.update(risk_level=r["risk_level"], risk_score=r["risk_score"])
        out.append(item)
    return out


# ------------------------------------------------------------------ teacher: at-risk students
@router.get("/teacher/at-risk")
def at_risk(course_id: int | None = None, db: Session = Depends(get_db),
            user: User = Depends(require_roles(Role.teacher, Role.admin))):
    q = db.query(User).join(Enrollment, Enrollment.student_id == User.id).join(Course)
    if user.role == Role.teacher:
        q = q.filter(Course.teacher_id == user.id)
    if course_id:
        q = q.filter(Course.id == course_id)
    students = q.distinct().all()
    preds = [predict_risk(db, s) for s in students]
    db.commit()
    order = {"high": 0, "medium": 1, "low": 2, "insufficient_data": 3}
    preds.sort(key=lambda p: (order[p["risk_level"]], -(p["risk_score"] or 0)))
    return preds


# ------------------------------------------------------------------ face enrolment
@router.get("/face/status")
def face_status(db: Session = Depends(get_db), user: User = Depends(student_only)):
    n = db.query(FaceEmbedding).filter_by(student_id=user.id).count()
    return {"enrolled": n > 0, "samples": n, "max_samples": settings.max_face_samples,
            "consent": bool(user.student_profile and user.student_profile.face_consent),
            "engine": get_face_engine().info()}


@router.post("/face/enroll")
def face_enroll(data: FaceEnrollIn, request: Request, db: Session = Depends(get_db),
                user: User = Depends(student_only)):
    engine = get_face_engine()
    if not engine.available:
        raise HTTPException(503, f"Face recognition model unavailable: {engine.error}")
    existing = db.query(FaceEmbedding).filter_by(student_id=user.id).count()
    if existing + len(data.images_base64) > settings.max_face_samples:
        raise HTTPException(422, f"At most {settings.max_face_samples} face samples allowed. Reset first.")
    faces = []
    for i, b64 in enumerate(data.images_base64, 1):
        try:
            faces.append(engine.enrollment_embedding(decode_image(b64, settings.max_image_bytes)))
        except FaceError as e:
            raise HTTPException(422, f"Photo {i}: {e}")
    # all samples must be the same person (guards against enrolling someone else)
    from ..ml.face_engine import cosine
    for f in faces[1:]:
        if cosine(faces[0].embedding, f.embedding) < settings.face_match_threshold:
            raise HTTPException(422, "The photos do not appear to show the same person")
    # Duplicate-identity check: the face must not already be enrolled for another student
    for fe in db.query(FaceEmbedding).filter(FaceEmbedding.student_id != user.id).all():
        from ..ml.face_engine import from_bytes
        if cosine(faces[0].embedding, from_bytes(fe.vector)) >= settings.face_verify_threshold + 0.1:
            audit(db, user.id, "face.enroll_duplicate", "user", user.id, {"other": fe.student_id}, client_ip(request))
            db.commit()
            raise HTTPException(409, "This face is already enrolled for another student. Contact your administrator.")
    for f in faces:
        db.add(FaceEmbedding(student_id=user.id, vector=to_bytes(f.embedding), detection_score=f.score,
                             model_version=MODEL_VERSION))
    user.student_profile.face_consent = True
    audit(db, user.id, "face.enroll", "user", user.id, {"samples": len(faces)}, client_ip(request))
    db.commit()
    return {"enrolled": True, "samples": existing + len(faces),
            "detection_scores": [round(f.score, 3) for f in faces], "model_version": MODEL_VERSION}


@router.delete("/face")
def face_delete(request: Request, db: Session = Depends(get_db), user: User = Depends(student_only)):
    n = db.query(FaceEmbedding).filter_by(student_id=user.id).delete()
    user.student_profile.face_consent = False
    audit(db, user.id, "face.delete", "user", user.id, {"samples": n}, client_ip(request))
    db.commit()
    return {"deleted": n}
