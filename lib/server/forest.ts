import type { Activity } from "../types";
import modelJson from "./rf-model.json";

/**
 * Сургасан Random Forest-ийг (ml/models/model.pkl → ml/export_model.py → rf-model.json) Python-гүйгээр
 * ажиллуулна. scikit-learn-ий predict_proba-тай ижил дараалал, ижил тооцоо:
 *   мод бүр: X[f] (float32) <= босго (float64) бол зүүн, үгүй бол баруун → навчны магадлал
 *   ой:      модны магадлалуудыг дарааллаар нь нэмээд модны тоонд хуваана
 * ml/service.py-ийн адил: "transition" ангиллыг тусад нь авч, үлдсэнийг нормчилж, хамгийн өндрийг сонгоно.
 */
interface Tree {
  f: number[];
  t: number[];
  l: number[];
  r: number[];
  v: (number[] | 0)[];
}
interface ForestModel {
  format: number;
  name: string;
  classes: string[];
  window: number;
  nFeatures: number;
  trees: Tree[];
}

const model = modelJson as unknown as ForestModel;

/** ml/service.py-ийн CLASSES — тэнцсэн үед эхнийх нь сонгогдоно (Python max()-тай ижил) */
export const ACTIVITY_ORDER: Activity[] = ["sitting", "standing", "walking", "running", "lying", "fall"];

export const FOREST = {
  name: model.name,
  window: model.window,
  nFeatures: model.nFeatures,
  classes: model.classes,
};

/** Навчны магадлал (scikit-learn ≥1.4: tree_.value нь аль хэдийн нормчлогдсон) */
function treeProba(tree: Tree, x: Float32Array): number[] {
  let node = 0;
  while (tree.l[node] !== -1) node = x[tree.f[node]] <= tree.t[node] ? tree.l[node] : tree.r[node];
  return tree.v[node] as number[];
}

/** scikit-learn RandomForestClassifier.predict_proba (model.classes_ дарааллаар) */
export function forestProba(x: Float32Array): number[] {
  if (x.length !== model.nFeatures) throw new Error(`шинж чанар ${x.length} ≠ ${model.nFeatures}`);
  const acc = new Array<number>(model.classes.length).fill(0);
  for (const tree of model.trees) {
    const p = treeProba(tree, x);
    for (let i = 0; i < acc.length; i++) acc[i] += p[i];
  }
  return acc.map((s) => s / model.trees.length);
}

export interface ForestResult {
  activity: Activity;
  scores: Record<Activity, number>;
  transition: number;
}

/** ml/service.py-ийн /predict-ийн хариутай ижил */
export function forestPredict(x: Float32Array): ForestResult {
  const proba = forestProba(x);
  const scores = Object.fromEntries(ACTIVITY_ORDER.map((a) => [a, 0])) as Record<Activity, number>;
  let transition = 0;
  model.classes.forEach((cls, i) => {
    if (cls === "transition") transition = proba[i];
    else if (cls in scores) scores[cls as Activity] = proba[i];
  });
  let total = 0;
  for (const a of ACTIVITY_ORDER) total += scores[a];
  if (total > 0) for (const a of ACTIVITY_ORDER) scores[a] = scores[a] / total;
  let activity = ACTIVITY_ORDER[0];
  for (const a of ACTIVITY_ORDER) if (scores[a] > scores[activity]) activity = a;
  return { activity, scores, transition };
}
