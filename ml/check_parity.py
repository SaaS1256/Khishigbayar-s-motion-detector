"""
MotionCare — Python загвар ба веб серверийн (TypeScript) загвар ижил үр дүн өгч байгааг шалгах.

1) Энэ скрипт ml/data/*.csv-ийн бүх цонхыг (сервертэй адил 100 мс = 5 хэмжилт алхмаар) жинхэнэ
   Python загвараар (features.py + model.pkl, ml/service.py-тэй ижил дүрэм) ангилж reference гаргана.
2) Дараа нь:  npx tsx scripts/check-parity.ts   → TypeScript хувилбар ижил цонхнуудыг ангилж харьцуулна.

    python check_parity.py
"""
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from features import extract_features

HERE = Path(__file__).parent
CLASSES = ["sitting", "standing", "walking", "running", "lying", "fall"]
COLS = ["ax", "ay", "az", "gx", "gy", "gz"]
OUT = HERE / "parity_reference.json"


def main(step: int = 5):
    model = joblib.load(HERE / "models" / "model.pkl")
    model.n_jobs = 1
    window = int(getattr(model, "window_", 100))
    files = []
    total = 0
    for f in sorted((HERE / "data").glob("*.csv")):
        x = pd.read_csv(f)[COLS].to_numpy(np.float32)
        starts = list(range(0, len(x) - window + 1, step))
        feats = np.array([extract_features(x[i : i + window]) for i in starts])
        proba = model.predict_proba(feats) if len(feats) else []
        wins = []
        for i, fv, pr in zip(starts, feats, proba):
            act, scores = _from_proba(model, pr)
            wins.append({"start": i, "features": [float(v) for v in fv], "activity": act, "scores": scores})
        files.append({"file": f.name, "windows": wins})
        total += len(wins)
    OUT.write_text(json.dumps({"window": window, "step": step, "files": files}), encoding="utf-8")
    print(f"✓ {len(files)} файл, {total} цонх → {OUT.name}.  Одоо:  npx tsx scripts/check-parity.ts")


def _from_proba(model, proba):
    """ml/service.py-ийн /predict-тэй ижил дүрэм"""
    scores = {c: 0.0 for c in CLASSES}
    for cls, p in zip(model.classes_, proba):
        if str(cls) != "transition":
            scores[str(cls)] = float(p)
    total = sum(scores.values())
    if total > 0:
        scores = {c: v / total for c, v in scores.items()}
    return max(scores, key=scores.get), scores


if __name__ == "__main__":
    main()
