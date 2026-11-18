import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from "three-mesh-bvh";
import { MERIDIANS, findPoint } from "./data/meridians.js";
import { PRESCRIPTIONS, PRESCRIPTION_INDEX, collectCodes } from "./data/prescriptions.js";
import { NeedleManager, inferMethod } from "./needles.js";
import { createStage } from "./stage.js";
import {
  initUI, showPointInfo, buildMeridianList, markSelectedPoint,
  buildPrescriptionList, showPrescription, hidePrescription, markSelectedRx, showNeedleRoster,
  setLoadingProgress, showTip,
} from "./ui.js";

// ---------------------------------------------------------------------------
// 场景基础
// ---------------------------------------------------------------------------
// 铜人为高模（约 191 万三角面），裸射线吸附 132 穴需数十秒并冻结主线程，
// 故为其几何建立 BVH 加速结构，吸附耗时降至毫秒级。
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const canvas = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f0d0a);
scene.fog = new THREE.FogExp2(0x0f0d0a, 0.085);

const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.01, 100);
camera.position.set(0, 1.0, 3.0);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.07;
controls.target.set(0, 0.9, 0);

const clock = new THREE.Clock();

// 环境反射、布光、台座、辉光后期与镜头运动都在 stage.js
const stage = createStage({ renderer, scene, camera, controls });

// ---------------------------------------------------------------------------
// 全局状态
// ---------------------------------------------------------------------------
const state = {
  H: 1.0,                 // 模型身高 (世界单位)
  bodyMeshes: [],         // 用于射线吸附的网格
  pointMeshes: [],        // 所有穴位 mesh (含镜像)
  placements: new Map(),  // code → [{ side, world, normal, point, meridian }]  供落针复用
  lineGroup: new THREE.Group(),
  pointGroup: new THREE.Group(),
  labelGroup: new THREE.Group(),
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
scene.add(state.lineGroup, state.pointGroup, state.labelGroup);
state._labelsOn = false;

// ---------------------------------------------------------------------------
// 载入人体模型
// ---------------------------------------------------------------------------
// 模型规格 (src/data/meridians.js 的归一化坐标系要求)：
//   · 直立、脚底在下，Y 为身高方向
//   · 面朝 +Z（正对镜头），身体左侧在 +X
// 铜人 (Tripo 生成) 原始朝向为 +X，故绕 Y 轴旋转 -90° 使其面朝 +Z。
// 换模型时若人物侧身或背对，改这里的 MODEL 配置即可，无须动穴位数据。
const MODEL = {
  url: "models/3D铜人.glb",
  yawDeg: -90,   // 绕 Y 轴旋转角度，使人物面朝 +Z
  bytes: 62.7e6, // 服务器不回 Content-Length 时（如 gzip）用于估算载入进度
};

const loader = new GLTFLoader();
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
        // 铜人自带 basecolor / 粗糙度 / 法线三张贴图，须全部保留：
        // 肌理与铸造痕都在法线和粗糙度里，只留底色贴图便成了一尊光滑的塑料人。
        // 金属度不取贴图而统一给高值，配合环境反射才有「铜」的质感。
        const src = o.material || {};
        const aniso = renderer.capabilities.getMaxAnisotropy();
        for (const t of [src.map, src.normalMap, src.roughnessMap]) if (t) t.anisotropy = aniso;
        o.material = new THREE.MeshPhysicalMaterial({
          map: src.map || null,
          normalMap: src.normalMap || null,
          normalScale: new THREE.Vector2(1.15, 1.15),
          roughnessMap: src.roughnessMap || null,
          color: src.map ? 0xe2a565 : 0xc98a45,
          roughness: src.roughnessMap ? 0.78 : 0.42,
          metalness: 0.82,
          clearcoat: 0.12,
          clearcoatRoughness: 0.45,
          emissive: 0x2a1608,
          emissiveIntensity: 0.25,
        });
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        o.renderOrder = -1;
        // BVH：把 132 穴的体表吸附从数十秒降到毫秒
        o.geometry.computeBoundsTree();
      }
    });

    stage.setHeight(state.H);

    buildLimbProfile();   // 须在建穴之前：四肢穴的吸附依赖肢体中心线
    buildAcupoints();
    state.needles = new NeedleManager(scene, state.H);

    buildMeridianList(MERIDIANS, { onSelectMeridian, onSelectPoint });
    buildPrescriptionList(PRESCRIPTIONS, { onSelectPrescription });

    state.refreshHighlight = applyHighlight;
    applyHighlight();
    document.getElementById("loading").classList.add("done");
  },
  // 模型 60MB：给出真实进度，免得用户对着一句「正在载入」干等
  (xhr) => setLoadingProgress(xhr.loaded / (xhr.total || MODEL.bytes)),
  (err) => {
    console.error(`模型载入失败：${MODEL.url}`, err);
    document.getElementById("loading").innerHTML =
      `<span class="load-error">模型载入失败：${MODEL.url}<br><br>` +
      `请确认 <code>public/models/</code> 下有站立人体 GLB，<br>` +
      `或修改 <code>src/main.js</code> 顶部的 <code>MODEL.url</code>。<br>` +
      `要求：直立、Y 为身高方向、面朝 +Z（可用 MODEL.yawDeg 校正朝向）。</span>`;
  }
);

// ---------------------------------------------------------------------------
// 构建穴位与经络连线
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
raycaster.firstHitOnly = true; // three-mesh-bvh：只取最近命中，吸附与拾取都只需最近点

function faceNormal(p) {
  if (p.n) return new THREE.Vector3(p.n[0], p.n[1], p.n[2]).normalize();
  switch (p.face) {
    case "F": return new THREE.Vector3(0, 0, 1);
    case "B": return new THREE.Vector3(0, 0, -1);
    case "L": return new THREE.Vector3(1, 0, 0);
    case "M": return new THREE.Vector3(-1, 0, 0);
    case "U": return new THREE.Vector3(0, 1, 0);
    case "D": return new THREE.Vector3(0, -1, 0);
    default:  return new THREE.Vector3(0, 0, 1);
  }
}

const HAND_MERIDIANS = new Set(["LU", "LI", "HT", "SI", "PC", "TE"]);
const FOOT_MERIDIANS = new Set(["ST", "SP", "BL", "KI", "GB", "LR"]);

function mirrorPos(point, side) {
  const mirror = side === 0 ? 1 : side;
  return [point.pos[0] * mirror, point.pos[1], point.pos[2]];
}

// ---------------------------------------------------------------------------
// 肢体剖面：把四肢穴位吸附到「正确的那条肢体」上
//
// 躯干穴由「高度 + 旁开几寸」定位，其绝对 x 有意义，故仍按数据坐标沿法向吸附。
// 四肢穴不然 —— 它由「沿肢体向下多远 + 朝哪一侧（前/后/内/外）」决定，
// 肢体本身的绝对 x/z 取决于模型摆的姿势。铜人两臂外张、离开躯干，
// 若仍按数据里那套「两臂贴身」的绝对 x 吸附，射线会落进腋下的空隙，
// 甚至穿到对侧去（悬钟一度被吸到 x=-0.055 的另一条腿上，涌泉被吸到膝内侧）。
// 故先从网格量出每个高度上各条肢体的中心线，再自中心线沿法向射出取体表点：
// 射线必过中心线，而中心线在肢体之内，命中即为该肢体在该方向上的体表。
// ---------------------------------------------------------------------------
const LIMB_BANDS = 150;

function buildLimbProfile() {
  const H = state.H;
  const bands = Array.from({ length: LIMB_BANDS }, () => [[], []]); // [左(+x), 右(-x)]
  const v = new THREE.Vector3();

  for (const mesh of state.bodyMeshes) {
    mesh.updateMatrixWorld(true);
    const pos = mesh.geometry.attributes.position;
    const step = Math.max(1, Math.floor(pos.count / 500000)); // 高模降采样；手指等细部需足够采样密度
    for (let i = 0; i < pos.count; i += step) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      const b = Math.floor((v.y / H) * LIMB_BANDS);
      if (b < 0 || b >= LIMB_BANDS) continue;
      const xn = v.x / H, zn = v.z / H;
      if (xn > 0.004) bands[b][0].push([xn, zn]);
      else if (xn < -0.004) bands[b][1].push([-xn, zn]); // 镜像到正侧，统一处理
    }
  }

  // 每层按 x 方向的间隙切分团块（躯干 / 手臂 / 腿），记录各团块中心
  state.limbProfile = bands.map((sides) =>
    sides.map((pts) => {
      if (pts.length < 30) return [];
      pts.sort((a, b) => a[0] - b[0]);
      const groups = [];
      let cur = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        if (pts[i][0] - pts[i - 1][0] > 0.012) { groups.push(cur); cur = []; }
        cur.push(pts[i]);
      }
      groups.push(cur);
      return groups.filter((g) => g.length >= 6).map((g) => {
        let sx = 0, sz = 0;
        for (const [x, z] of g) { sx += x; sz += z; }
        return { cx: sx / g.length, cz: sz / g.length };
      });
    })
  );
}

function groupsAt(band, side) {
  return state.limbProfile?.[band]?.[side === -1 ? 1 : 0] || [];
}

// which: 'arm' 取最外侧团块（须已与躯干分离），'leg' 取最内侧团块。
// 数据里的高度与模型未必分毫不差（如中指尖数据为 0.385、铜人止于约 0.39），
// 故本层找不到时向邻近层搜索若干带，避免整只手的穴位跌回大腿。
function limbCenter(yn, side, which) {
  const band0 = Math.floor(yn * LIMB_BANDS);
  const need = which === "arm" ? 2 : 1;
  for (const d of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
    const b = band0 + d;
    if (b < 0 || b >= LIMB_BANDS) continue;
    const groups = groupsAt(b, side);
    if (groups.length < need) continue;
    const g = which === "arm" ? groups[groups.length - 1] : groups[0];
    const s = side === -1 ? -1 : 1;
    // y 用实际找到的层高，确保射线确实穿过该层的肢体
    const y = ((b + 0.5) / LIMB_BANDS) * state.H;
    return new THREE.Vector3(g.cx * s * state.H, y, g.cz * state.H);
  }
  return null;
}

// 该穴是否属四肢（肩、髋等仍算躯干，其旁开尺寸有意义）
function limbKind(meridian, point) {
  const y = point.pos[1];
  if (point.code === "EX-UE8") return "arm";              // 外劳宫在手背
  if (HAND_MERIDIANS.has(meridian.id) && y <= 0.65) return "arm";
  if (FOOT_MERIDIANS.has(meridian.id) && y <= 0.46) return "leg";
  return null;
}

// 借 BVH 求离目标点最近的体表点（射线穿空时的兜底）
const _local = new THREE.Vector3();
function nearestSurface(worldTarget) {
  let best = null, bestDist = Infinity;
  for (const mesh of state.bodyMeshes) {
    const tree = mesh.geometry.boundsTree;
    if (!tree) continue;
    _local.copy(worldTarget);
    mesh.worldToLocal(_local);
    const hit = tree.closestPointToPoint(_local, {});
    if (!hit) continue;
    const w = mesh.localToWorld(hit.point.clone());
    const d = w.distanceTo(worldTarget);
    if (d < bestDist) { bestDist = d; best = w; }
  }
  return best;
}

// 将归一化坐标映射为世界坐标，并尝试吸附到模型表面。
// 返回两个位置：
//   marker  —— 略浮出体表，供穴位标记球/光环/名牌使用（避免与皮肤 z-fighting）
//   surface —— 真实体表交点，供毫针进针点使用。
// 二者必须分开：若毫针也用外浮的 marker 作进针点，平刺(15°)针尖下沉量
// sin(15°)×深度 小于外浮量，针便会整支悬在皮肤之上，不成其为「沿皮刺」。
function placeOnSurface(pos, normal, options = {}) {
  const H = state.H;
  const world = new THREE.Vector3(pos[0] * H, pos[1] * H, pos[2] * H);

  if (options.snap === false) {
    return { marker: world.clone().addScaledVector(normal, H * 0.006), surface: world.clone() };
  }

  // 四肢：自该肢体中心线沿法向射出，射线必过中心线，故取到的是该肢体在该方向上的体表。
  if (options.base && state.bodyMeshes.length) {
    const n = normal.clone();
    const origin = options.base.clone().addScaledVector(n, H * 0.09);
    raycaster.set(origin, n.clone().multiplyScalar(-1));
    raycaster.far = H * 0.2;
    const hits = raycaster.intersectObjects(state.bodyMeshes, true);
    if (hits.length) {
      const surface = hits[0].point.clone();
      return { marker: surface.clone().addScaledVector(n, H * 0.004), surface };
    }
    // 指端处横截面是破碎的（手指之间有空隙），中心线可能恰好落在指缝里，
    // 射线便穿空而过。此时退求离「中心线略朝法向外」最近的体表点。
    const near = nearestSurface(options.base.clone().addScaledVector(n, H * 0.03));
    if (near) return { marker: near.clone().addScaledVector(n, H * 0.004), surface: near };
  }

  if (state.bodyMeshes.length) {
    const n = normal.clone();
    const origin = world.clone().add(n.clone().multiplyScalar(H * 0.4));
    raycaster.set(origin, n.clone().multiplyScalar(-1));
    raycaster.far = H * 0.8;
    const hits = raycaster.intersectObjects(state.bodyMeshes, true);
    if (hits.length) {
      const surface = hits[0].point.clone();
      return { marker: surface.clone().addScaledVector(n, H * 0.004), surface };
    }
  }
  return { marker: world.clone(), surface: world.clone() };
}

function makeLabel(text, color) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  ctx.font = "bold 42px 'Microsoft YaHei', 'SimSun', serif";
  const w = ctx.measureText(text).width + 34;
  canvas.width = w;
  canvas.height = 68;
  ctx.font = "bold 42px 'Microsoft YaHei', 'SimSun', serif";
  ctx.beginPath();
  ctx.roundRect(1.5, 1.5, w - 3, 65, 32);
  ctx.fillStyle = "rgba(20,16,12,0.86)";
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#efe4c4";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 17, 36);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  // sizeAttenuation: false —— 名牌恒为屏幕上约 22px 高，镜头推近看穴时不会糊成一面墙
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, sizeAttenuation: false }));
  const s = 0.00028;
  sprite.scale.set(w * s, 68 * s, 1);
  sprite.renderOrder = 999;
  return sprite;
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
    blending: THREE.AdditiveBlending,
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
        float tail = pow(h, 7.0);
        float head = smoothstep(0.9, 1.0, h);
        float ends = smoothstep(0.0, 0.015, vUv.x) * smoothstep(1.0, 0.985, vUv.x);
        float alpha = uOpacity * ends * (0.34 + tail * 0.5 + head * (0.5 + uActive * 0.5));
        vec3 glow = mix(uColor, vec3(1.0, 0.96, 0.86), head * 0.6) * (0.8 + tail * 0.4 + head * 0.9);
        gl_FragColor = vec4(glow, alpha);
      }
    `,
  });

  state.flowMaterials.push(material);
  return material;
}

function buildAcupoints() {
  const sphereGeo = new THREE.SphereGeometry(state.H * 0.0052, 20, 16);
  const ringGeo = new THREE.TorusGeometry(state.H * 0.0078, state.H * 0.0009, 8, 32);

  for (const m of MERIDIANS) {
    const color = new THREE.Color(m.color);
    const sides = m.bilateral ? [1, -1] : [0];

    for (const side of sides) {
      const linePts = [];
      for (const p of m.points) {
        // 单穴可覆盖经脉级的左右对称设定（如印堂、四神聪居正中）
        const isBilateral = p.bilateral ?? m.bilateral;
        if (!isBilateral && side === -1) continue;      // 正中穴只建一次
        const effSide = isBilateral ? side : 0;

        const pointKey = `${m.id}:${p.code}${isBilateral && side === -1 ? ":R" : ""}`;
        const normal = faceNormal(p);
        const pos = mirrorPos(p, effSide);
        if (effSide === -1) normal.x *= -1;
        const kind = limbKind(m, p);
        const base = kind ? limbCenter(p.pos[1], effSide, kind) : null;
        const { marker: world, surface } = placeOnSurface(pos, normal, { base });

        // 膏肓等不在本经连线上的穴位不作为曲线控制点
        if (!p.offLine) linePts.push(world);

        // 记录落针所需的体表位置与法向（毫针用真实体表点，不用外浮的标记点）
        if (!state.placements.has(p.code)) state.placements.set(p.code, []);
        state.placements.get(p.code).push({ side: effSide, world: surface.clone(), normal: normal.clone(), point: p, meridian: m });

        const mat = new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.42,
          roughness: 0.28,
          metalness: 0.18,
        });
        const mesh = new THREE.Mesh(sphereGeo, mat);
        mesh.position.copy(world);
        mesh.userData = { meridian: m, point: p, pointKey, baseColor: color, normal: normal.clone(), side: effSide };
        state.pointGroup.add(mesh);
        state.pointMeshes.push(mesh);

        const ring = new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.34,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        ring.position.copy(world);
        ring.lookAt(world.clone().add(normal));
        ring.userData = { meridian: m, point: p, pointKey, isHalo: true, base: 1, phase: Math.random() * 6.28 };
        state.pointGroup.add(ring);

        const labelText = p.code === p.name ? p.name : `${p.code} ${p.name}`;
        const label = makeLabel(labelText, m.color);
        label.position.copy(world).add(new THREE.Vector3(0, state.H * 0.016, 0)).addScaledVector(normal, state.H * 0.01);
        label.userData = { meridianId: m.id, pointKey };
        state.labelGroup.add(label);
      }

      // 经络连线 (平滑曲线)；经外奇穴不成经，不画线
      if (!m.noLine && linePts.length > 1) {
        const curve = new THREE.CatmullRomCurve3(linePts);
        const segments = Math.max(48, linePts.length * 28);
        const geo = new THREE.TubeGeometry(curve, segments, state.H * 0.0022, 8, false);
        const beads = Math.max(1, Math.round(curve.getLength() / (state.H * 0.3)));
        const line = new THREE.Mesh(geo, makeFlowMaterial(color, Math.random(), beads));
        line.userData = { meridianId: m.id };
        line.renderOrder = 3;
        state.lineGroup.add(line);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 交互：射线选取穴位
// ---------------------------------------------------------------------------
const pointer = new THREE.Vector2();
let hovered = null;

const pointerPx = { x: 0, y: 0, downX: 0, downY: 0, inside: false };

function onPointerMove(e) {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  pointerPx.x = e.clientX;
  pointerPx.y = e.clientY;
  pointerPx.inside = true;
  if (hovered) showTip(hovered.userData, pointerPx.x, pointerPx.y);
}

function pickPoint() {
  raycaster.far = Infinity;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(state.pointMeshes, false);
  for (const h of hits) if (h.object.visible) return h.object;
  return null;
}

canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerleave", () => { pointerPx.inside = false; });
canvas.addEventListener("pointerdown", (e) => { pointerPx.downX = e.clientX; pointerPx.downY = e.clientY; });
canvas.addEventListener("click", (e) => {
  // 拖动旋转后松手也会触发 click，位移过大即视为拖动而非点选
  if (Math.hypot(e.clientX - pointerPx.downX, e.clientY - pointerPx.downY) > 5) return;
  const obj = pickPoint();
  if (obj) selectPoint(obj.userData.meridian, obj.userData.point);
});

// ---------------------------------------------------------------------------
// 经络/穴位选择联动
// ---------------------------------------------------------------------------
function onSelectMeridian(id) {
  state.activeMeridian = state.activeMeridian === id ? null : id;
  state.activePointKey = null;
  markSelectedPoint(null);
  applyHighlight();
  if (state.activeMeridian) faceMeridian(state.activeMeridian);
}

// 从列表 / 处方芯片选穴：镜头飞过去（穴在背后也看得见）
function onSelectPoint(meridian, point) {
  selectPoint(meridian, point);
  focusPoint(`${meridian.id}:${point.code}`);
}

// 在模型上直接点选：镜头已对着它，不再挪动
function selectPoint(meridian, point) {
  state.activeMeridian = meridian.id;
  state.activePointKey = `${meridian.id}:${point.code}`;
  markSelectedPoint(state.activePointKey);
  showPointInfo(meridian, point);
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
  const n = mesh.userData.normal.clone();
  n.y = THREE.MathUtils.clamp(n.y, -0.15, 0.55); // 头顶、足底之穴不取正上/正下视角
  if (n.lengthSq() < 0.05) n.set(0, 0.3, 1);
  // 正中线上的穴（任督）镜头略偏一侧，立体感更好
  if (mesh.userData.side === 0) n.x += 0.22;
  stage.flyTo(mesh.position, n, state.H * 0.85);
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
  stage.flyTo(stage.home.target, dir, stage.home.dist);
}

function applyHighlight() {
  const active = state.activeMeridian;
  const activePoint = state.activePointKey;
  const rxCodes = state.rxCodeSet;

  for (const child of state.pointGroup.children) {
    const code = child.userData.point?.code;
    const inRx = rxCodes ? rxCodes.has(code) : false;

    // 处方模式下：只显示该方所用穴位
    let meridianOn;
    if (rxCodes) meridianOn = inRx;
    else meridianOn = !active || child.userData.meridian?.id === active;

    const pointOn = isPointKey(child.userData.pointKey, activePoint);
    child.visible = meridianOn;

    if (child.userData.isHalo) {
      child.material.opacity = activePoint ? (pointOn ? 0.58 : 0.17) : inRx ? 0.5 : 0.34;
      child.userData.base = pointOn ? 1.5 : inRx ? 1.4 : active && meridianOn ? 1.25 : 1;
      continue;
    }
    child.material.opacity = activePoint && !pointOn ? 0.5 : 1;
    child.material.emissiveIntensity = pointOn ? 1.0 : inRx ? 0.75 : 0.42;
    child.material.transparent = true;
    child.material.depthWrite = true;
    child.scale.setScalar(pointOn ? 1.7 : inRx ? 1.5 : active && meridianOn ? 1.3 : 1);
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
    line.material.uniforms.uOpacity.value = !active ? 0.56 : activePoint ? 0.52 : 0.96;
    line.material.uniforms.uActive.value = on ? 1.0 : 0.0;
  }

  for (const label of state.labelGroup.children) {
    const code = label.userData.pointKey.split(":")[1];
    if (rxCodes) {
      label.visible = rxCodes.has(code) && (state._labelsOn || isPointKey(label.userData.pointKey, activePoint));
      continue;
    }
    label.visible = activePoint
      ? isPointKey(label.userData.pointKey, activePoint)
      : state._labelsOn && (!active || label.userData.meridianId === active);
  }

  updateRipples();
  // 正在细看某穴或某方时不自转，免得看着看着它转走了
  stage.rig.hold = Boolean(activePoint || rxCodes);
}

// 选中之穴：一圈圈向外荡开的涟漪（左右各一）
const ripples = [];
function updateRipples() {
  const targets = state.activePointKey
    ? state.pointMeshes.filter((m) => m.visible && isPointKey(m.userData.pointKey, state.activePointKey))
    : [];
  while (ripples.length < targets.length * 2) {
    const r = new THREE.Mesh(
      new THREE.RingGeometry(state.H * 0.0095, state.H * 0.0112, 40),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    r.renderOrder = 5;
    scene.add(r);
    ripples.push(r);
  }
  ripples.forEach((r, i) => {
    const t = targets[Math.floor(i / 2)];
    r.visible = Boolean(t);
    if (!t) return;
    r.position.copy(t.position);
    r.lookAt(t.position.clone().add(t.userData.normal));
    r.material.color.copy(t.userData.baseColor).lerp(new THREE.Color(0xfff2d0), 0.45);
    r.userData.phase = (i % 2) * 0.5;
  });
}

// ---------------------------------------------------------------------------
// 针灸处方：选方 → 下针
// ---------------------------------------------------------------------------
function onSelectPrescription(rxId) {
  if (state.activeRx === rxId) {
    clearPrescription();
    return;
  }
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
  state.rxMeridianSet = new Set(
    items.map((i) => findPoint(i.code)?.meridian.id).filter(Boolean)
  );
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
const insetEls =["sidebar", "info-panel", "rx-panel"].map((id) => document.getElementById(id));
function measureInsets() {
  const w = window.innerWidth, h = window.innerHeight;
  const ins = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const el of insetEls) {
    const r = el.getBoundingClientRect();
    if (!r.width || r.right <= 0 || r.left >= w || r.bottom <= 0 || r.top >= h) continue;
    if (r.width > w * 0.7) {
      // 窄屏：面板横贯上下
      if (r.top < h / 2) ins.top = Math.max(ins.top, r.bottom);
      else ins.bottom = Math.max(ins.bottom, h - r.top);
    } else if (r.left < w / 2) ins.left = Math.max(ins.left, r.right);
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
  onSelectPrescription,
  onSelectPattern,
  onToggleSymptom,
  onClearPrescription: clearPrescription,
  onToggleNeedles: (v) => {
    state.needlesOn = v;
    state.needles?.setVisible(v);
  },
  onView: (name) => {
    if (name === "home") {
      state.activePointKey = null;
      markSelectedPoint(null);
      applyHighlight();
      stage.setView("front");
    } else stage.setView(name);
  },
  onAutoRotate: (v) => { stage.rig.autoRotate = v; },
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

  // 穴位光环的呼吸
  for (const c of state.pointGroup.children) {
    const u = c.userData;
    if (u.isHalo && c.visible) c.scale.setScalar(u.base * (1 + 0.13 * Math.sin(elapsed * 2.1 + u.phase)));
  }
  // 选中穴的涟漪
  for (const r of ripples) {
    if (!r.visible) continue;
    const k = (elapsed * 0.55 + r.userData.phase) % 1;
    r.scale.setScalar(1 + k * 3.2);
    r.material.opacity = (1 - k) * (1 - k) * 0.9;
  }

  // hover 高亮 + 穴名浮签
  const obj = pointerPx.inside && !stage.isFlying() ? pickPoint() : null;
  if (obj !== hovered) {
    if (hovered) applyHighlight();
    hovered = obj;
    if (hovered && !isPointKey(hovered.userData.pointKey, state.activePointKey)) {
      hovered.scale.setScalar(1.8);
    }
    showTip(hovered?.userData || null, pointerPx.x, pointerPx.y);
    canvas.style.cursor = obj ? "pointer" : "";
  }
  stage.render();
}
animate();

window.addEventListener("resize", () => stage.resize(window.innerWidth, window.innerHeight));

if (import.meta.env.DEV) window.__atlas = { state, scene, camera, renderer, frame }; // 仅开发期调试用

export { state };
