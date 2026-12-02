from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..models import (
    ParentLink,
    PasswordReset,
    Role,
    StudentProfile,
    TeacherProfile,
    User,
    UserStatus,
    utcnow,
)
from ..schemas import (
    ChangePasswordIn,
    ForgotIn,
    LoginIn,
    ProfileUpdateIn,
    RefreshIn,
    RegisterIn,
    ResetIn,
    TokenOut,
    UserOut,
)
from ..security import (
    client_ip,
    create_access_token,
    create_refresh_token,
    decode_token,
    generate_otp,
    get_current_user,
    hash_password,
    refresh_is_valid,
    revoke_refresh,
    verify_password,
)
from ..services.common import audit, notify, send_otp_email

router = APIRouter(prefix="/api/auth", tags=["auth"])
settings = get_settings()


def create_user_from_payload(db: Session, data, status_: UserStatus) -> User:
    """Shared by self-registration and admin user creation."""
    email = data.email.lower()
    if db.query(User).filter_by(email=email).first():
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")
    user = User(email=email, password_hash=hash_password(data.password), full_name=data.full_name,
                phone=data.phone, role=Role(data.role), status=status_)
    db.add(user)
    db.flush()
    if data.role == "student":
        roll = data.roll_no.strip().upper()
        if db.query(StudentProfile).filter_by(roll_no=roll).first():
            raise HTTPException(status.HTTP_409_CONFLICT, "This roll number is already registered")
        db.add(StudentProfile(user_id=user.id, roll_no=roll, department=data.department.strip(),
                              year=data.year or 1, section=data.section))
    elif data.role == "teacher":
        if db.query(TeacherProfile).filter_by(employee_id=data.employee_id.strip()).first():
            raise HTTPException(status.HTTP_409_CONFLICT, "This employee ID is already registered")
        db.add(TeacherProfile(user_id=user.id, employee_id=data.employee_id.strip(), department=data.department.strip()))
    elif data.role == "parent":
        sp = db.query(StudentProfile).filter_by(roll_no=data.child_roll_no.strip().upper()).first()
        if not sp:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "No student found with that roll number")
        db.add(ParentLink(parent_id=user.id, student_id=sp.user_id, relation=data.relation or "guardian",
                          approved=status_ == UserStatus.active))
    return user


@router.post("/register", response_model=UserOut, status_code=201)
def register(data: RegisterIn, request: Request, db: Session = Depends(get_db)):
    # Students become active immediately; teachers and parents need admin approval.
    st = UserStatus.active if data.role == "student" else UserStatus.pending
    user = create_user_from_payload(db, data, st)
    audit(db, user.id, "user.register", "user", user.id, {"role": data.role}, client_ip(request))
    if st == UserStatus.pending:
        for admin in db.query(User).filter_by(role=Role.admin, status=UserStatus.active):
            notify(db, admin.id, "system", "New account awaiting approval",
                   f"{user.full_name} registered as {data.role}.", {"user_id": user.id})
    db.commit()
    db.refresh(user)
    return user


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, request: Request, db: Session = Depends(get_db)):
    user = db.query(User).filter_by(email=data.email.lower()).first()
    now = utcnow()
    if user and user.locked_until and user.locked_until > now:
        mins = int((user.locked_until - now).total_seconds() // 60) + 1
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS,
                            f"Too many failed attempts. Try again in {mins} minute(s).")
    if not user or not verify_password(data.password, user.password_hash):
        if user:
            user.failed_logins += 1
            if user.failed_logins >= settings.login_max_attempts:
                user.locked_until = now + timedelta(minutes=settings.login_lockout_minutes)
                user.failed_logins = 0
            audit(db, user.id, "auth.login_failed", "user", user.id, None, client_ip(request))
            db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    if data.role and data.role != user.role:
        raise HTTPException(status.HTTP_403_FORBIDDEN,
                            f"This account is registered as {user.role.value}. Please select the correct role.")
    if user.status == UserStatus.pending:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your account is awaiting administrator approval.")
    if user.status == UserStatus.disabled:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your account has been disabled. Contact the administrator.")
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = now
    access = create_access_token(user)
    refresh = create_refresh_token(db, user)
    audit(db, user.id, "auth.login", "user", user.id, None, client_ip(request))
    db.commit()
    db.refresh(user)
    return TokenOut(access_token=access, refresh_token=refresh, user=UserOut.model_validate(user))


@router.post("/refresh", response_model=TokenOut)
def refresh(data: RefreshIn, db: Session = Depends(get_db)):
    payload = decode_token(data.refresh_token, "refresh")
    if not refresh_is_valid(db, payload["jti"]):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired. Please log in again.")
    user = db.get(User, int(payload["sub"]))
    if not user or user.status != UserStatus.active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account not active")
    revoke_refresh(db, payload["jti"])  # rotation: each refresh token is single-use
    access = create_access_token(user)
    new_refresh = create_refresh_token(db, user)
    db.commit()
    return TokenOut(access_token=access, refresh_token=new_refresh, user=UserOut.model_validate(user))


@router.post("/logout", status_code=204)
def logout(data: RefreshIn, db: Session = Depends(get_db)):
    try:
        payload = decode_token(data.refresh_token, "refresh")
        revoke_refresh(db, payload["jti"])
        db.commit()
    except HTTPException:
        pass  # logging out with an invalid token is a no-op


@router.post("/forgot-password")
def forgot_password(data: ForgotIn, request: Request, db: Session = Depends(get_db)):
    """Always returns the same message so the endpoint cannot be used to probe emails."""
    resp = {"message": "If the email is registered, a 6-digit reset code has been sent."}
    user = db.query(User).filter_by(email=data.email.lower()).first()
    if user and user.status != UserStatus.disabled:
        otp = generate_otp()
        db.query(PasswordReset).filter_by(user_id=user.id, used=False).update({"used": True})
        db.add(PasswordReset(user_id=user.id, otp_hash=hash_password(otp),
                             expires_at=utcnow() + timedelta(minutes=settings.otp_minutes)))
        audit(db, user.id, "auth.forgot_password", "user", user.id, None, client_ip(request))
        db.commit()
        sent = send_otp_email(user.email, otp)
        if not sent and settings.dev_expose_otp and settings.environment != "production":
            resp["dev_otp"] = otp  # DEVELOPMENT ONLY — no mail server configured
    return resp


@router.post("/reset-password")
def reset_password(data: ResetIn, request: Request, db: Session = Depends(get_db)):
    user = db.query(User).filter_by(email=data.email.lower()).first()
    err = HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid or expired reset code")
    if not user:
        raise err
    pr = (db.query(PasswordReset).filter_by(user_id=user.id, used=False)
          .order_by(PasswordReset.created_at.desc()).first())
    if not pr or pr.expires_at < utcnow() or pr.attempts >= 5:
        raise err
    if not verify_password(data.otp, pr.otp_hash):
        pr.attempts += 1
        db.commit()
        raise err
    pr.used = True
    user.password_hash = hash_password(data.new_password)
    user.failed_logins = 0
    user.locked_until = None
    audit(db, user.id, "auth.reset_password", "user", user.id, None, client_ip(request))
    db.commit()
    return {"message": "Password updated. You can now log in."}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.patch("/me", response_model=UserOut)
def update_me(data: ProfileUpdateIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if data.full_name is not None:
        user.full_name = data.full_name.strip()
    if "phone" in data.model_fields_set:
        user.phone = data.phone
    audit(db, user.id, "user.update_profile", "user", user.id)
    db.commit()
    db.refresh(user)
    return user


@router.post("/change-password")
def change_password(data: ChangePasswordIn, request: Request, db: Session = Depends(get_db),
                    user: User = Depends(get_current_user)):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect")
    user.password_hash = hash_password(data.new_password)
    audit(db, user.id, "auth.change_password", "user", user.id, None, client_ip(request))
    db.commit()
    return {"message": "Password changed"}
