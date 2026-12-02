"""Password hashing, JWT handling and role-based authorization dependencies."""
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .config import get_settings
from .database import get_db
from .models import RefreshToken, Role, User, UserStatus, utcnow

settings = get_settings()
bearer = HTTPBearer(auto_error=False)


# ---------------------------------------------------------------- passwords
def hash_password(raw: str) -> str:
    return bcrypt.hashpw(raw.encode()[:72], bcrypt.gensalt(rounds=12)).decode()


def verify_password(raw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(raw.encode()[:72], hashed.encode())
    except ValueError:
        return False


def generate_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


# ---------------------------------------------------------------- tokens
def create_access_token(user: User) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "role": user.role.value,
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)


def create_refresh_token(db: Session, user: User) -> str:
    jti = uuid.uuid4().hex
    now = datetime.now(timezone.utc)
    exp = now + timedelta(days=settings.refresh_token_days)
    db.add(RefreshToken(jti=jti, user_id=user.id, expires_at=exp.replace(tzinfo=None)))
    payload = {"sub": str(user.id), "type": "refresh", "jti": jti, "iat": now, "exp": exp}
    return jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)


def decode_token(token: str, expected_type: str) -> dict:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.jwt_algorithm])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")
    if payload.get("type") != expected_type:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong token type")
    return payload


def revoke_refresh(db: Session, jti: str) -> None:
    rt = db.query(RefreshToken).filter_by(jti=jti).first()
    if rt:
        rt.revoked = True


def refresh_is_valid(db: Session, jti: str) -> bool:
    rt = db.query(RefreshToken).filter_by(jti=jti).first()
    return bool(rt and not rt.revoked and rt.expires_at > utcnow())


# ---------------------------------------------------------------- dependencies
def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer), db: Session = Depends(get_db)
) -> User:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    payload = decode_token(creds.credentials, "access")
    user = db.get(User, int(payload["sub"]))
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found")
    if user.status != UserStatus.active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"Account is {user.status.value}")
    return user


def require_roles(*roles: Role):
    """Dependency factory: allow only the given roles."""

    def checker(user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission for this action")
        return user

    return checker


def client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None
