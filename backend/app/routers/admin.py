from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import or_
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import (
    AttendanceRecord,
    AuditLog,
    ClassSession,
    Course,
    ParentLink,
    Role,
    StudentProfile,
    User,
    UserStatus,
    utcnow,
)
from ..schemas import AdminUserCreate, AdminUserUpdate, AuditOut, ParentLinkOut, UserOut
from ..security import client_ip, require_roles
from ..services.analytics import ATTENDED, pct, weekly_trend
from ..services.common import audit, notify
from .auth import create_user_from_payload

router = APIRouter(prefix="/api/admin", tags=["admin"])
admin_only = require_roles(Role.admin)


@router.get("/users", response_model=list[UserOut])
def list_users(role: Role | None = None, status: UserStatus | None = None, q: str | None = Query(None, max_length=80),
               limit: int = Query(100, le=500), offset: int = 0,
               db: Session = Depends(get_db), _=Depends(admin_only)):
    query = db.query(User).outerjoin(StudentProfile, StudentProfile.user_id == User.id)
    if role:
        query = query.filter(User.role == role)
    if status:
        query = query.filter(User.status == status)
    if q:
        like = f"%{q.lower()}%"
        query = query.filter(or_(User.full_name.ilike(like), User.email.ilike(like), StudentProfile.roll_no.ilike(like)))
    return query.order_by(User.created_at.desc()).offset(offset).limit(limit).all()


@router.get("/users/{user_id}", response_model=UserOut)
def get_user(user_id: int, db: Session = Depends(get_db), _=Depends(admin_only)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    return u


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(data: AdminUserCreate, request: Request, db: Session = Depends(get_db), admin=Depends(admin_only)):
    user = create_user_from_payload(db, data, UserStatus.active)
    audit(db, admin.id, "admin.create_user", "user", user.id, {"role": data.role}, client_ip(request))
    db.commit()
    db.refresh(user)
    return user


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, data: AdminUserUpdate, request: Request, db: Session = Depends(get_db),
                admin=Depends(admin_only)):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404, "User not found")
    if u.id == admin.id and data.status and data.status != UserStatus.active:
        raise HTTPException(400, "You cannot disable your own account")
    changes = data.model_dump(exclude_unset=True)
    if data.status and data.status != u.status:
        if data.status == UserStatus.active and u.status == UserStatus.pending:
            notify(db, u.id, "system", "Account approved", "Your AIRA account has been approved. You can now log in.")
            if u.role == Role.parent:  # approve the child link requested at registration
                db.query(ParentLink).filter_by(parent_id=u.id).update({"approved": True})
        u.status = data.status
    if data.full_name:
        u.full_name = data.full_name
    if "phone" in changes:
        u.phone = data.phone
    audit(db, admin.id, "admin.update_user", "user", u.id, {k: str(v) for k, v in changes.items()}, client_ip(request))
    db.commit()
    db.refresh(u)
    return u


@router.get("/parent-links", response_model=list[ParentLinkOut])
def parent_links(approved: bool | None = None, db: Session = Depends(get_db), _=Depends(admin_only)):
    q = db.query(ParentLink)
    if approved is not None:
        q = q.filter(ParentLink.approved == approved)
    out = []
    for link in q.order_by(ParentLink.created_at.desc()).all():
        s, p = db.get(User, link.student_id), db.get(User, link.parent_id)
        out.append(ParentLinkOut(id=link.id, parent_id=link.parent_id, student_id=link.student_id,
                                 relation=link.relation, approved=link.approved,
                                 student_name=s.full_name if s else None,
                                 student_roll_no=s.student_profile.roll_no if s and s.student_profile else None,
                                 parent_name=p.full_name if p else None))
    return out


@router.post("/parent-links/{link_id}/approve", response_model=ParentLinkOut)
def approve_link(link_id: int, request: Request, db: Session = Depends(get_db), admin=Depends(admin_only)):
    link = db.get(ParentLink, link_id)
    if not link:
        raise HTTPException(404, "Link not found")
    link.approved = True
    audit(db, admin.id, "admin.approve_parent_link", "parent_link", link.id, None, client_ip(request))
    db.commit()
    return ParentLinkOut(id=link.id, parent_id=link.parent_id, student_id=link.student_id,
                         relation=link.relation, approved=True)


@router.get("/audit-logs", response_model=list[AuditOut])
def audit_logs(action: str | None = Query(None, max_length=60), limit: int = Query(100, le=500), offset: int = 0,
               db: Session = Depends(get_db), _=Depends(admin_only)):
    q = db.query(AuditLog)
    if action:
        q = q.filter(AuditLog.action.ilike(f"%{action}%"))
    rows = q.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).offset(offset).limit(limit).all()
    return [AuditOut.model_validate(r).model_copy(update={"actor_name": r.actor.full_name if r.actor else None})
            for r in rows]


@router.get("/overview")
def overview(db: Session = Depends(get_db), _=Depends(admin_only)):
    counts = {r.value: db.query(User).filter_by(role=r, status=UserStatus.active).count() for r in Role}
    pending = db.query(User).filter_by(status=UserStatus.pending).count()
    since = utcnow() - timedelta(days=1)
    today_recs = (db.query(AttendanceRecord).join(ClassSession)
                  .filter(ClassSession.started_at >= since).all())
    all_recs = db.query(AttendanceRecord.status).all()
    method_counts: dict[str, int] = {}
    for (m,) in db.query(AttendanceRecord.method).all():
        method_counts[m.value] = method_counts.get(m.value, 0) + 1
    return {
        "users": counts,
        "pending_approvals": pending,
        "courses": db.query(Course).count(),
        "sessions_total": db.query(ClassSession).count(),
        "sessions_last_24h": db.query(ClassSession).filter(ClassSession.started_at >= since).count(),
        "attendance_pct_last_24h": pct(sum(1 for r in today_recs if r.status in ATTENDED), len(today_recs)),
        "attendance_pct_overall": pct(sum(1 for (s,) in all_recs if s in ATTENDED), len(all_recs)),
        "marking_methods": method_counts,
        "weekly_trend": weekly_trend(db),
    }
