# AIRA — AI/ML Integration

AIRA uses two ML components. Both run **server-side** in the FastAPI backend; the mobile app only
captures images, calls the API and displays results together with the model provenance.

| Component | What it does | Model | Status |
|---|---|---|---|
| Face engine | Detects faces and identifies/verifies students | YuNet (detector) + SFace (recognizer), OpenCV Zoo ONNX | **Real pretrained models**, verified on real photos |
| Risk engine | Predicts the probability a student ends the term below the attendance threshold, with explanations | scikit-learn `GradientBoostingClassifier` | **Real trained model**, trained on **synthetic** data (no labelled institutional data was available) — stated in every response |

Nothing in live mode is faked. If model files are missing the API returns `503` with the reason. Mock
mode in the app (no backend) labels every AI result as `MOCK — no AI model`.

---

## 1. Face recognition

**Code:** `backend/app/ml/face_engine.py`

### Pipeline

```
image (base64) ─► decode & validate (format, ≤ 6 MB, ≥ 64 px) ─► downscale (≤ 1600 px)
   ─► YuNet face detection (score ≥ 0.75, NMS 0.3) ─► SFace alignCrop ─► 128-d embedding ─► L2-normalise
```

| Use case | Endpoint | Logic |
|---|---|---|
| Enrolment | `POST /api/face/enroll` | 1–5 photos, explicit consent; each photo must contain **exactly one** face, ≥ 60 px, detection score ≥ 0.85; all photos must match each other (cosine ≥ 0.363); rejected if the face already belongs to another student (anti-impersonation). Only embeddings are stored. |
| Class photo (1:N) | `POST /api/sessions/{id}/recognize` | Every detected face is compared to the embeddings of students **enrolled in that course**. Best similarity per (face, student) ≥ `FACE_MATCH_THRESHOLD` (0.363, OpenCV's reference SFace cosine threshold) → candidate. Greedy one-to-one assignment (highest similarity first). Unknown faces are reported. **Nothing is marked until the teacher confirms.** |
| Self check-in (1:1) | `POST /api/attendance/check-in` | Valid 6-digit session code (expires after 10 min) + enrolled + optional geofence check → largest face in the selfie must match the student's own gallery with similarity ≥ `FACE_VERIFY_THRESHOLD` (0.40, stricter). Failures are audit-logged. |

### Measured results (real photos, executed in this environment)

Public test photos from the open-source `face_recognition` project's test fixtures (two people, several photos each):

| Comparison | Cosine similarity |
|---|---|
| Person A enrolment vs. other photos of A | 0.779, 0.805 |
| Person B enrolment vs. other photo of B | 0.676 |
| A vs. B (impostor) | 0.145 – 0.241 |
| Two-person group photo | both detected, both identified correctly (0.807, 0.667) |

Detection + embedding takes ≈ 0.06–0.11 s per image on a laptop CPU. These results are reproduced by
`backend/tests/test_ml.py` and by the UI E2E suite (`mobile/e2e/run-e2e.cjs`).

**Limitations (honest):** 6 photos / 2 identities is a functional test, not a benchmark. No liveness /
anti-spoofing check yet (a printed photo could pass self check-in; the geofence + teacher's class photo
mitigate this). Accuracy drops for very small faces in large classrooms — take photos from the front,
in good light, or in two halves. Thresholds are configurable via environment variables.

### Swapping in your own face model

Implement the same three methods (`detect`, `verify`, `identify_group`) — e.g. ArcFace/InsightFace or a
cloud API — in a class with the same interface and return it from `get_face_engine()`. The API and the
mobile app do not change. Embeddings created by a different model are not compatible: store the
`model_version` (already recorded per embedding) and ask students to re-enrol.

---

## 2. Attendance-risk prediction

**Code:** `backend/app/ml/risk_engine.py`, features in `backend/app/services/analytics.py`

### Target
`P(final term attendance < 75 %)` given the attendance recorded so far.

### Features (computed from the database for each student)

| Feature | Meaning |
|---|---|
| `overall_pct` | Attendance % so far (present + late + excused) |
| `recent_pct` | Attendance % in the last 14 days |
| `trend` | `recent_pct − earlier_pct` (negative = declining) |
| `current_absence_streak` | Consecutive absences up to now |
| `late_ratio` | Late marks ÷ attended sessions |
| `courses_below_threshold` | Number of courses currently below threshold |
| `min_course_pct` | Worst course attendance |
| `sessions_so_far` | Amount of evidence |

Predictions require ≥ 3 recorded sessions; otherwise `risk_level = insufficient_data` (no guess is made).

### Training data — synthetic simulation (clearly disclosed)
No labelled outcome data from a real institution was available. The default model is trained on a
simulation of 4 000 students × 4 courses × 15 weeks: each simulated student has a latent engagement
(mixture: 75 % engaged Beta(6, 1.6), 25 % partially/fully disengaged Uniform(0, 0.85)), a weekly drift,
a lateness propensity, per-course offsets and occasional absence episodes. We observe the first *k*
weeks and label whether the *final* term attendance ends below 75 %.

Hold-out metrics on simulated data (20 % test split): **ROC-AUC ≈ 0.95, accuracy ≈ 0.86, F1 ≈ 0.86**.
These measure how well the model learns the simulation — they are **not** evidence of real-world
accuracy. The admin *AI model status* screen and every prediction show `training_data`.

### Explanations
For each prediction, each feature is replaced by a "healthy" reference value and the drop in predicted
risk is measured (local perturbation importance). The top factors (impact > 2 pp) are returned with
human-readable messages, e.g. *"Absent for the last 3 session(s) in a row"*.

### Replacing it with real data
1. Export one row per student per past term: the 8 features at mid-term + `label` (1 if the final
   attendance was below threshold, or another outcome you care about, e.g. dropout).
2. `POST /api/ml/risk/retrain` with `{"rows": [...]}` (admin). The new model is saved to
   `ml_models/risk_model.joblib`, reported metrics come from a stratified hold-out split, and
   `training_data` changes to "institution-provided labelled data".

### Bug found and fixed during testing
The first simulation drew engagement from Beta(6, 1.6) clipped at 0.2, so fully disengaged students
never appeared in training. A student absent from every session got only *medium* risk (0.41).
Detected by `test_risk_prediction`; fixed by adding the disengaged sub-population (`SIM_VERSION = 2`,
saved synthetic models are retrained automatically). After the fix: 0 % attendance → 0.88–0.99,
100 % → 0.01–0.11.

---

## 3. Mobile integration

| Concern | Implementation |
|---|---|
| Input capture | `expo-image-picker` (camera / gallery), downscaled to ≤ 1280 px JPEG with `expo-image-manipulator` (`src/utils/media.ts`) |
| Validation before sending | 6-digit code format, photo present, consent checkbox, max 3 enrolment photos; server re-validates everything |
| Transport | JSON + base64 through the typed API layer, 60 s timeout for ML calls (`ML_REQUEST_TIMEOUT_MS`) |
| Loading states | "Detecting and recognising faces…", "Verifying face…", "Running risk model…" |
| Failure handling | Server messages shown verbatim (no face, several faces, mismatch, 503 model missing, timeouts, offline) |
| Display | Matches with similarity %, unknown-face count, students without enrolled faces, model version + threshold; risk score, level, top factors, model version and training-data provenance |
| Honesty in mock mode | `is_mock: true`, banner "MOCK MODE", "no image analysis was performed" notes |
