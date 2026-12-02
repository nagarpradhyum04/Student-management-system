# AIRA — API Documentation

* **Base URL:** `http://<server>:8000` (configurable in the app: *Settings → Server address*)
* **Interactive docs:** `http://<server>:8000/docs` (Swagger UI) and `/redoc` — generated from the code.
* **Machine-readable spec:** [`openapi.json`](openapi.json) (57 operations).
* **Format:** JSON request/response bodies; images are sent as base64-encoded JPEG/PNG strings (≤ 6 MB).

## Authentication

1. `POST /api/auth/login` → `{access_token, refresh_token, user}`
2. Send `Authorization: Bearer <access_token>` on every request (valid 30 min).
3. On `401`, call `POST /api/auth/refresh` with the refresh token (valid 14 days). Refresh tokens are
   **single-use** (rotation): each refresh returns a new pair and revokes the old one.
4. `POST /api/auth/logout` revokes the refresh token.

The mobile client (`mobile/src/api/http.ts`) does steps 2–3 automatically.

## Errors

Every error has the same shape, with a human-readable `detail` that the app shows directly:

```json
{ "detail": "Face verification failed. Make sure your face is clearly visible and try again." }
```

Validation errors (`422`) additionally include per-field messages:

```json
{ "detail": "Password must be at least 8 characters and contain letters and numbers",
  "errors": [{ "field": "password", "message": "Password must be at least 8 characters and contain letters and numbers" }] }
```

| Status | Meaning in AIRA |
|---|---|
| 400 | Business-rule violation (wrong current password, invalid OTP, self-disable) |
| 401 | Missing/invalid/expired token, wrong credentials |
| 403 | Authenticated but not permitted (role / ownership), account pending/disabled, face mismatch, outside geofence |
| 404 | Not found (or invalid check-in code) |
| 409 | Conflict (duplicate email/roll/code, session already open, already checked in, face already enrolled for another student) |
| 410 | Check-in code expired |
| 412 | Precondition: face not enrolled before self check-in |
| 422 | Validation error / unusable image (no face, several faces, too small, not decodable) |
| 429 | Login lock-out (5 failed attempts → 15 min) or > 30 auth requests/min from one IP |
| 503 | Face model files missing on the server (never faked) |

## Role-based access matrix

| Capability | Student | Teacher | Parent | Admin |
|---|:-:|:-:|:-:|:-:|
| Register / login / profile / password / notifications | ✔ | ✔ | ✔ | ✔ (no self-register) |
| Own attendance summary, history, trend, AI risk | ✔ | | | |
| Enrol / delete own face embedding | ✔ | | | |
| Self check-in (code + selfie [+ GPS]) | ✔ | | | |
| Leave request | ✔ create | ✔ review (own students) | view (children) | ✔ review |
| Courses list | enrolled | own | ✖ | all |
| Create / edit / delete course, enrol students | | | | ✔ |
| Start session, class-photo AI recognition, manual mark, close | | own courses | | view / mark |
| Course roster & analytics | | own courses | | ✔ |
| Student summary & AI risk | self | own students | linked + approved children | ✔ |
| At-risk list (ML) | | own students | | ✔ |
| Send course notice | | own courses | | ✔ |
| User management, approvals, parent links, audit log, overview | | | | ✔ |
| ML model status | ✔ | ✔ | ✔ | ✔ |
| Retrain risk model | | | | ✔ |

All rules are enforced server-side (`require_roles(...)` dependencies and ownership checks such as
`get_course_for(..., manage=True)` and `can_view_student(...)`), and covered by `backend/tests/test_rbac.py`.

## Key flows

### AI class-photo attendance (teacher)
```http
POST /api/sessions/start            {"course_id": 1, "topic": "Decision Trees"}
→ 201 {"id": 51, "checkin_code": "692700", "code_expires_at": "...", "records": [...]}

POST /api/sessions/51/recognize     {"image_base64": "<jpeg>"}
→ 200 {"faces_detected": 2,
       "matches": [{"student_id": 5, "full_name": "Aarav Patel", "roll_no": "CS22001", "confidence": 0.8072, "box": [233,21,149,203]}],
       "unknown_faces": [], "threshold": 0.363, "model_version": "yunet-2023mar+sface-2021dec",
       "enrolled_with_face": 2, "enrolled_total": 18, "is_mock": false}

POST /api/sessions/51/confirm-recognition   {"matches": [{"student_id": 5, "confidence": 0.8072}]}
POST /api/sessions/51/close   → remaining students absent (or excused if on approved leave) + notifications
```
Recognition never marks attendance by itself — the teacher confirms.

### Student self check-in
```http
POST /api/attendance/check-in  {"code": "692700", "image_base64": "<selfie>", "latitude": 23.26, "longitude": 77.41}
→ 200 {"status": "present", "similarity": 0.779, "threshold": 0.4, "model_version": "yunet-2023mar+sface-2021dec", ...}
→ 403 "Face verification failed..."   (someone else's face — logged as attendance.checkin_face_fail)
→ 403 "You appear to be 4520 m away from the classroom"   (geofenced session)
```

### AI risk prediction
```http
GET /api/students/5/risk
→ {"risk_score": 0.9918, "risk_level": "high",
   "factors": [{"feature": "overall_pct", "message": "Overall attendance is 37%", "impact": 0.61}, ...],
   "features": {"overall_pct": 37.5, "recent_pct": 25.0, ...},
   "model_version": "gbc-20261202130120",
   "training_data": "synthetic simulation (4000 simulated students, seed 42)", "is_mock": false}
```

### Retrain the risk model with real institutional data (admin)
```http
POST /api/ml/risk/retrain
{"rows": [{"overall_pct": 62, "recent_pct": 40, "trend": -20, "current_absence_streak": 3, "late_ratio": 0.1,
           "courses_below_threshold": 2, "min_course_pct": 48, "sessions_so_far": 30, "label": 1}, ...]}
```
At least 30 rows containing both classes. Without `rows` it retrains on the synthetic simulation.

## All endpoints

| Group | Method | Path | Summary |
|---|---|---|---|
| auth | `POST` | `/api/auth/change-password` | Change Password |
| auth | `POST` | `/api/auth/forgot-password` | Forgot Password |
| auth | `POST` | `/api/auth/login` | Login |
| auth | `POST` | `/api/auth/logout` | Logout |
| auth | `GET` | `/api/auth/me` | Me |
| auth | `PATCH` | `/api/auth/me` | Update Me |
| auth | `POST` | `/api/auth/refresh` | Refresh |
| auth | `POST` | `/api/auth/register` | Register |
| auth | `POST` | `/api/auth/reset-password` | Reset Password |
| admin | `GET` | `/api/admin/audit-logs` | Audit Logs |
| admin | `GET` | `/api/admin/overview` | Overview |
| admin | `GET` | `/api/admin/parent-links` | Parent Links |
| admin | `POST` | `/api/admin/parent-links/{link_id}/approve` | Approve Link |
| admin | `GET` | `/api/admin/users` | List Users |
| admin | `POST` | `/api/admin/users` | Create User |
| admin | `GET` | `/api/admin/users/{user_id}` | Get User |
| admin | `PATCH` | `/api/admin/users/{user_id}` | Update User |
| courses | `GET` | `/api/courses` | List Courses |
| courses | `POST` | `/api/courses` | Create Course |
| courses | `DELETE` | `/api/courses/{course_id}` | Delete Course |
| courses | `GET` | `/api/courses/{course_id}` | Get Course |
| courses | `PATCH` | `/api/courses/{course_id}` | Update Course |
| courses | `GET` | `/api/courses/{course_id}/analytics` | Course Analytics |
| courses | `POST` | `/api/courses/{course_id}/enroll` | Enroll |
| courses | `GET` | `/api/courses/{course_id}/students` | Course Students |
| courses | `DELETE` | `/api/courses/{course_id}/students/{student_id}` | Unenroll |
| attendance | `POST` | `/api/attendance/check-in` | Self Check In |
| attendance | `GET` | `/api/sessions` | List Sessions |
| attendance | `POST` | `/api/sessions/start` | Start Session |
| attendance | `GET` | `/api/sessions/{session_id}` | Get Session |
| attendance | `POST` | `/api/sessions/{session_id}/close` | Close Session |
| attendance | `POST` | `/api/sessions/{session_id}/confirm-recognition` | Confirm Recognition |
| attendance | `POST` | `/api/sessions/{session_id}/mark` | Manual Mark |
| attendance | `POST` | `/api/sessions/{session_id}/recognize` | Recognize Class Photo |
| attendance | `POST` | `/api/sessions/{session_id}/regenerate-code` | Regenerate Code |
| students | `DELETE` | `/api/face` | Face Delete |
| students | `POST` | `/api/face/enroll` | Face Enroll |
| students | `GET` | `/api/face/status` | Face Status |
| students | `GET` | `/api/me/attendance/history` | My History |
| students | `GET` | `/api/me/attendance/summary` | My Summary |
| students | `GET` | `/api/me/attendance/trend` | My Trend |
| students | `GET` | `/api/me/risk` | My Risk |
| students | `GET` | `/api/parent/children` | My Children |
| students | `GET` | `/api/students/{student_id}/risk` | Student Risk |
| students | `GET` | `/api/students/{student_id}/summary` | Student Summary Ep |
| students | `GET` | `/api/teacher/at-risk` | At Risk |
| leave | `GET` | `/api/leave` | List Leave |
| leave | `POST` | `/api/leave` | Create Leave |
| leave | `POST` | `/api/leave/{leave_id}/review` | Review Leave |
| leave | `POST` | `/api/ml/risk/retrain` | Retrain |
| leave | `GET` | `/api/ml/status` | Ml Status |
| leave | `POST` | `/api/notices` | Send Notice |
| leave | `GET` | `/api/notifications` | List Notifications |
| leave | `POST` | `/api/notifications/read-all` | Mark All Read |
| leave | `GET` | `/api/notifications/unread-count` | Unread Count |
| leave | `POST` | `/api/notifications/{nid}/read` | Mark Read |
| system | `GET` | `/api/health` | Health |
