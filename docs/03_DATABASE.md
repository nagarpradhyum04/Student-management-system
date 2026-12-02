# AIRA — Database Schema

* ORM: SQLAlchemy 2.0 (`backend/app/models.py`) — the single source of truth.
* Development: SQLite (`backend/aira.db`, foreign keys enforced with `PRAGMA foreign_keys=ON`).
* Production: PostgreSQL — set `DATABASE_URL=postgresql+psycopg2://user:pass@host:5432/aira`
  (driver `psycopg2-binary` is in `requirements.txt`). Tables are created on startup (`init_db()`);
  for schema evolution in production, add Alembic migrations.

## Entity-relationship diagram

```mermaid
erDiagram
    users ||--o| student_profiles : "has (student)"
    users ||--o| teacher_profiles : "has (teacher)"
    users ||--o{ parent_links : "parent_id"
    users ||--o{ parent_links : "student_id"
    users ||--o{ courses : "teaches (teacher_id)"
    courses ||--o{ enrollments : ""
    users ||--o{ enrollments : "student_id"
    courses ||--o{ class_sessions : ""
    class_sessions ||--o{ attendance_records : ""
    users ||--o{ attendance_records : "student_id / marked_by"
    users ||--o{ face_embeddings : "student_id"
    users ||--o{ leave_requests : "student_id / reviewed_by"
    courses ||--o{ leave_requests : "optional course"
    users ||--o{ notifications : "user_id"
    users ||--o{ risk_predictions : "student_id"
    users ||--o{ refresh_tokens : ""
    users ||--o{ password_resets : ""
    users ||--o{ audit_logs : "actor_id"
```

## Tables

| Table | Purpose | Key columns & constraints |
|---|---|---|
| `users` | All accounts | `email` UNIQUE, `password_hash` (bcrypt, cost 12), `role` ∈ {admin, teacher, student, parent}, `status` ∈ {pending, active, disabled}, `failed_logins`, `locked_until`, `last_login_at` |
| `student_profiles` | Student data (1-1 with user) | PK/FK `user_id` → users (CASCADE), `roll_no` UNIQUE, `department`, `year`, `section`, `face_consent` |
| `teacher_profiles` | Teacher data (1-1) | PK/FK `user_id`, `employee_id` UNIQUE, `department` |
| `parent_links` | Parent ↔ student relationship | `parent_id`, `student_id` (UNIQUE pair), `relation`, `approved` (admin-controlled) |
| `courses` | Subjects / classes | `code` UNIQUE, `name`, `department`, `semester`, `teacher_id` → users (SET NULL), `schedule`, `room` |
| `enrollments` | Student ↔ course | UNIQUE(`course_id`, `student_id`), both CASCADE |
| `class_sessions` | One lecture | `course_id`, `teacher_id`, `status` ∈ {open, closed}, `started_at`, `ended_at`, `checkin_code` (6 digits, only while open), `code_expires_at`, optional geofence `latitude`, `longitude`, `radius_m` |
| `attendance_records` | One mark per student per session | UNIQUE(`session_id`, `student_id`), `status` ∈ {present, late, absent, excused}, `method` ∈ {face_group, face_self, manual, auto_absent, leave}, `confidence` (cosine similarity for AI marks), `marked_by`, `marked_at`, `note` |
| `face_embeddings` | SFace 128-d vectors (float32 bytes) — **no images stored** | `student_id`, `vector` BLOB (512 bytes), `detection_score`, `model_version` |
| `leave_requests` | Leave workflow | `student_id`, optional `course_id`, `from_date`, `to_date`, `reason`, `status` ∈ {pending, approved, rejected}, `reviewed_by`, `reviewed_at`, `review_note` |
| `notifications` | In-app notifications | `user_id`, `type` ∈ {absence, low_attendance, leave, notice, system, risk}, `title`, `body`, `data` JSON, `is_read` |
| `risk_predictions` | History of ML predictions | `student_id`, `risk_score`, `risk_level`, `features` JSON, `factors` JSON, `model_version` (stored when the score changes or ≥ 6 h since last) |
| `refresh_tokens` | Refresh-token rotation / revocation | `jti` UNIQUE, `user_id`, `expires_at`, `revoked` |
| `password_resets` | OTP reset | `user_id`, `otp_hash` (bcrypt), `expires_at` (10 min), `attempts` (max 5), `used` |
| `audit_logs` | Security & data-change log | `actor_id`, `action` (e.g. `auth.login_failed`, `attendance.checkin_face_fail`, `session.close`), `entity`, `entity_id`, `details` JSON, `ip`, `created_at` |

## Derived values (not stored)

* **Attendance %** = (present + late + excused) / recorded sessions — computed in `services/analytics.py`.
* **Eligibility** = attendance % ≥ `ATTENDANCE_THRESHOLD` (default 75).
* **"Can miss"** = how many more sessions a student may miss while staying ≥ threshold.
* **Risk features** (8 values) — computed from the student's chronological records (see `04_AI_ML.md`).

## Data-protection measures

* Passwords and OTPs are only stored as bcrypt hashes.
* Face data is stored as embeddings, never as photos; students can delete it (`DELETE /api/face`).
* Cascading deletes remove dependent rows when a user or course is deleted.
* Every security-relevant event is written to `audit_logs`.
