"""Pydantic request/response schemas (input validation lives here)."""
import re
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from .models import AttendanceStatus, LeaveStatus, Role, UserStatus

PHONE_RE = re.compile(r"^\+?[0-9]{7,15}$")


def _password_policy(v: str) -> str:
    if len(v) < 8 or not re.search(r"[A-Za-z]", v) or not re.search(r"\d", v):
        raise ValueError("Password must be at least 8 characters and contain letters and numbers")
    return v


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ------------------------------------------------------------------ auth
class RegisterIn(BaseModel):
    role: Literal["student", "teacher", "parent"]
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str
    phone: str | None = None
    # student
    roll_no: str | None = Field(default=None, max_length=40)
    department: str | None = Field(default=None, max_length=80)
    year: int | None = Field(default=None, ge=1, le=6)
    section: str | None = Field(default=None, max_length=10)
    # teacher
    employee_id: str | None = Field(default=None, max_length=40)
    # parent
    child_roll_no: str | None = Field(default=None, max_length=40)
    relation: str | None = Field(default="guardian", max_length=30)

    _pw = field_validator("password")(_password_policy)

    @field_validator("full_name")
    @classmethod
    def _name(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 2:
            raise ValueError("Name is too short")
        return v

    @field_validator("phone")
    @classmethod
    def _phone(cls, v: str | None) -> str | None:
        if v in (None, ""):
            return None
        v = v.replace(" ", "")
        if not PHONE_RE.match(v):
            raise ValueError("Invalid phone number")
        return v

    @model_validator(mode="after")
    def _role_fields(self):
        if self.role == "student" and not (self.roll_no and self.department):
            raise ValueError("Roll number and department are required for students")
        if self.role == "teacher" and not (self.employee_id and self.department):
            raise ValueError("Employee ID and department are required for teachers")
        if self.role == "parent" and not self.child_roll_no:
            raise ValueError("Child's roll number is required for parents")
        return self


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    role: Role | None = None  # role picked on Role Selection screen (optional check)


class RefreshIn(BaseModel):
    refresh_token: str


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    email: EmailStr
    otp: str = Field(pattern=r"^\d{6}$")
    new_password: str
    _pw = field_validator("new_password")(_password_policy)


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str
    _pw = field_validator("new_password")(_password_policy)


class StudentProfileOut(ORM):
    roll_no: str
    department: str
    year: int
    section: str | None
    face_consent: bool


class TeacherProfileOut(ORM):
    employee_id: str
    department: str


class UserOut(ORM):
    id: int
    email: str
    full_name: str
    phone: str | None
    role: Role
    status: UserStatus
    created_at: datetime
    last_login_at: datetime | None = None
    student_profile: StudentProfileOut | None = None
    teacher_profile: TeacherProfileOut | None = None


class TokenOut(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserOut


class ProfileUpdateIn(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None

    @field_validator("phone")
    @classmethod
    def _phone(cls, v):
        if v in (None, ""):
            return None
        v = v.replace(" ", "")
        if not PHONE_RE.match(v):
            raise ValueError("Invalid phone number")
        return v


# ------------------------------------------------------------------ admin users
class AdminUserCreate(RegisterIn):
    role: Literal["student", "teacher", "parent", "admin"]  # type: ignore[assignment]

    @model_validator(mode="after")
    def _role_fields(self):
        if self.role == "admin":
            return self
        return RegisterIn._role_fields(self)


class AdminUserUpdate(BaseModel):
    status: UserStatus | None = None
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    phone: str | None = None


class ParentLinkOut(ORM):
    id: int
    parent_id: int
    student_id: int
    relation: str
    approved: bool
    student_name: str | None = None
    student_roll_no: str | None = None
    parent_name: str | None = None


# ------------------------------------------------------------------ courses
class CourseIn(BaseModel):
    code: str = Field(min_length=2, max_length=20, pattern=r"^[A-Za-z0-9\-_ ]+$")
    name: str = Field(min_length=2, max_length=120)
    department: str = Field(min_length=2, max_length=80)
    semester: int = Field(default=1, ge=1, le=12)
    teacher_id: int | None = None
    schedule: str | None = Field(default=None, max_length=120)
    room: str | None = Field(default=None, max_length=40)


class CourseUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    department: str | None = Field(default=None, min_length=2, max_length=80)
    semester: int | None = Field(default=None, ge=1, le=12)
    teacher_id: int | None = None
    schedule: str | None = Field(default=None, max_length=120)
    room: str | None = Field(default=None, max_length=40)


class CourseOut(ORM):
    id: int
    code: str
    name: str
    department: str
    semester: int
    teacher_id: int | None
    teacher_name: str | None = None
    schedule: str | None
    room: str | None
    student_count: int = 0
    attendance_pct: float | None = None
    sessions_held: int = 0
    open_session_id: int | None = None


class EnrollIn(BaseModel):
    student_ids: list[int] = Field(default_factory=list, max_length=500)
    roll_nos: list[str] = Field(default_factory=list, max_length=500)


# ------------------------------------------------------------------ sessions & attendance
class SessionStartIn(BaseModel):
    course_id: int
    topic: str | None = Field(default=None, max_length=200)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    radius_m: float | None = Field(default=None, gt=10, le=2000)


class RecordOut(BaseModel):
    student_id: int
    full_name: str
    roll_no: str | None
    status: AttendanceStatus | None
    method: str | None
    confidence: float | None
    marked_at: datetime | None
    has_face: bool = False


class SessionOut(BaseModel):
    id: int
    course_id: int
    course_code: str
    course_name: str
    topic: str | None
    status: str
    started_at: datetime
    ended_at: datetime | None
    checkin_code: str | None = None
    code_expires_at: datetime | None = None
    geofenced: bool = False
    present: int = 0
    late: int = 0
    absent: int = 0
    excused: int = 0
    total: int = 0


class SessionDetailOut(SessionOut):
    records: list[RecordOut]


class MarkIn(BaseModel):
    student_id: int
    status: AttendanceStatus
    note: str | None = Field(default=None, max_length=200)


class BulkMarkIn(BaseModel):
    marks: list[MarkIn] = Field(min_length=1, max_length=500)


class ImageIn(BaseModel):
    image_base64: str = Field(min_length=100)


class GroupConfirmIn(BaseModel):
    matches: list[dict] = Field(min_length=1, max_length=300)  # [{student_id, confidence}]


class CheckInIn(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")
    image_base64: str = Field(min_length=100)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)


class FaceEnrollIn(BaseModel):
    images_base64: list[str] = Field(min_length=1, max_length=5)
    consent: bool

    @field_validator("consent")
    @classmethod
    def _consent(cls, v):
        if not v:
            raise ValueError("Explicit consent is required to enrol face data")
        return v


# ------------------------------------------------------------------ leave
class LeaveIn(BaseModel):
    course_id: int | None = None
    from_date: date
    to_date: date
    reason: str = Field(min_length=5, max_length=1000)

    @model_validator(mode="after")
    def _dates(self):
        if self.to_date < self.from_date:
            raise ValueError("End date must be on or after start date")
        if (self.to_date - self.from_date).days > 60:
            raise ValueError("Leave cannot exceed 60 days")
        return self


class LeaveReviewIn(BaseModel):
    status: Literal["approved", "rejected"]
    note: str | None = Field(default=None, max_length=200)


class LeaveOut(BaseModel):
    id: int
    student_id: int
    student_name: str
    roll_no: str | None
    course_id: int | None
    course_code: str | None
    from_date: date
    to_date: date
    reason: str
    status: LeaveStatus
    review_note: str | None
    created_at: datetime
    reviewed_at: datetime | None


# ------------------------------------------------------------------ notifications
class NotificationOut(ORM):
    id: int
    type: str
    title: str
    body: str
    data: dict | None
    is_read: bool
    created_at: datetime


class NoticeIn(BaseModel):
    course_id: int
    title: str = Field(min_length=3, max_length=160)
    body: str = Field(min_length=3, max_length=2000)
    include_parents: bool = False


class AuditOut(ORM):
    id: int
    actor_id: int | None
    actor_name: str | None = None
    action: str
    entity: str | None
    entity_id: int | None
    details: dict | None
    ip: str | None
    created_at: datetime
