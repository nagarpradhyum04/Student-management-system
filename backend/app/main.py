import logging
import os
import time
from collections import defaultdict, deque
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import get_settings
from .database import SessionLocal, init_db
from .ml.face_engine import get_face_engine
from .ml.risk_engine import get_risk_engine
from .routers import admin, attendance, auth, courses, misc, students

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("aira")
settings = get_settings()



@asynccontextmanager
async def lifespan(_app):
    init_db()
    get_face_engine()
    get_risk_engine()
    _bootstrap_admin()
    yield


app = FastAPI(title=settings.app_name, version="1.0.0", lifespan=lifespan,
              description="Backend for the AIRA AI-powered smart attendance & student monitoring system (SIH PS25216).")
app.add_middleware(CORSMiddleware, allow_origins=[o.strip() for o in settings.cors_origins.split(",")],
                   allow_methods=["*"], allow_headers=["*"])

# ---------------------------------------------------------------- rate limiting (auth endpoints)
_hits: dict[str, deque] = defaultdict(deque)
AUTH_LIMIT, WINDOW = 30, 60.0


@app.middleware("http")
async def rate_limit_auth(request: Request, call_next):
    if request.url.path.startswith("/api/auth/") and request.method == "POST" and settings.environment != "test":
        key = request.client.host if request.client else "?"
        now = time.monotonic()
        q = _hits[key]
        while q and now - q[0] > WINDOW:
            q.popleft()
        if len(q) >= AUTH_LIMIT:
            return JSONResponse({"detail": "Too many requests. Please wait a minute."}, status_code=429)
        q.append(now)
    return await call_next(request)


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    errors = []
    for e in exc.errors():
        field = ".".join(str(p) for p in e.get("loc", []) if p not in ("body", "query", "path"))
        msg = str(e.get("msg", "Invalid value")).removeprefix("Value error, ")
        errors.append({"field": field, "message": msg})
    first = errors[0] if errors else {"field": "", "message": "Invalid request"}
    detail = first["message"] if not first["field"] or first["field"] in first["message"].lower() \
        else f"{first['field'].replace('_', ' ').capitalize()}: {first['message']}"
    return JSONResponse({"detail": detail, "errors": errors}, status_code=422)


@app.exception_handler(Exception)
async def unhandled(_: Request, exc: Exception):
    log.exception("Unhandled error: %s", exc)
    return JSONResponse({"detail": "Internal server error"}, status_code=500)


for r in (auth.router, admin.router, courses.router, attendance.router, students.router, misc.router):
    app.include_router(r)


def _bootstrap_admin():
    """Create the first admin from ADMIN_EMAIL / ADMIN_PASSWORD if no admin exists."""
    email, pw = os.getenv("ADMIN_EMAIL"), os.getenv("ADMIN_PASSWORD")
    if not (email and pw):
        return
    from .models import Role, User, UserStatus
    from .security import hash_password

    db = SessionLocal()
    try:
        if not db.query(User).filter_by(role=Role.admin).first():
            db.add(User(email=email.lower(), password_hash=hash_password(pw), full_name="Administrator",
                        role=Role.admin, status=UserStatus.active))
            db.commit()
            log.info("Bootstrap admin created: %s", email)
    finally:
        db.close()


@app.get("/api/health", tags=["system"])
def health():
    return {"status": "ok", "service": settings.app_name, "version": app.version,
            "face_model": get_face_engine().available, "risk_model": get_risk_engine().model is not None}
