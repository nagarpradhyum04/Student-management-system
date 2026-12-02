# AIRA — Project Understanding & Application Plan

**Project:** AI-Powered Smart Attendance and Student Monitoring System
**Problem statement:** SIH PS25216 (Minor Project)
**App name:** AIRA (AI Recognition & Attendance)

---

## 1. Source material and assumptions

When work started, the repository `nagarpradhyum04/AIRA` was **empty** (no commits,
no branches) and no project documents were found in the connected Google Drive.
The analysis below is therefore derived from the problem-statement title and the
brief. Every assumption is listed in §8 so that the team can correct it against the
official PS25216 text.

## 2. Problem summary

Manual roll-call attendance in colleges and schools:

* wastes 5–10 minutes of every lecture,
* is easy to manipulate (proxy attendance: one student answers for another),
* is stored on paper or spreadsheets, so analysis is late or never done,
* gives parents and mentors no timely signal that a student is disengaging,
* makes the 75 % attendance-eligibility rule hard to enforce until it is too late.

## 3. Proposed solution

A mobile-first system in which:

1. **Teachers** open a class session and take attendance by
   * photographing the class: an AI face-recognition model identifies every
     enrolled student in the photo, and the teacher confirms;
   * letting students **self check-in** with a short-lived session code **plus**
     a selfie that is verified against the student's enrolled face (anti-proxy),
     optionally restricted to a geofence around the classroom;
   * manual override for edge cases (no camera, poor light, new student).
2. **Students** see their attendance per course, their eligibility status,
   an AI risk insight, and can apply for leave.
3. **Parents** are notified about absences and low attendance and can monitor
   linked children.
4. **Administrators** manage users, approvals, courses and enrolments, read
   the audit log, and monitor/retrain the ML models.
5. An **AI risk model** predicts which students are at risk of falling below the
   attendance threshold / disengaging, with an explanation of contributing
   factors, so teachers can intervene early.

## 4. Actors

| Actor | Description | Key goals |
|---|---|---|
| Student | Enrolled learner | Check in, see attendance & eligibility, leave requests, enrol face |
| Teacher (Faculty) | Owns one or more courses | Run sessions, AI attendance, review at-risk students, approve leave, notify |
| Parent / Guardian | Linked to one or more students | Absence alerts, child attendance overview |
| Administrator | Institution staff | Users/approvals, courses, enrolments, audit, ML model status |
| System (AI services) | Face engine, risk engine | Recognise faces, verify identity, predict risk |

## 5. Functional requirements

| ID | Requirement |
|---|---|
| FR-01 | Users register (student / teacher / parent) and log in with email + password. |
| FR-02 | Teacher and parent accounts require admin approval before first login. Admin accounts cannot self-register. |
| FR-03 | Password reset via one-time code (OTP) with expiry. |
| FR-04 | Role-based access: each API and screen enforces role permissions server-side. |
| FR-05 | Admin manages users (create, approve, disable), courses, teacher assignment and enrolment. |
| FR-06 | Student enrols their face (explicit consent, 1–5 photos); can delete face data. |
| FR-07 | Teacher starts a session for a course; a 6-digit code with expiry is generated (optional geofence). |
| FR-08 | Teacher uploads a class photo; system detects faces, matches them to enrolled students of that course and returns candidates with confidence for confirmation. |
| FR-09 | Student self check-in: valid code + selfie face verification (+ location if geofenced). |
| FR-10 | Teacher can manually mark/override present, late, absent, excused. |
| FR-11 | Closing a session marks remaining students absent and notifies students and linked parents. |
| FR-12 | Attendance analytics: per student, per course, trend, defaulter list (< 75 %). |
| FR-13 | AI risk prediction per student with risk level and contributing factors. |
| FR-14 | Leave requests: student submits, course teacher approves/rejects; approved leave marks matching absences as excused. |
| FR-15 | In-app notifications (absence, low attendance, leave decisions, teacher notices) with read state. |
| FR-16 | Audit log of security-relevant and data-changing actions. |
| FR-17 | Profile view/edit and password change for every user. |
| FR-18 | Configurable server URL and a clearly-labelled mock mode in the app. |

## 6. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-01 Security | bcrypt password hashing, short-lived JWT access tokens + rotating refresh tokens, server-side RBAC, input validation, rate-limited login, no secrets in the app bundle, tokens in Android Keystore (SecureStore). |
| NFR-02 Privacy | Face images are not stored; only 128-d embeddings. Explicit consent; user can delete face data. |
| NFR-03 Performance | Recognition of a class photo < 3 s on a laptop CPU; API p95 < 300 ms for non-ML calls. |
| NFR-04 Reliability | Graceful error states in the app; API errors carry structured messages; ML failures never corrupt attendance. |
| NFR-05 Usability | Professional, consistent design system; loading / empty / error states on every list. |
| NFR-06 Portability | SQLite for development, PostgreSQL in production via `DATABASE_URL`; Android first (Expo / React Native). |
| NFR-07 Maintainability | Modular folders, typed API layer, swappable ML engines, automated tests. |
| NFR-08 Honesty of AI | Every prediction carries model name/version and the training-data provenance. Mock predictions are labelled as mock. |

## 7. AI / ML component

| Component | Model | Status |
|---|---|---|
| Face detection | **YuNet** (OpenCV Zoo, ONNX, 2023mar) | Real pretrained model, runs on CPU via OpenCV DNN |
| Face recognition | **SFace** (OpenCV Zoo, ONNX, 2021dec) — 128-d embeddings, cosine similarity | Real pretrained model |
| Matching | Per-course gallery of enrolled embeddings, cosine threshold, one-to-one assignment | Implemented |
| Risk prediction | scikit-learn Gradient Boosting classifier on 8 attendance-behaviour features | Real model, **trained on synthetic data** because no labelled institutional data exists yet. Flagged in every API response. Retrainable from labelled CSV. |

## 8. Assumptions

1. Institution type: college/university (courses, semesters, 75 % rule). Works for schools by treating "course" as "class/subject".
2. Four roles: admin, teacher, student, parent.
3. Face recognition runs **server-side** (keeps the APK small, models updatable centrally).
4. Students and parents use their own smartphones; teachers use a phone or tablet.
5. Email/SMS gateways are not available in the dev environment: OTP is delivered by SMTP if configured, otherwise exposed only in development mode (`DEV_EXPOSE_OTP=true`).
6. Push notifications (FCM) need a Firebase project; implemented as in-app notifications with an FCM-ready table/hook. Documented as a limitation.
7. "Late" = check-in later than `LATE_AFTER_MINUTES` (default 10) after session start.
8. Eligibility threshold 75 % (configurable `ATTENDANCE_THRESHOLD`).

## 9. Architecture

```
┌──────────────────────┐   HTTPS/JSON (JWT)   ┌──────────────────────────────┐
│ Android app (Expo RN) │ ───────────────────▶ │ FastAPI backend               │
│  • role-based nav     │                       │  • auth / RBAC / validation   │
│  • api/ (live | mock) │ ◀─────────────────── │  • attendance, leave, notif.  │
│  • SecureStore tokens │                       │  • ML service layer           │
└──────────────────────┘                       │     ├ FaceEngine (YuNet+SFace)│
                                                │     └ RiskEngine (sklearn)    │
                                                │  • SQLAlchemy ORM             │
                                                └──────────────┬───────────────┘
                                                               │
                                                   SQLite (dev) / PostgreSQL
```

## 10. Screen plan

**Common:** Splash → Onboarding (3 slides, first launch) → Role Selection → Login /
Registration / Forgot Password → role home. Profile, Notifications, Settings for all.

| Role | Bottom tabs | Additional screens |
|---|---|---|
| Student | Home · Attendance · Check-in · Alerts · Profile | Course attendance detail, Face enrolment, Leave requests / new leave |
| Teacher | Home · Courses · At-risk · Alerts · Profile | Course detail, Live session (code, live list, manual mark), Class-photo scan & review, Session history, Leave approvals, Send notice |
| Parent | Home · Alerts · Profile | Child detail |
| Admin | Home · Users · Courses · Logs · Profile | User detail/approve/create, Course create/edit/enrol, ML model status/retrain |

## 11. Development plan (self-loop)

1. Backend core (auth, RBAC, models) → pytest → fix → retest.
2. ML services (face, risk) → tests with real face images → fix → retest.
3. Attendance/leave/notifications/analytics APIs → pytest → fix → retest.
4. Mobile design system + auth screens → web build + Playwright → fix → retest.
5. Role screens per role → Playwright E2E against live backend → fix → retest.
6. Android build (APK) → install-level checks available here → fix → retest.
7. Final end-to-end pass, documentation, testing report.
