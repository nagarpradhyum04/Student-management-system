<<<<<<< HEAD
# AIRA — AI-Powered Smart Attendance & Student Monitoring System

**SIH Problem Statement PS25216 · Minor Project**

AIRA replaces roll-call with AI: a teacher photographs the class and a face-recognition model
identifies every enrolled student; students can self check-in with a short-lived code plus a selfie
verified against their enrolled face (optionally geofenced); an ML model flags students at risk of
falling below the 75 % attendance requirement so teachers and parents can intervene early.

| | |
|---|---|
| **Mobile app** | React Native (Expo SDK 54, TypeScript) — Android-first, 4 role-based experiences, ~35 screens |
| **Backend** | FastAPI · SQLAlchemy 2 · JWT (rotating refresh tokens) · bcrypt · RBAC · audit log |
| **AI/ML** | YuNet + SFace (OpenCV Zoo, ONNX) face detection/recognition · scikit-learn gradient-boosting risk model with explanations |
| **Database** | SQLite (dev) / PostgreSQL (prod), 15 tables |
| **Tests** | 37 backend tests (pytest) · 39-step UI end-to-end suite (Playwright, real backend + real face photos) |

<p align="center">
  <img src="docs/screenshots/08_student_dashboard.png" width="200" alt="Student dashboard" />
  <img src="docs/screenshots/17_ai_class_scan.png" width="200" alt="AI class photo recognition" />
  <img src="docs/screenshots/16_live_session.png" width="200" alt="Live session" />
  <img src="docs/screenshots/30_admin_overview.png" width="200" alt="Admin overview" />
</p>

## Features by role

| Student | Teacher | Parent | Administrator |
|---|---|---|---|
| Attendance dashboard & eligibility | Start session → 6-digit code (+ optional geofence) | Children overview (attendance, eligibility, risk) | Institution overview & charts |
| Subject-wise stats, history, weekly trend | **AI class-photo attendance** with review/confirm | Child detail with AI insight | Approve teachers/parents, manage users |
| **Selfie check-in** (code + face verification + GPS) | Manual marking, "all present", end session | Absence & low-attendance alerts | Courses, teacher assignment, enrolment |
| Face enrolment with consent; delete face data | **AI at-risk students** with contributing factors | | Audit log (logins, failed face checks…) |
| AI risk insight with provenance | Leave approvals, course notices, analytics | | AI model status & retraining |
| Leave requests, notifications, profile | Defaulter lists, attendance distribution | | |

Common: splash, onboarding, role selection, login, registration (with admin approval for teachers &
parents), forgot password (OTP), profile, edit profile, change password, notifications, settings
(server address, live/mock data source, notification preferences).

## Quick start

```bash
# backend
cd backend && python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt && python scripts/download_models.py
python seed.py --reset && uvicorn app.main:app --host 0.0.0.0 --port 8000

# mobile (new terminal)
cd mobile && npm install && npx expo start          # or: npx expo start --web
```

Log in as `priya.sharma@aira.edu` / `Demo@1234` (teacher) — more demo accounts and full instructions in
[docs/05_SETUP_AND_INTEGRATION.md](docs/05_SETUP_AND_INTEGRATION.md). Build an APK with
`mobile/scripts/build-apk.sh`.

## Documentation

| Document | Contents |
|---|---|
| [01 Project understanding & plan](docs/01_PROJECT_UNDERSTANDING.md) | Problem, actors, functional/non-functional requirements, assumptions, architecture, screen plan |
| [02 API](docs/02_API.md) | Auth, errors, role matrix, key flows, all 57 endpoints ([openapi.json](docs/openapi.json)) |
| [03 Database](docs/03_DATABASE.md) | ER diagram, tables, constraints, data protection |
| [04 AI/ML](docs/04_AI_ML.md) | Face pipeline, measured results, risk model, training-data disclosure, how to swap models |
| [05 Setup & integration](docs/05_SETUP_AND_INTEGRATION.md) | Run, build APK, connect to an existing backend / ML model, production checklist |
| [06 Testing report](docs/06_TESTING_REPORT.md) | What was tested, results, bugs found & fixed, known limitations |
| [Screenshots](docs/SCREENSHOTS.md) | 37 screens captured by the E2E suite |

## Repository layout

```
AIRA/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app, error handling, rate limiting, lifespan
│   │   ├── config.py            # settings (env / .env)
│   │   ├── database.py, models.py, schemas.py, security.py
│   │   ├── routers/             # auth, admin, courses, attendance, students, misc
│   │   ├── services/            # analytics (stats + ML features), common (audit, notify, OTP mail)
│   │   └── ml/                  # face_engine.py (YuNet+SFace), risk_engine.py (GBC)
│   ├── ml_models/               # downloaded ONNX models + trained risk model (git-ignored)
│   ├── scripts/download_models.py
│   ├── seed.py                  # optional demo data
│   └── tests/                   # pytest: auth, rbac, attendance, ml
├── mobile/
│   ├── App.tsx
│   ├── src/
│   │   ├── api/                 # contract.ts (interface), live.ts, mock.ts, http.ts, types.ts
│   │   ├── components/          # ui.tsx (design system), charts.tsx, RiskCard, Logo
│   │   ├── context/             # AppContext (settings + auth + session), Toast
│   │   ├── navigation/          # role-based stacks & tabs
│   │   ├── screens/             # auth, common, student, teacher, admin(+parent)
│   │   ├── hooks/, storage/, theme/, utils/
│   ├── e2e/run-e2e.cjs          # Playwright end-to-end suite + results.json
│   └── scripts/build-apk.sh
└── docs/
```
=======
# Student-management-system
>>>>>>> 88b3bad881d846dd5c3d8297029b8d1fd391acb6
