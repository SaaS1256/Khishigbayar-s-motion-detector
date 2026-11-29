"""
MotionCare — сургасан Random Forest загварыг (models/model.pkl) веб сервер уншдаг JSON болгоно.

Веб сервер (Next.js, Vercel) Python ажиллуулдаггүй тул модуудыг JSON-оор авч TypeScript дээр
(lib/server/forest.ts) яг ижил дүрмээр ажиллуулна: мод бүр, босго бүр, навчны магадлал бүр өөрчлөгдөхгүй.

Ажиллуулах (train2.py үүнийг сургалтын төгсгөлд автоматаар дуудна):
    python export_model.py
Гаралт: ../lib/server/rf-model.json
"""
import hashlib
import json
from pathlib import Path

import joblib
import numpy as np

HERE = Path(__file__).parent
MODEL_PATH = HERE / "models" / "model.pkl"
OUT_PATH = HERE.parent / "lib" / "server" / "rf-model.json"


def _num(v: float):
    # Python repr нь double-ийг яг буцаан сэргээх хамгийн богино бичлэг → JSON-оос алдагдалгүй уншигдана
    v = float(v)
    return int(v) if v.is_integer() and abs(v) < 2**53 else v


def export(model=None, out_path: Path = OUT_PATH, model_path: Path = MODEL_PATH) -> Path:
    if model is None:
        model = joblib.load(model_path)
    window = int(getattr(model, "window_", 100))
    trees = []
    for est in model.estimators_:
        t = est.tree_
        leaf = t.children_left == -1
        trees.append(
            {
                "f": [int(v) if not lf else -1 for v, lf in zip(t.feature, leaf)],
                "t": [_num(v) if not lf else 0 for v, lf in zip(t.threshold, leaf)],
                "l": [int(v) for v in t.children_left],
                "r": [int(v) for v in t.children_right],
                # Навчинд л магадлал (ангилал тус бүрийн жин) хадгална
                "v": [[_num(x) for x in t.value[i, 0, :]] if leaf[i] else 0 for i in range(t.node_count)],
            }
        )
    digest = hashlib.sha256(model_path.read_bytes()).hexdigest()[:12] if model_path.exists() else None
    data = {
        "format": 1,
        "name": f"random-forest-{window / 50:g}s",
        "classes": [str(c) for c in model.classes_],
        "window": window,
        "nFeatures": int(model.n_features_in_),
        "source": {"file": model_path.name, "sha256": digest, "trees": len(trees)},
        "trees": trees,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    kb = out_path.stat().st_size / 1024
    print(f"✓ {len(trees)} мод → {out_path} ({kb:.0f} KB, цонх {window} хэмжилт)")
    return out_path


if __name__ == "__main__":
    export()
