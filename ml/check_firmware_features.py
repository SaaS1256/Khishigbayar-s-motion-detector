"""
Firmware (ESP32) дээр тооцоолох шинж чанар Python-тэй ижил эсэхийг шалгана.

    python check_parity.py                       # parity_reference.json (Python)
    cd ../firmware/motioncare_c3/test
    g++ -O2 -std=c++17 -I.. features_test.cpp -o features_test
    ./features_test ../../../ml/data/*.csv > c_features.csv
    cd ../../../ml && python check_firmware_features.py ../firmware/motioncare_c3/test/c_features.csv
"""
import json
import sys
from pathlib import Path

import joblib
import numpy as np

HERE = Path(__file__).parent
CLASSES = ["sitting", "standing", "walking", "running", "lying", "fall"]


def main(path):
    ref = json.loads((HERE / "parity_reference.json").read_text(encoding="utf-8"))
    by = {(f["file"], w["start"]): w for f in ref["files"] for w in f["windows"]}
    model = joblib.load(HERE / "models" / "model.pkl")
    model.n_jobs = 1
    keys, feats = [], []
    for line in Path(path).read_text().splitlines():
        p = line.split(",")
        keys.append((p[0], int(p[1])))
        feats.append([float(v) for v in p[2:]])
    c = np.array(feats, dtype=np.float32)
    py = np.array([by[k]["features"] for k in keys], dtype=np.float32)
    exact = int((c[:, :42].view(np.uint32) == py[:, :42].view(np.uint32)).all(axis=1).sum())
    # -0.0 ба 0.0 нь модонд ижил → утгаар нь бас харьцуулна
    equal = int((c[:, :42] == py[:, :42]).all(axis=1).sum())
    arg = int((c[:, 42] == py[:, 42]).sum())
    rel = float(np.max(np.abs(c[:, 43:] - py[:, 43:]) / np.maximum(1e-12, np.abs(py[:, 43:]))))
    proba = model.predict_proba(c)
    same = 0
    for k, pr in zip(keys, proba):
        scores = {cl: 0.0 for cl in CLASSES}
        for cls, v in zip(model.classes_, pr):
            if str(cls) != "transition":
                scores[str(cls)] = float(v)
        same += max(scores, key=scores.get) == by[k]["activity"]
    n = len(keys)
    print(f"Firmware шинж чанар: {n} цонх")
    print(f"  1–42 утгаараа ижил: {equal}/{n} (бит түвшинд {exact}/{n})")
    print(f"  FFT: давамгай давтамж ижил {arg}/{n}, далайцын харьцангуй зөрүү ≤ {rel:.2e}")
    print(f"  Python загварын ангилал ижил: {same}/{n} ({100 * same / n:.3f}%)")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "../firmware/motioncare_c3/test/c_features.csv")
