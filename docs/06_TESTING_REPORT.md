# AIRA — Development & Testing Report

Development followed the self-loop **BUILD → TEST → IDENTIFY → FIX → RETEST** per phase. Everything
listed as passed below was actually executed in the development environment (Linux container,
Python 3.13, Node 22, Chromium via Playwright). Things that could not be executed are listed in §5.

## 1. Final results

| Suite | Command | Result |
|---|---|---|
| Backend unit/integration tests | `cd backend && pytest -q` | **37 / 37 passed** (auth 13, RBAC 9, attendance 6, ML 9) |
| UI end-to-end (web build of the app + live backend + real face photos) | `cd mobile && node e2e/run-e2e.cjs` | **39 / 39 steps passed, 0 browser console errors**, 0 server errors (`e2e/results.json`) |
| TypeScript typecheck | `cd mobile && npx tsc --noEmit` | **0 errors** |
| Expo dependency doctor | `npx expo-doctor` | 16/18 — the 2 failing checks need `exp.host` / React Native Directory, which are not reachable from this environment (not project issues) |
| Android release build | `mobile/scripts/build-apk.sh` | **BUILD SUCCESSFUL** — `app-release.apk`, 46.6 MB, `com.aira.attendance` v1.0.0, minSdk 24 / targetSdk 36, ABIs arm64-v8a + x86_64, Hermes bundle embedded, signed (debug key) |

## 2. What the tests cover

### Backend (`backend/tests`)
* **Auth:** registration (student active / teacher & parent pending), validation (weak password, bad
  email, missing role fields, invalid phone, admin self-registration blocked), duplicate email/roll,
  role mismatch at login, wrong password, account lock-out after 5 failures, refresh-token rotation
  (reuse rejected, access token rejected as refresh), logout revocation, invalid tokens, forgot/reset
  password (OTP single-use, generic response for unknown emails), profile update, change password,
  disabled users blocked (login and existing tokens), admin cannot disable self.
* **RBAC:** unauthenticated → 401 everywhere; teacher/student/parent → 403 on all admin APIs, course
  creation, enrolment, model retraining; teacher isolation (other teacher's course, roster, sessions);
  student restrictions; parent sees only approved linked child; teacher sees only own students;
  notifications private per user.
* **Attendance:** session lifecycle, duplicate open session, manual marks, non-enrolled student rejected,
  close → auto-absent + notifications to students and parents, low-attendance alerts, leave workflow
  (other teacher/student cannot review, double review blocked, retroactive excusal, future sessions
  auto-excused), course CRUD/enrolment/analytics, admin overview, audit entries, expired check-in code,
  wrong code, not-enrolled check-in, check-in without face enrolment.
* **AI/ML (real models, real photos):** model status; enrolment validation (consent, group photo,
  photos of different people, non-image, duplicate identity across students, teacher cannot enrol);
  class-photo recognition identifies both people in a two-person photo, recognition does not mark
  attendance until confirmed, other teacher blocked; self check-in rejects a proxy (student B using
  student A's face) and accepts the genuine student; geofence (missing location, 4.5 km away, inside);
  face-data deletion; risk prediction (insufficient data, high vs low, explanations, provenance);
  retraining (synthetic, invalid input, institution-provided rows); risk-history de-duplication.

### UI end-to-end (`mobile/e2e/run-e2e.cjs`, 39 steps)
Splash → onboarding → role selection → login validation → wrong password → registration validation &
success → duplicate registration → forgot password with OTP → role mismatch → pending teacher blocked →
student dashboard with AI risk & provenance → attendance & course history → face enrolment (group photo
rejected, real face accepted) → leave request → second student enrols → teacher dashboard → course tabs
→ start session & code → **AI class photo recognises both enrolled students** → manual marking & filters
→ end session → start second session → at-risk list → leave approval → course notice → **proxy check-in
rejected** → **genuine selfie check-in (similarity 0.779)** → notifications → profile/edit/settings/
connection test → change password validation → logout → parent dashboard & child detail → admin overview →
approve teacher → create course & enrol → audit log → AI model status → newly approved teacher logs in →
offline/unreachable server error → mock mode labelling.

## 3. Bugs found and fixed

| # | Found by | Problem | Fix | Re-tested |
|---|---|---|---|---|
| 1 | pytest `test_risk_prediction` | Risk model gave a student absent from **every** session only "medium" risk (0.41): the synthetic population never contained fully disengaged students, so the trees could not extrapolate. | Mixture population with a disengaged sub-group; `SIM_VERSION` so saved synthetic models retrain automatically. Now 0 % → 0.88–0.99, 100 % → 0.01–0.11. | ✔ pytest 36/36 |
| 2 | Code review | `predict_risk` inserted a DB row on every call; the teacher dashboard calls it for every student on every visit → unbounded table growth. | Store only when score/model changes or > 6 h since last row. New test asserts 1 row per student after 5 requests. | ✔ pytest 37/37 |
| 3 | `npx expo-doctor` | Duplicate native module `expo-font` (14.x and 58.x): `@expo/vector-icons@^15` resolved to 15.1.1 targeting a newer SDK — would break native builds. | Pinned `@expo/vector-icons@15.0.3`, installed SDK-matched `expo-font`. | ✔ doctor, APK build |
| 4 | E2E browser-console capture | 28× `<rect> width: negative value`: bar charts rendered before their container was measured (hidden tabs). | Clamp bar geometry; don't render SVG until width is measured (bar + line charts). | ✔ 0 console errors |
| 5 | Screenshot review + DOM geometry probe | Bottom-tab labels clipped (tab item 44 px: icon 28 px, label 6 px). First attempt (removing fixed height) did not fix it. | Explicit inset-aware tab-bar height (`62 + insets.bottom`). Probe shows label fully inside. | ✔ probe + screenshots |
| 6 | Screenshot review | Student hero ring showed dark "100%" on blue background (poor contrast). | `textColor` / `trackColor` props on `ProgressRing`. | ✔ screenshot |
| 7 | Screenshot review | Greeting "Welcome back, Dr.!" — first name taken naïvely. | `firstName()` strips honorifics. | ✔ screenshot |
| 8 | Code review | Notification-preference switches in Settings had no effect (a control without function). | Muted categories are filtered from the notification list, with a "N hidden" note. | ✔ tsc, E2E |
| 9 | Code review | Admin course form would be overwritten by background refresh when returning to the screen. | Load the form only once. | ✔ E2E course edit |
| 10 | Code review | Admin "Review" pending users ignored the `status` filter if the Users tab was already mounted. | Effect syncs route param → filter. | ✔ E2E approve flow |
| 11 | `tsc` | Duplicate `available` key in ML status update. | Spread order fixed. | ✔ tsc |
| 12 | Android build | Gradle needs a JDK 17 toolchain (only 21 installed; auto-download blocked). | Installed OpenJDK 17; documented requirement. | ✔ build |
| 13 | Android build | Maven Central returned HTTP 429 (rate limiting) on parallel downloads. | `scripts/maven-mirror.init.gradle` (Google's Maven Central mirror first) + Gradle retry/backoff in `build-apk.sh`. | ✔ BUILD SUCCESSFUL |

Test-harness issues (not app bugs), also fixed: a `leave-` test-id prefix matched the screen container;
Metro had been started with `CI=1`, which disables file watching, so one rerun tested a stale bundle.

## 4. Acceptance checklist (final pass)

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Application launches | ✔ (web build); APK built | E2E step 1; APK metadata |
| 2 | Login & registration | ✔ | pytest auth; E2E steps 3–9 |
| 3 | Role-based dashboards | ✔ all 4 roles | E2E; screenshots 08, 13, 28, 30 |
| 4 | Navigation | ✔ every tab and stack screen visited | E2E |
| 5 | Required features | ✔ | §2 |
| 6 | Backend APIs | ✔ 57 operations | pytest; OpenAPI |
| 7 | Database integration | ✔ SQLite; PostgreSQL driver included but **not executed** here | pytest |
| 8 | AI/ML integration | ✔ real models end-to-end from the UI | E2E steps 18, 25, 26; pytest ML |
| 9 | Error handling | ✔ validation, server errors, offline, 403/409/410/412/422/503 paths | pytest; E2E 38 |
| 10 | Responsive UI | ✔ phone viewport 400×860 | screenshots |
| 11 | No major runtime errors | ✔ 0 console errors, 0 server 5xx in final run | `e2e/results.json`, server log |
| 12 | Works on Android | ⚠ **APK builds and is well-formed; not executed on a device/emulator** (no KVM in this environment) | see §5 |

## 5. Known issues & limitations

1. **APK not run on a real device or emulator here.** The environment has no `/dev/kvm`, so no Android
   emulator could run. The UI was exercised through the same React Native code on react-native-web. Native-only
   paths — camera capture, Android permission prompts, `expo-secure-store` (Keystore), GPS — are
   implemented with the standard Expo modules but **were not executed**; on web the tests used gallery
   uploads and the browser geolocation API. First thing to do with a phone: install the APK, set the server
   address, and repeat the E2E flows manually.
2. **Risk model is trained on synthetic data.** Its metrics describe the simulation, not real students.
   Every prediction says so. Retrain with institutional data (`POST /api/ml/risk/retrain`).
3. **No liveness / anti-spoofing** in selfie check-in; a photo of a photo could pass. Mitigated by the
   short-lived code, optional geofence, teacher's class photo and audit log of failures.
4. **Face recognition was validated on 6 photos of 2 people** (functional test, not an accuracy
   benchmark). Large classrooms with small faces will need closer photos or several shots.
5. **Notifications are in-app** (polled every 30 s). Push notifications (FCM) need a Firebase project;
   `services/common.notify()` is the single hook to add them.
6. **Password-reset OTP email** needs SMTP settings; without SMTP the OTP is shown only in development
   mode (`DEV_EXPOSE_OTP`, ignored in production).
7. **PostgreSQL** is supported via `DATABASE_URL` but all tests ran on SQLite. No Alembic migrations yet
   (tables are created at startup).
8. The APK is signed with Expo's debug keystore and allows cleartext HTTP for LAN testing; use a release
   key and HTTPS for production.
9. Login rate limiting is in-memory (per process); use a shared store (e.g. Redis) when running several
   API workers.

## 6. Completion status

All planned phases (A–H) are implemented and tested as described above. Remaining work is device
validation on Android hardware and the production items in `05_SETUP_AND_INTEGRATION.md` §7.
