import { createSurface, focusView } from "./surface.js";
import { createOverlay } from "./overlay.js";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from "three-mesh-bvh";
import { MERIDIANS, findPoint } from "./data/meridians.js";
import { PRESCRIPTIONS, PRESCRIPTION_INDEX, collectCodes } from "./data/prescriptions.js";
import { NeedleManager, inferMethod } from "./needles.js";
import { createStage } from "./stage.js";
import {
  initUI,
  showPointInfo,
  buildMeridianList,
  markSelectedPoint,
  buildPrescriptionList,
  showPrescription,
  hidePrescription,
  markSelectedRx,
  showNeedleRoster,
  setLoadingProgress,
  showTip,
} from "./ui.js";

// ---------------------------------------------------------------------------
// 场景基础
// ---------------------------------------------------------------------------
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const canvas = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.01, 100);
camera.position.set(0, 1.0, 3.0);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.target.set(0, 0.9, 0);

const clock = new THREE.Clock();

const stage = createStage({ renderer, scene, camera, controls });

// ---------------------------------------------------------------------------
// 全局状态
// ---------------------------------------------------------------------------
const state = {
  H: 1.0, // 模型身高 (世界单位)
  bodyMeshes: [], // 用于射线吸附的网格
  pointMeshes: [], // 体表标记 (含镜像)
  placements: new Map(), // code → [{ side, world, normal, point, meridian }]  供落针复用
  lineGroup: new THREE.Group(),
  flowMaterials: [],
  model: null,
  needles: null,
  activeMeridian: null,
  activePointKey: null,
  activeTab: "meridian",
  activeRx: null,
  activePattern: 0,
  activeSymptoms: [],
  needlesOn: true,
  stage,
};
scene.add(state.lineGroup);
state._labelsOn = true;
const overlay = createOverlay(state, camera);

// ---------------------------------------------------------------------------
// 载入人体模型
// ---------------------------------------------------------------------------
// 模型规格 (src/data/meridians.js 的归一化坐标系要求)：
//   · 直立、脚底在下，Y 为身高方向
//   · 面朝 +Z（正对镜头），身体左侧在 +X
// 铜人 (Tripo 生成) 原始朝向为 +X，故绕 Y 轴旋转 -90° 使其面朝 +Z。
// 换模型后需重新校准 surface.js 中的标志点和控制点。
const MODEL = {
  url: "models/atlas.glb",
  yawDeg: -90, // 绕 Y 轴旋转角度，使人物面朝 +Z
  bytes: 3064700, // 服务器不回 Content-Length 时（如 gzip）用于估算载入进度
};

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.load(
  MODEL.url,
  (gltf) => {
    const model = gltf.scene;
    state.model = model;
    scene.add(model);

    // 先摆正朝向，再量包围盒 —— 否则量到的是旋转前的宽深
    model.rotation.y = THREE.MathUtils.degToRad(MODEL.yawDeg);
    model.updateMatrixWorld(true);

    // 计算包围盒，缩放/居中：脚底落在 y=0，身高保留世界单位
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    state.H = size.y;
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;
    model.updateMatrixWorld(true);

    model.traverse((o) => {
      if (o.isMesh) {
        state.bodyMeshes.push(o);
        o.material = new THREE.MeshStandardMaterial({
          vertexColors: true,
          color: 0xad8051,
          metalness: 0.55,
          roughness: 0.54,
        });
        o.geometry.computeBoundsTree();
      }
    });

    stage.setHeight(state.H);

    buildAcupoints();
    state.needles = new NeedleManager(scene, state.H);

    buildMeridianList(MERIDIANS, { onSelectMeridian, onSelectPoint });
    buildPrescriptionList(PRESCRIPTIONS, { onSelectPrescription });

    state.refreshHighlight = applyHighlight;
    applyHighlight();
    document.getElementById("loading").classList.add("done");
  },
  // 模型：给出真实进度，免得用户对着一句「正在载入」干等
  (xhr) => setLoadingProgress(xhr.loaded / (xhr.total || MODEL.bytes)),
  (err) => {
    console.error(`模型载入失败：${MODEL.url}`, err);
    document.getElementById("loading").innerHTML =
      `<span class="load-error">模型载入失败：${MODEL.url}<br><br>` +
      `请确认 <code>public/models/</code> 下有站立人体 GLB，<br>` +
      `或修改 <code>src/main.js</code> 顶部的 <code>MODEL.url</code>。<br>` +
      `要求：直立、Y 为身高方向、面朝 +Z（可用 MODEL.yawDeg 校正朝向）。</span>`;
  },
);

// ---------------------------------------------------------------------------
// 构建穴位与经络连线
// ---------------------------------------------------------------------------
function faceNormal(p) {
  if (p.n) return new THREE.Vector3(p.n[0], p.n[1], p.n[2]).normalize();
  switch (p.face) {
    case "F":
      return new THREE.Vector3(0, 0, 1);
    case "B":
      return new THREE.Vector3(0, 0, -1);
    case "L":
      return new THREE.Vector3(1, 0, 0);
    case "M":
      return new THREE.Vector3(-1, 0, 0);
    case "U":
      return new THREE.Vector3(0, 1, 0);
    case "D":
      return new THREE.Vector3(0, -1, 0);
    default:
      return new THREE.Vector3(0, 0, 1);
  }
}

// 经气流注：一串沿经脉前行的光珠，头亮尾曳（彗尾），间距按经脉长度折算，
// 故长如膀胱经、短如心经，光珠的疏密与行速看起来一致。
function makeFlowMaterial(color, phase, beads) {
  const uniforms = {
    uColor: { value: color.clone() },
    uTime: { value: 0 },
    uOpacity: { value: 0.58 },
    uActive: { value: 1.0 },
    uPhase: { value: phase },
    uBeads: { value: beads },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uActive;
      uniform float uPhase;
      uniform float uBeads;
      varying vec2 vUv;

      void main() {
        float h = fract(vUv.x * uBeads - uTime * 0.22 + uPhase);

        float head = smoothstep(0.9, 1.0, h);
        vec3 glow=mix(uColor,vec3(1.),head*.65*uActive);
        gl_FragColor = vec4(glow, uOpacity);
        #include <colorspace_fragment>
      }
    `,
  });

  state.flowMaterials.push(material);
  return material;
}

function buildAcupoints() {
  const skin = createSurface(state.bodyMeshes, state.H);
  for (const m of MERIDIANS) {
    const color = new THREE.Color(m.color);
    const sides = m.bilateral ? [1, -1] : [0];

    for (const side of sides) {
      const linePts = [];
      for (const p of m.points) {
        // 单穴可覆盖经脉级的左右对称设定（如印堂居正中）
        const isBilateral = p.bilateral ?? m.bilateral;
        if (!isBilateral && side === -1) continue; // 正中穴只建一次
        const effSide = isBilateral ? side : 0;

        const pointKey = `${m.id}:${p.code}${isBilateral && side === -1 ? ":R" : ""}`;
        const normal = faceNormal(p);
        for (const { surface, marker } of skin.locate(p, effSide, normal)) {
          if (!p.offLine) linePts.push({ marker, code: p.code });
          if (!state.placements.has(p.code)) state.placements.set(p.code, []);
          state.placements.get(p.code).push({ side: effSide, world: surface, normal, point: p, meridian: m });
          state.pointMeshes.push({
            position: marker,
            userData: { meridian: m, point: p, pointKey, normal, side: effSide },
          });
        }
      }

      // 经络连线 (平滑曲线)；经外奇穴不成经，不画线
      if (!m.noLine && linePts.length > 1) {
        const curve = skin.path(linePts, side);
        const segments = Math.ceil((curve.getLength() / state.H) * 450);
        const geo = new THREE.TubeGeometry(curve, segments, state.H * 0.00155, 8, false);
        const beads = Math.max(1, Math.round(curve.getLength() / (state.H * 0.3)));
        const line = new THREE.Mesh(geo, makeFlowMaterial(color, 0, beads));
        line.userData = { meridianId: m.id };
        line.renderOrder = 3;
        state.lineGroup.add(line);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 拾取和绘制共用画布内的 CSS 像素，设备像素比只影响绘图分辨率。
// ---------------------------------------------------------------------------

let hovered = null;

const pointerPx = { x: 0, y: 0, inside: false };
let press = null;

function onPointerMove(e) {
  const rect = canvas.getBoundingClientRect();
  pointerPx.x = e.clientX - rect.left;
  pointerPx.y = e.clientY - rect.top;
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) press.drag = true;
  pointerPx.inside = e.pointerType !== "touch" && !e.buttons;
  if (hovered) showTip(hovered.userData, pointerPx.x, pointerPx.y);
}

function pickPoint() {
  return overlay.pick(pointerPx.x, pointerPx.y);
}

canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerleave", () => {
  pointerPx.inside = false;
});
canvas.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary || e.button !== 0) {
    press = null;
    return;
  }
  onPointerMove(e);
  // 自转或惯性未停时，锁定按下瞬间所见的穴位。
  press = { x: e.clientX, y: e.clientY, obj: pickPoint(), drag: false };
});
canvas.addEventListener("pointercancel", () => {
  press = null;
});
canvas.addEventListener("click", (e) => {
  const down = press;
  press = null;
  if (!down || down.drag || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  onPointerMove(e);
  const obj = down.obj;
  if (obj?.visible && !state.hideDots) {
    state.rightSide = obj.userData.side === -1;
    selectPoint(obj.userData.meridian, obj.userData.point);
    focusPoint(obj.userData.pointKey);
  }
});

// ---------------------------------------------------------------------------
// 经络/穴位选择联动
// ---------------------------------------------------------------------------
function onSelectMeridian(id) {
  state.activeMeridian = state.activeMeridian === id ? null : id;
  state.rightSide = false;
  document.getElementById("info-panel").classList.add("hidden");

  state.activePointKey = null;
  markSelectedPoint(null);
  applyHighlight();
  if (state.activeMeridian) faceMeridian(state.activeMeridian);
  else stage.setView("front");
}

// 从列表 / 处方芯片选穴：镜头飞过去（穴在背后也看得见）
function onSelectPoint(meridian, point) {
  state.rightSide = !!(
    state.rightSide &&
    (point.bilateral ?? meridian.bilateral) &&
    meridian.id === state.activeMeridian
  );
  selectPoint(meridian, point);
  focusPoint(state.activePointKey + (state.rightSide ? ":R" : ""));
}

// 同步图谱选择、侧栏与详情
function selectPoint(meridian, point) {
  if (innerWidth <= 1050) appEl.classList.add("sidebar-collapsed");
  if (stage.rig.autoRotate) document.querySelector("#vb-rotate").click();
  state.activeMeridian = meridian.id;
  state.activePointKey = `${meridian.id}:${point.code}`;
  markSelectedPoint(state.activePointKey);
  if (!state.activeRx && document.querySelector("#search").value) {
    const row = document.querySelector(".point-row.selected");
    if (row?.hidden) document.querySelector("#search").value = "";
  }
  showPointInfo(meridian, point, state);
  applyHighlight();
}

// pointKey 形如 "LU:LU1"，镜像侧为 "LU:LU1:R"。
// 不可用 startsWith 判断：LU1 会把 LU10、LU11 一并算进去。
function isPointKey(key, active) {
  return Boolean(active) && (key === active || key === `${active}:R`);
}

function focusPoint(pointKey) {
  const mesh = state.pointMeshes.find((m) => m.userData.pointKey === pointKey);
  if (!mesh) return;
  const { direction, dist } = focusView(
    state.bodyMeshes,
    mesh.position,
    mesh.userData.normal,
    mesh.userData.side,
    state.H,
  );
  stage.flyTo(mesh.position, direction, dist);
}

// 选经：转到该经所行的那一面（膀胱经、督脉在背，胆经在侧）
function faceMeridian(id) {
  const dir = new THREE.Vector3();
  for (const m of state.pointMeshes) {
    if (m.userData.meridian.id === id && m.userData.side >= 0) dir.add(m.userData.normal);
  }
  dir.y = 0;
  if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
  dir.normalize();
  dir.y = 0.1;
  if (id === "EX") stage.setView("front");
  else stage.flyTo(stage.home.target, dir, stage.home.dist);
}

function applyHighlight() {
  const active = state.activeMeridian;
  const activePoint = state.activePointKey;
  const rxCodes = state.rxCodeSet;
  const m = MERIDIANS.find((m) => m.id === active);
  const title = state.activeRx ? PRESCRIPTION_INDEX.get(state.activeRx).name : m?.name || "全身总览";
  const subtitle = state.activeRx
    ? "针灸方 · 配穴示意"
    : m
      ? "收录 " + m.points.length + " 穴" + (m.flow === "—" ? "" : " · " + m.flow)
      : "十四经 · 经外奇穴";
  document.querySelector("#status strong").textContent = title;
  document.querySelector("#status small").textContent = subtitle;
  document.querySelector("#all").classList.toggle("on", !active);
  document.querySelectorAll(".meridian-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.id === active);
    el.querySelector("button").setAttribute(
      "aria-expanded",
      el.dataset.id === active || !!document.querySelector("#search").value,
    );
  });
  state.filter?.();
  const summary = document.getElementById("overview");
  summary.hidden = !m || !!activePoint || !!rxCodes;
  if (!summary.hidden) {
    summary.open = false;
    summary.innerHTML = "<summary>循行与要点</summary><p>" + m.summary + "</p>";
  }
  if (activePoint && !rxCodes)
    document.querySelector(".point-row.selected")?.scrollIntoView({ block: "nearest" });
  overlay.invalidate();

  for (const child of state.pointMeshes) {
    const { meridian, point, pointKey } = child.userData;
    child.visible = rxCodes ? rxCodes.has(point.code) : !active || active === meridian.id;
    child.selected = isPointKey(pointKey, activePoint);
  }
  for (const line of state.lineGroup.children) {
    // 处方模式下只保留本方所涉经脉的连线（淡显），以见「循经取穴」之意
    if (rxCodes) {
      const on = state.rxMeridianSet?.has(line.userData.meridianId) ?? false;
      line.visible = on;
      line.material.uniforms.uOpacity.value = 0.34;
      line.material.uniforms.uActive.value = on ? 1.0 : 0.0;
      continue;
    }
    const on = !active || line.userData.meridianId === active;
    line.visible = on;
    line.material.uniforms.uOpacity.value = !active ? 0.88 : activePoint ? 0.73 : 1;
    line.material.uniforms.uActive.value = active && on ? 1.0 : 0.0;
  }
}

function onSelectPrescription(rxId) {
  if (state.activeRx === rxId) {
    clearPrescription();
    return;
  }
  if (innerWidth <= 1050) appEl.classList.add("sidebar-collapsed");
  stage.setView("front");
  state.activeRx = rxId;
  state.activePattern = 0;
  state.activeSymptoms = [];
  markSelectedRx(rxId);
  renderPrescription();
}

function onSelectPattern(idx) {
  state.activePattern = state.activePattern === idx ? -1 : idx;
  renderPrescription();
}

function onToggleSymptom(when) {
  const i = state.activeSymptoms.indexOf(when);
  if (i >= 0) state.activeSymptoms.splice(i, 1);
  else state.activeSymptoms.push(when);
  renderPrescription();
}

function clearPrescription() {
  document.getElementById("info-panel").classList.add("hidden");
  state.activeMeridian = null;
  state.activePointKey = null;
  stage.setView("front");
  state.activeRx = null;
  state.activePattern = 0;
  state.activeSymptoms = [];
  state.rxCodeSet = null;
  state.rxMeridianSet = null;
  state.needles?.clear();
  markSelectedRx(null);
  hidePrescription();
  showNeedleRoster([], "");
  applyHighlight();
}

function renderPrescription() {
  const rx = PRESCRIPTION_INDEX.get(state.activeRx);
  if (!rx) return;

  showPrescription(rx, state);

  const items = collectCodes(rx, state.activePattern, state.activeSymptoms);
  state.rxCodeSet = new Set(items.map((i) => i.code));
  state.rxMeridianSet = new Set(items.map((i) => findPoint(i.code)?.meridian.id).filter(Boolean));
  state.activeMeridian = null;
  state.activePointKey = null;
  markSelectedPoint(null);
  applyHighlight();

  // 落针（禁针只灸之穴改置艾炷）
  state.needles?.clear();
  const patMethod = rx.patterns?.[state.activePattern]?.method || rx.method || "";
  for (const it of items) {
    const found = findPoint(it.code);
    if (!found) continue;
    const placements = state.placements.get(it.code) || [];
    it.method = inferMethod(`${patMethod} ${it.note || ""}`, found.point);
    // No reliable direction is specified for the catalogue's puncture-only entries.
    if (
      it.method !== "灸" &&
      found.point.needling?.angle === "点刺" &&
      !found.point.needling.toward &&
      !found.point.needling.towardPoint
    ) {
      it.markerOnly = true;
      continue;
    }
    for (const pl of placements) {
      state.needles.insert({
        point: pl.point,
        meridian: pl.meridian,
        skinPos: pl.world,
        normal: pl.normal,
        side: pl.side,
        method: it.method,
        role: it.role,
        note: it.note,
      });
    }
  }
  showNeedleRoster(items, rx.name);
}

// 侧栏与右侧面板占掉的屏幕：告知舞台，让铜人居于余下区域正中
const appEl = document.getElementById("app");
const insetEls = ["sidebar", "info-panel", "rx-panel"].map((id) => document.getElementById(id));
function measureInsets() {
  const w = window.innerWidth,
    h = window.innerHeight;
  const ins = { left: 0, right: 0, top: w <= 760 ? 96 : 72, bottom: w <= 760 ? 64 : 82 };
  for (const el of insetEls) {
    const r = el.getBoundingClientRect();
    if (!r.width || r.right <= 0 || r.left >= w || r.bottom <= 0 || r.top >= h) continue;
    if (w <= 760) {
      if (el.id !== "sidebar") ins.bottom = h - r.top + 54;
    } else if (r.width > w * 0.7) {
      // 窄屏：面板横贯上下
      if (r.top < h / 2) ins.top = Math.max(ins.top, r.bottom);
      else ins.bottom = Math.max(ins.bottom, h - r.top);
    } else if (el.id === "sidebar") ins.left = Math.max(ins.left, r.right);
    else ins.right = Math.max(ins.right, w - r.left);
  }
  return ins;
}

// ---------------------------------------------------------------------------
// UI 钩子
// ---------------------------------------------------------------------------
initUI(state, {
  onSelectMeridian,
  onSelectPoint,
  focusSide: (right) => focusPoint(state.activePointKey + (right ? ":R" : "")),
  onSelectPrescription,
  onSelectPattern,
  onToggleSymptom,
  onClearPrescription: clearPrescription,
  closeInfo() {
    document.getElementById("info-panel").classList.add("hidden");
    state.activePointKey = null;
    markSelectedPoint(null);
    if (state.activeRx) {
      state.activeMeridian = null;
      document.getElementById("rx-panel").classList.remove("hidden");
      stage.setView("front");
    } else if (state.activeMeridian) faceMeridian(state.activeMeridian);
    applyHighlight();
  },
  onToggleNeedles: (v) => {
    state.needlesOn = v;
    state.needles?.setVisible(v);
  },
  onView: (name) => {
    if (name === "home") {
      document.getElementById("search").value = "";
      if (stage.rig.autoRotate) document.querySelector("#vb-rotate").click();
      markSelectedPoint(null);
      clearPrescription();
    } else stage.setView(name);
  },
  onAutoRotate: (v) => {
    stage.rig.autoRotate = v;
  },
});

// ---------------------------------------------------------------------------
// 渲染循环
// ---------------------------------------------------------------------------
function animate() {
  requestAnimationFrame(animate);
  frame();
}

function frame(forceDt) {
  // getDelta() 会顺带累加 elapsedTime，故须先取 delta 再读 elapsed，
  // 否则 getElapsedTime() 已消费掉本帧增量，dt 恒为 0、进针动画不会推进。
  const dt = forceDt ?? Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;
  const ratio = Math.min(window.devicePixelRatio, 2);
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);

  for (const material of state.flowMaterials) {
    material.uniforms.uTime.value = elapsed;
  }
  const ins = measureInsets();
  stage.setInsets(ins);
  // 视角条与铜人共用一条中轴
  const shift = Math.round((ins.left - ins.right) / 2);
  if (shift !== state._shift) {
    state._shift = shift;
    appEl.style.setProperty("--stage-shift", `${shift}px`);
  }
  stage.update(elapsed, dt);
  state.needles?.update(elapsed, dt);

  overlay.render(ins);
  // hover 高亮 + 穴名浮签
  const obj = pointerPx.inside && !stage.isFlying() ? pickPoint() : null;
  if (obj !== hovered) {
    hovered = obj;
    overlay.hover(obj);
    showTip(hovered?.userData || null, pointerPx.x, pointerPx.y);
    canvas.style.cursor = obj ? "pointer" : "";
  }
  // A stationary overview has no animated geometry. Leave its GPU buffer alone.
  const signature = [
    ratio,
    ...camera.matrixWorld.elements,
    ...camera.projectionMatrix.elements,
    innerWidth,
    innerHeight,
    state.model?.visible,
    state.bodyMeshes[0]?.material.metalness,
    state.lineGroup.visible,
    state.activeMeridian,
    state.activeRx,
  ].join(",");
  if (signature !== state.lastRender || state.activeRx || (state.activeMeridian && state.lineGroup.visible)) {
    stage.render();
    state.lastRender = signature;
  }
}
animate();

window.addEventListener("resize", () => stage.resize(window.innerWidth, window.innerHeight));

if (import.meta.env.DEV) window.__atlas = { state, scene, camera, renderer, frame }; // 仅开发期调试用

export { state };
