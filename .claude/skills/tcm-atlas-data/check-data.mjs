// 数据自检：改完 meridians.js / prescriptions.js 后运行
//   node .claude/skills/tcm-atlas-data/check-data.mjs
// 只查「引擎会因此出错或画错」的问题，不评判医学内容。
import { MERIDIANS, findPoint } from "../../../src/data/meridians.js";
import { PRESCRIPTIONS, CATEGORIES } from "../../../src/data/prescriptions.js";

const errors = [];
const warns = [];
const FACES = new Set(["F", "B", "L", "M", "U", "D"]);
const ANGLES = new Set(["直刺", "斜刺", "平刺", "点刺", "灸法"]);
const TOWARD = new Set(["上", "下", "前", "后", "内", "外"]);

const seen = new Map();
let pointCount = 0;
for (const m of MERIDIANS) {
  for (const key of ["id", "name", "organ", "element", "color", "flow", "summary"]) {
    if (!m[key]) errors.push(`经脉 ${m.id || m.name}: 缺 ${key}`);
  }
  if (!/^#[0-9a-f]{6}$/i.test(m.color || "")) errors.push(`经脉 ${m.id}: color 须为 #rrggbb`);

  for (const p of m.points) {
    pointCount++;
    const tag = `${m.id}/${p.code} ${p.name}`;
    if (seen.has(p.code)) errors.push(`${tag}: 穴位代码与 ${seen.get(p.code)} 重复`);
    seen.set(p.code, tag);

    if (!Array.isArray(p.pos) || p.pos.length !== 3 || p.pos.some((v) => typeof v !== "number")) {
      errors.push(`${tag}: pos 须为 [x, y, z] 三个数`);
      continue;
    }
    const [x, y, z] = p.pos;
    if (y < 0 || y > 1.02) errors.push(`${tag}: y=${y} 越界（脚底 0 → 头顶 1）`);
    if (x < 0) errors.push(`${tag}: x=${x} 为负。数据只记身体左侧（+x），右侧由引擎镜像`);
    if (x > 0.3) warns.push(`${tag}: x=${x} 偏大，确认不是按厘米填的`);
    if (Math.abs(z) > 0.2) warns.push(`${tag}: z=${z} 偏大`);
    const bilateral = p.bilateral ?? m.bilateral;
    if (!bilateral && x !== 0) warns.push(`${tag}: 居中穴位 x 应为 0（现为 ${x}）`);
    if (bilateral && x === 0) warns.push(`${tag}: 双侧穴位 x=0，左右两点会重叠`);

    if (!p.n && !FACES.has(p.face)) errors.push(`${tag}: 须给 face（F/B/L/M/U/D）或法向 n`);
    if (p.n && (p.n.length !== 3 || Math.hypot(...p.n) < 0.1)) errors.push(`${tag}: n 须为非零三维向量`);

    for (const key of ["pinyin", "location", "functions", "indications"]) {
      if (!p[key]) warns.push(`${tag}: 缺 ${key}`);
    }

    const nd = p.needling;
    if (!nd) { warns.push(`${tag}: 缺 needling，处方落针时按直刺 0.5 寸处理`); continue; }
    if (!ANGLES.has(nd.angle)) errors.push(`${tag}: needling.angle「${nd.angle}」不在 ${[...ANGLES].join("/")} 之列`);
    if (nd.angle !== "灸法") {
      if (typeof nd.deg !== "number" || nd.deg <= 0 || nd.deg > 90) errors.push(`${tag}: needling.deg 须在 (0, 90]`);
      if (typeof nd.cun !== "number" || nd.cun <= 0 || nd.cun > 4) errors.push(`${tag}: needling.cun 须为 (0, 4] 的数`);
      if (nd.deg < 88 && !nd.toward && !nd.towardPoint) warns.push(`${tag}: 斜刺/平刺未给 toward，引擎将默认向上`);
    }
    if (nd.toward && !TOWARD.has(nd.toward)) errors.push(`${tag}: needling.toward「${nd.toward}」须为 上下前后内外 之一`);
    if (nd.towardPoint && nd.towardPoint.length !== 3) errors.push(`${tag}: towardPoint 须为归一化坐标 [x, y, z]`);
  }
}

const rxIds = new Set();
const checkItems = (rx, where, items = []) => {
  for (const it of items) {
    if (it.noPoint) {
      if (!it.name) errors.push(`处方 ${rx.id} ${where}: noPoint 项须有 name`);
      continue;
    }
    if (!it.code) errors.push(`处方 ${rx.id} ${where}: 配穴项缺 code（无固定坐标的穴请用 { name, noPoint: true }）`);
    else if (!findPoint(it.code)) errors.push(`处方 ${rx.id} ${where}: 穴位 ${it.code} 不在 meridians.js 中`);
  }
};
for (const rx of PRESCRIPTIONS) {
  if (rxIds.has(rx.id)) errors.push(`处方 id 重复：${rx.id}`);
  rxIds.add(rx.id);
  if (!CATEGORIES.includes(rx.category)) errors.push(`处方 ${rx.id}: category「${rx.category}」不在 CATEGORIES 中，列表里不会显示`);
  for (const key of ["name", "summary", "treat", "method", "rationale"]) {
    if (!rx[key]) errors.push(`处方 ${rx.id}: 缺 ${key}（面板会显示 undefined）`);
  }
  if (!rx.main?.length) errors.push(`处方 ${rx.id}: 缺主穴 main`);
  checkItems(rx, "主穴", rx.main);
  (rx.patterns || []).forEach((p) => {
    if (!p.name || !p.signs) errors.push(`处方 ${rx.id}: 证型须有 name 与 signs`);
    checkItems(rx, `证型「${p.name}」`, p.add);
  });
  const whens = new Set();
  (rx.symptomatic || []).forEach((sy) => {
    if (whens.has(sy.when)) errors.push(`处方 ${rx.id}: 随症「${sy.when}」重复（when 被用作多选的键）`);
    whens.add(sy.when);
    checkItems(rx, `随症「${sy.when}」`, sy.add);
  });
}

for (const w of warns) console.log(`  提示  ${w}`);
for (const e of errors) console.log(`  错误  ${e}`);
console.log(`\n${MERIDIANS.length} 组经脉 · ${pointCount} 穴 · ${PRESCRIPTIONS.length} 方 —— ${errors.length} 个错误，${warns.length} 条提示`);
process.exit(errors.length ? 1 : 0);
