"""Attendance-risk prediction engine.

Predicts the probability that a student will finish the term **below the
attendance threshold** (default 75 %), using features computed from the
attendance recorded so far.

Training data provenance
------------------------
No labelled historical data from a real institution was available when this
project was built, so the default model is trained on a **synthetic
simulation** of term-long attendance trajectories (see `simulate`). Every
prediction returned by the API includes `training_data` so this is never
hidden. Once an institution has real outcomes, call `train(rows=...)`
(POST /api/ml/risk/retrain) with labelled feature rows to replace it.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score
from sklearn.model_selection import train_test_split

log = logging.getLogger("aira.risk")

FEATURES = [
    "overall_pct",  # attendance % so far across all courses (present+late+excused)
    "recent_pct",  # attendance % over the last 14 days
    "trend",  # recent_pct - earlier_pct (negative = declining)
    "current_absence_streak",  # consecutive absences up to now
    "late_ratio",  # late marks / attended sessions
    "courses_below_threshold",  # number of courses currently below threshold
    "min_course_pct",  # worst course %
    "sessions_so_far",  # amount of evidence
]
FEATURE_LABELS = {
    "overall_pct": "Overall attendance",
    "recent_pct": "Attendance in the last 2 weeks",
    "trend": "Attendance trend",
    "current_absence_streak": "Consecutive absences",
    "late_ratio": "Late arrivals",
    "courses_below_threshold": "Courses below threshold",
    "min_course_pct": "Weakest course attendance",
    "sessions_so_far": "Sessions recorded",
}
# Values of a "healthy" student used as the reference for local explanations.
HEALTHY = {"overall_pct": 90.0, "recent_pct": 90.0, "trend": 0.0, "current_absence_streak": 0.0,
           "late_ratio": 0.05, "courses_below_threshold": 0.0, "min_course_pct": 85.0}
MIN_SESSIONS = 3
SIM_VERSION = 2  # bump when the simulation changes → saved synthetic models are retrained


@dataclass
class Prediction:
    risk_score: float | None
    risk_level: str  # low | medium | high | insufficient_data
    factors: list[dict]
    features: dict
    model_version: str
    training_data: str


# --------------------------------------------------------------------- simulation
def simulate(n_students: int = 4000, seed: int = 42, threshold: float = 75.0):
    """Simulate term attendance trajectories and return (X, y).

    Each simulated student has a latent engagement level, a drift (engagement
    rising/falling during term), a lateness propensity, and per-course
    variation. A term = 4 courses x 15 sessions, spread over 15 weeks.
    We observe the first k sessions (k random) and label whether the
    *final* term attendance ends below `threshold`.
    """
    rng = np.random.default_rng(seed)
    X, y = [], []
    weeks, courses = 15, 4
    for _ in range(n_students):
        # population mixture: most students are engaged, ~25 % are partly/fully disengaged
        base = rng.beta(6, 1.6) if rng.random() < 0.75 else rng.uniform(0.0, 0.85)
        base = float(np.clip(base, 0.0, 0.995))
        drift = rng.normal(0, 0.012)  # per-week change in engagement
        late_p = rng.beta(1.2, 10)
        course_off = rng.normal(0, 0.06, courses)
        # absence "episodes" (illness, disengagement)
        episode_week = rng.integers(0, weeks) if rng.random() < 0.25 else -1
        status = np.zeros((weeks, courses), dtype=int)  # 1 present, 2 late, 0 absent
        for w in range(weeks):
            for c in range(courses):
                p = np.clip(base + drift * w + course_off[c], 0.02, 0.995)
                if episode_week >= 0 and episode_week <= w < episode_week + 2:
                    p *= 0.3
                if rng.random() < p:
                    status[w, c] = 2 if rng.random() < late_p else 1
        final_pct = 100 * (status > 0).mean()
        k_weeks = int(rng.integers(2, weeks - 2))
        obs = status[:k_weeks]
        X.append(_features_from_matrix(obs, threshold))
        y.append(int(final_pct < threshold))
    return np.array(X, dtype=float), np.array(y)


def _features_from_matrix(obs: np.ndarray, threshold: float) -> list[float]:
    attended = obs > 0
    overall = 100 * attended.mean()
    recent = 100 * attended[-2:].mean()
    earlier = 100 * attended[:-2].mean() if obs.shape[0] > 2 else overall
    seq = attended.flatten()  # chronological (week-major)
    streak = 0
    for v in seq[::-1]:
        if v:
            break
        streak += 1
    late_ratio = (obs == 2).sum() / max(attended.sum(), 1)
    per_course = 100 * attended.mean(axis=0)
    return [overall, recent, recent - earlier, streak, late_ratio,
            float((per_course < threshold).sum()), float(per_course.min()), float(obs.size)]


# --------------------------------------------------------------------- engine
class RiskEngine:
    def __init__(self, models_dir: Path, threshold: float = 75.0):
        self.path = Path(models_dir) / "risk_model.joblib"
        self.threshold = threshold
        self.model: GradientBoostingClassifier | None = None
        self.meta: dict = {}
        self._load_or_train()

    def _load_or_train(self):
        if self.path.exists():
            try:
                bundle = joblib.load(self.path)
                self.model, self.meta = bundle["model"], bundle["meta"]
                if "synthetic" in self.meta.get("training_data", "") and self.meta.get("sim_version") != SIM_VERSION:
                    log.info("Saved synthetic risk model is outdated; retraining")
                    self.train()
                    return
                log.info("Risk model loaded: %s", self.meta.get("version"))
                return
            except Exception:  # pragma: no cover
                log.exception("Could not load risk model; retraining")
        self.train()

    def train(self, rows: list[dict] | None = None, n_samples: int = 4000, seed: int = 42) -> dict:
        """Train on labelled rows (real data) or on the synthetic simulation."""
        if rows:
            X = np.array([[float(r[f]) for f in FEATURES] for r in rows])
            y = np.array([int(r["label"]) for r in rows])
            source = f"institution-provided labelled data ({len(rows)} rows)"
            if len(set(y.tolist())) < 2 or len(rows) < 30:
                raise ValueError("Need at least 30 labelled rows containing both classes")
        else:
            X, y = simulate(n_samples, seed, self.threshold)
            source = f"synthetic simulation ({n_samples} simulated students, seed {seed})"
        Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, random_state=seed, stratify=y)
        model = GradientBoostingClassifier(n_estimators=150, max_depth=3, learning_rate=0.08, random_state=seed)
        model.fit(Xtr, ytr)
        proba = model.predict_proba(Xte)[:, 1]
        pred = (proba >= 0.5).astype(int)
        metrics = {
            "roc_auc": round(float(roc_auc_score(yte, proba)), 4),
            "accuracy": round(float(accuracy_score(yte, pred)), 4),
            "f1": round(float(f1_score(yte, pred)), 4),
            "test_size": int(len(yte)),
            "positive_rate": round(float(y.mean()), 4),
        }
        version = "gbc-" + datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
        self.model = model
        self.meta = {
            "version": version,
            "algorithm": "GradientBoostingClassifier (scikit-learn)",
            "features": FEATURES,
            "training_data": source,
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "metrics": metrics,
            "feature_importance": {f: round(float(i), 4) for f, i in zip(FEATURES, model.feature_importances_)},
            "target": f"P(final term attendance < {self.threshold}%)",
            "sim_version": SIM_VERSION if not rows else None,
        }
        self.path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump({"model": model, "meta": self.meta}, self.path)
        log.info("Risk model trained: %s %s", version, metrics)
        return self.meta

    def info(self) -> dict:
        return {"available": self.model is not None, **self.meta}

    def predict(self, features: dict) -> Prediction:
        version = self.meta.get("version", "none")
        source = self.meta.get("training_data", "unknown")
        if features.get("sessions_so_far", 0) < MIN_SESSIONS:
            return Prediction(None, "insufficient_data", [], features, version, source)
        x = np.array([[float(features[f]) for f in FEATURES]])
        p = float(self.model.predict_proba(x)[0, 1])
        level = "high" if p >= 0.65 else "medium" if p >= 0.35 else "low"
        return Prediction(round(p, 4), level, self._explain(x, p, features), features, version, source)

    def _explain(self, x: np.ndarray, p: float, features: dict) -> list[dict]:
        """Local explanation: how much the risk drops if one feature were 'healthy'."""
        out = []
        for i, f in enumerate(FEATURES):
            if f not in HEALTHY:
                continue
            x2 = x.copy()
            x2[0, i] = HEALTHY[f]
            delta = p - float(self.model.predict_proba(x2)[0, 1])
            if delta > 0.02:
                out.append({"feature": f, "label": FEATURE_LABELS[f], "value": round(float(features[f]), 2),
                            "impact": round(delta, 4), "message": _message(f, features)})
        out.sort(key=lambda d: d["impact"], reverse=True)
        return out[:4]


def _message(f: str, ft: dict) -> str:
    v = ft[f]
    return {
        "overall_pct": f"Overall attendance is {v:.0f}%",
        "recent_pct": f"Only {v:.0f}% attendance in the last 2 weeks",
        "trend": f"Attendance has changed by {v:+.0f} points recently",
        "current_absence_streak": f"Absent for the last {int(v)} session(s) in a row",
        "late_ratio": f"Late in {v * 100:.0f}% of attended sessions",
        "courses_below_threshold": f"{int(v)} course(s) below the eligibility threshold",
        "min_course_pct": f"Weakest course attendance is {v:.0f}%",
    }[f]


_engine: RiskEngine | None = None


def get_risk_engine() -> RiskEngine:
    global _engine
    if _engine is None:
        from ..config import get_settings

        s = get_settings()
        _engine = RiskEngine(s.models_dir, s.attendance_threshold)
    return _engine
