"""Face detection + recognition engine.

* Detection:   YuNet  (OpenCV Zoo, face_detection_yunet_2023mar.onnx)
* Recognition: SFace  (OpenCV Zoo, face_recognition_sface_2021dec.onnx) — 128-d embedding
* Matching:    cosine similarity of L2-normalised embeddings

Both are real pretrained deep-learning models executed on CPU with OpenCV DNN.
Model files are downloaded by `scripts/download_models.py` (SHA-256 verified).
If the files are missing, `FaceEngine.available` is False and the API answers
503 — the system never fabricates a recognition result.
"""
from __future__ import annotations

import base64
import binascii
import logging
import threading
from dataclasses import dataclass, field
from pathlib import Path

import cv2
import numpy as np

log = logging.getLogger("aira.face")

DETECTOR_FILE = "face_detection_yunet_2023mar.onnx"
RECOGNIZER_FILE = "face_recognition_sface_2021dec.onnx"
MODEL_VERSION = "yunet-2023mar+sface-2021dec"


class FaceError(ValueError):
    """Input problem that should be reported to the user (HTTP 422)."""


@dataclass
class DetectedFace:
    box: tuple[int, int, int, int]  # x, y, w, h
    score: float
    embedding: np.ndarray = field(repr=False)


def decode_image(b64: str, max_bytes: int) -> np.ndarray:
    if "," in b64[:100] and b64.strip().startswith("data:"):
        b64 = b64.split(",", 1)[1]
    try:
        raw = base64.b64decode(b64, validate=False)
    except (binascii.Error, ValueError):
        raise FaceError("Image is not valid base64")
    if len(raw) > max_bytes:
        raise FaceError(f"Image too large (max {max_bytes // (1024 * 1024)} MB)")
    img = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise FaceError("Could not decode image (use JPEG or PNG)")
    h, w = img.shape[:2]
    if min(h, w) < 64:
        raise FaceError("Image resolution is too low")
    return img


def _limit_size(img: np.ndarray, max_side: int) -> np.ndarray:
    h, w = img.shape[:2]
    scale = max_side / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    return img


def cosine(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.dot(a, b))


class FaceEngine:
    def __init__(self, models_dir: Path, det_score: float = 0.75):
        self.models_dir = Path(models_dir)
        self.det_score = det_score
        self._lock = threading.Lock()  # OpenCV DNN nets are not thread-safe
        self.detector = None
        self.recognizer = None
        self.error: str | None = None
        self._load()

    # ------------------------------------------------------------ setup
    def _load(self) -> None:
        det = self.models_dir / DETECTOR_FILE
        rec = self.models_dir / RECOGNIZER_FILE
        if not det.exists() or not rec.exists():
            self.error = f"Model files missing in {self.models_dir}. Run: python scripts/download_models.py"
            log.warning(self.error)
            return
        try:
            self.detector = cv2.FaceDetectorYN.create(str(det), "", (320, 320), self.det_score, 0.3, 5000)
            self.recognizer = cv2.FaceRecognizerSF.create(str(rec), "")
            log.info("Face engine loaded (%s)", MODEL_VERSION)
        except cv2.error as e:  # pragma: no cover
            self.error = f"Failed to load face models: {e}"
            log.error(self.error)

    @property
    def available(self) -> bool:
        return self.detector is not None and self.recognizer is not None

    def info(self) -> dict:
        return {
            "available": self.available,
            "model_version": MODEL_VERSION,
            "detector": "YuNet (OpenCV Zoo) ONNX",
            "recognizer": "SFace (OpenCV Zoo) ONNX, 128-d embeddings, cosine similarity",
            "error": self.error,
        }

    # ------------------------------------------------------------ core
    def detect(self, img: np.ndarray, max_side: int = 1600) -> list[DetectedFace]:
        if not self.available:
            raise RuntimeError(self.error or "Face engine unavailable")
        img = _limit_size(img, max_side)
        h, w = img.shape[:2]
        with self._lock:
            self.detector.setInputSize((w, h))
            _, faces = self.detector.detect(img)
            out: list[DetectedFace] = []
            if faces is None:
                return out
            for f in faces:
                aligned = self.recognizer.alignCrop(img, f)
                feat = self.recognizer.feature(aligned).flatten().astype(np.float32)
                feat /= np.linalg.norm(feat) + 1e-9
                x, y, bw, bh = (int(v) for v in f[:4])
                out.append(DetectedFace(box=(x, y, bw, bh), score=float(f[14]), embedding=feat))
        return out

    def enrollment_embedding(self, img: np.ndarray) -> DetectedFace:
        faces = self.detect(img, max_side=1024)
        if not faces:
            raise FaceError("No face detected. Use a clear, well-lit, front-facing photo.")
        if len(faces) > 1:
            raise FaceError("More than one face detected. Only the student should be in the photo.")
        face = faces[0]
        if min(face.box[2], face.box[3]) < 60:
            raise FaceError("Face is too small. Move closer to the camera.")
        if face.score < 0.85:
            raise FaceError("Face is not clear enough. Improve lighting and face the camera.")
        return face

    def verify(self, img: np.ndarray, gallery: list[np.ndarray], threshold: float) -> dict:
        """1:1 verification of the largest face in `img` against a student's gallery."""
        faces = self.detect(img, max_side=1024)
        if not faces:
            raise FaceError("No face detected in the selfie.")
        face = max(faces, key=lambda f: f.box[2] * f.box[3])
        sim = max((cosine(face.embedding, g) for g in gallery), default=-1.0)
        return {"match": sim >= threshold, "similarity": round(sim, 4), "threshold": threshold,
                "faces_in_image": len(faces)}

    def identify_group(self, img: np.ndarray, gallery: dict[int, list[np.ndarray]], threshold: float) -> dict:
        """1:N identification of every face in a class photo against enrolled students.

        Greedy one-to-one assignment: a student can match at most one face and
        vice versa, highest similarity first.
        """
        faces = self.detect(img)
        candidates = []
        for fi, face in enumerate(faces):
            for sid, vecs in gallery.items():
                sim = max(cosine(face.embedding, v) for v in vecs)
                if sim >= threshold:
                    candidates.append((sim, fi, sid))
        candidates.sort(reverse=True)
        used_faces: set[int] = set()
        used_students: set[int] = set()
        matches = []
        for sim, fi, sid in candidates:
            if fi in used_faces or sid in used_students:
                continue
            used_faces.add(fi)
            used_students.add(sid)
            matches.append({"student_id": sid, "confidence": round(sim, 4), "box": faces[fi].box})
        unknown = [{"box": f.box, "score": round(f.score, 3)} for i, f in enumerate(faces) if i not in used_faces]
        return {"faces_detected": len(faces), "matches": matches, "unknown_faces": unknown,
                "threshold": threshold, "model_version": MODEL_VERSION}


_engine: FaceEngine | None = None


def get_face_engine() -> FaceEngine:
    global _engine
    if _engine is None:
        from ..config import get_settings

        _engine = FaceEngine(get_settings().models_dir)
    return _engine


def to_bytes(vec: np.ndarray) -> bytes:
    return vec.astype(np.float32).tobytes()


def from_bytes(b: bytes) -> np.ndarray:
    return np.frombuffer(b, dtype=np.float32)
