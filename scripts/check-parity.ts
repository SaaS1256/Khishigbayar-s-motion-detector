/**
 * Веб серверийн TypeScript загвар (lib/server/features.ts + forest.ts) нь Python загвартай
 * (ml/features.py + model.pkl) ижил үр дүн өгч байгааг шалгана.
 *
 *   cd ml && python check_parity.py      # Python reference үүсгэнэ
 *   npx tsx scripts/check-parity.ts      # TypeScript-ээр ижил цонхнуудыг ангилж харьцуулна
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { extractFeatures, N_FEATURES } from "../lib/server/features";
import { forestPredict, FOREST } from "../lib/server/forest";

interface RefWin { start: number; features: number[]; activity: string; scores: Record<string, number> }
interface Ref { window: number; step: number; files: { file: string; windows: RefWin[] }[] }

const ML = path.join(__dirname, "..", "ml");
const ref = JSON.parse(readFileSync(path.join(ML, "parity_reference.json"), "utf8")) as Ref;
if (ref.window !== FOREST.window) throw new Error(`цонх зөрж байна: Python ${ref.window}, TS ${FOREST.window} — export_model.py-г дахин ажиллуул`);

function readCsv(file: string) {
  const [head, ...lines] = readFileSync(path.join(ML, "data", file), "utf8").trim().split(/\r?\n/);
  const cols = head.split(",");
  const ix = (c: string) => cols.indexOf(c);
  return lines.map((l) => {
    const v = l.split(",");
    return { ax: +v[ix("ax")], ay: +v[ix("ay")], az: +v[ix("az")], gx: +v[ix("gx")], gy: +v[ix("gy")], gz: +v[ix("gz")] };
  });
}

let windows = 0, labelSame = 0, exact42 = 0, argDiff = 0, maxScoreDiff = 0, maxFftRel = 0;
const diffs: string[] = [];
for (const f of ref.files) {
  const rows = readCsv(f.file);
  for (const w of f.windows) {
    const feats = extractFeatures(rows.slice(w.start, w.start + ref.window));
    let same = true;
    for (let i = 0; i < 42; i++) if (feats[i] !== Math.fround(w.features[i])) same = false;
    if (same) exact42++;
    if (feats[42] !== w.features[42]) argDiff++;
    for (let i = 43; i < N_FEATURES; i++) {
      const a = w.features[i];
      maxFftRel = Math.max(maxFftRel, Math.abs(a - feats[i]) / Math.max(1e-12, Math.abs(a)));
    }
    const p = forestPredict(feats);
    windows++;
    if (p.activity === w.activity) labelSame++;
    else diffs.push(`${f.file} @${w.start}: Python=${w.activity} TS=${p.activity}`);
    for (const k of Object.keys(w.scores)) maxScoreDiff = Math.max(maxScoreDiff, Math.abs(w.scores[k] - p.scores[k as keyof typeof p.scores]));
  }
}

console.log(`Загвар: ${FOREST.name}, ${ref.files.length} файл, ${windows} цонх`);
console.log(`  Шинж чанар 1–42 бит түвшинд ижил: ${exact42}/${windows}`);
console.log(`  FFT: давамгай давтамж ижил ${windows - argDiff}/${windows}, далайцын хамгийн их харьцангуй зөрүү ${maxFftRel.toExponential(2)}`);
console.log(`  Ангилал ижил: ${labelSame}/${windows} (${((100 * labelSame) / windows).toFixed(3)}%)`);
console.log(`  Магадлалын хамгийн их зөрүү: ${maxScoreDiff.toExponential(2)}`);
for (const d of diffs.slice(0, 20)) console.log("  ≠ " + d);
process.exit(labelSame === windows ? 0 : 1);
