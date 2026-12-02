"""Download the pretrained face models (OpenCV Zoo) and verify SHA-256.

Usage:  python scripts/download_models.py
"""
import hashlib
import sys
import urllib.request
from pathlib import Path

BASE = "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models"
MODELS = {
    "face_detection_yunet_2023mar.onnx": (
        f"{BASE}/face_detection_yunet/face_detection_yunet_2023mar.onnx",
        "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"),
    "face_recognition_sface_2021dec.onnx": (
        f"{BASE}/face_recognition_sface/face_recognition_sface_2021dec.onnx",
        "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79"),
}
DEST = Path(__file__).resolve().parent.parent / "ml_models"


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    DEST.mkdir(exist_ok=True)
    for name, (url, digest) in MODELS.items():
        path = DEST / name
        if path.exists() and sha256(path) == digest:
            print(f"ok      {name}")
            continue
        print(f"fetch   {name} ...")
        urllib.request.urlretrieve(url, path)
        if sha256(path) != digest:
            path.unlink()
            print(f"ERROR   checksum mismatch for {name}")
            return 1
        print(f"ok      {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
