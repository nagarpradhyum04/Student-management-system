"""Cross-cutting helpers: audit logging, notifications, OTP delivery."""
import logging
import smtplib
from email.message import EmailMessage

from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import AuditLog, Notification, ParentLink

log = logging.getLogger("aira")
settings = get_settings()


def audit(db: Session, actor_id: int | None, action: str, entity: str | None = None,
          entity_id: int | None = None, details: dict | None = None, ip: str | None = None) -> None:
    db.add(AuditLog(actor_id=actor_id, action=action, entity=entity, entity_id=entity_id, details=details, ip=ip))


def notify(db: Session, user_id: int, type_: str, title: str, body: str, data: dict | None = None) -> None:
    """Create an in-app notification. (FCM push can be hooked in here — see docs.)"""
    db.add(Notification(user_id=user_id, type=type_, title=title, body=body, data=data))


def notify_student_and_parents(db: Session, student_id: int, type_: str, title: str, body: str,
                               data: dict | None = None, parent_title: str | None = None,
                               parent_body: str | None = None) -> None:
    notify(db, student_id, type_, title, body, data)
    links = db.query(ParentLink).filter_by(student_id=student_id, approved=True).all()
    for link in links:
        notify(db, link.parent_id, type_, parent_title or title, parent_body or body, data)


def send_otp_email(to: str, otp: str) -> bool:
    """Send OTP via SMTP if configured. Returns True if an email was sent."""
    if not settings.smtp_host:
        log.warning("SMTP not configured; password-reset OTP for %s not emailed", to)
        return False
    msg = EmailMessage()
    msg["Subject"] = "AIRA password reset code"
    msg["From"] = settings.smtp_from
    msg["To"] = to
    msg.set_content(f"Your AIRA password reset code is {otp}. It expires in {settings.otp_minutes} minutes.")
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as s:
            s.starttls()
            if settings.smtp_user:
                s.login(settings.smtp_user, settings.smtp_password or "")
            s.send_message(msg)
        return True
    except Exception:  # pragma: no cover - network dependent
        log.exception("Failed to send OTP email")
        return False
