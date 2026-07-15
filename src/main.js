import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from "three-mesh-bvh";
import { MERIDIANS, findPoint } from "./data/meridians.js";
import { PRESCRIPTIONS, PRESCRIPTION_INDEX, collectCodes } from "./data/prescriptions.js";
import { NeedleManager, inferMethod } from "./needles.js";
import {
  initUI, showPointInfo, buildMeridianList, markSelectedPoint,
  buildPrescriptionList, showPrescription, hidePrescription, markSelectedRx, showNeedleRoster,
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
renderer.toneMappingExposure = 1.32;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x17140f);
scene.fog = new THREE.FogExp2(0x17140f, 0.12);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.01, 100);
camera.position.set(0, 1.0, 3.0);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0, 0.9, 0);

const clock = new THREE.Clock();

// 灯光：暖色主光、玉青补光，保留铜人质感
scene.add(new THREE.AmbientLight(0xffdca8, 0.56));
scene.add(new THREE.HemisphereLight(0xffedd0, 0x2c2418, 1.35));
const key = new THREE.DirectionalLight(0xffd9a0, 2.15);
key.position.set(2, 4.2, 3);
scene.add(key);
const fill = new THREE.DirectionalLight(0x9fe0ce, 0.78);
fill.position.set(-3, 2, -2);
scene.add(fill);
const frontal = new THREE.DirectionalLight(0xffc06f, 1.22);
frontal.position.set(0, 1.7, 3.4);
scene.add(frontal);
const rim = new THREE.DirectionalLight(0xd34b36, 0.52);
rim.position.set(0, 1.8, -3);
scene.add(rim);

// 地面网格
const grid = new THREE.GridHelper(4, 20, 0x9b7a42, 0x2d2820);
grid.material.transparent = true;
grid.material.opacity = 0.32;
scene.add(grid);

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
  url: "/models/3D铜人.glb",
  yawDeg: -90,   // 绕 Y 轴旋转角度，使人物面朝 +Z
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
        // 保留铜人自带贴图，仅压暗并调金属感，令穴位与毫针清晰可辨
        const tex = o.material?.map || null;
        o.material = new THREE.MeshStandardMaterial({
          map: tex,
          color: tex ? 0xc98f4a : 0xd19045,
          emissive: 0x4a2d12,
          emissiveIntensity: 0.34,
          roughness: 0.44,
          metalness: 0.5,
          transparent: true,
          opacity: 0.9,
          depthWrite: true,
        });
        o.frustumCulled = false;
        o.renderOrder = -1;
        // BVH：把 132 穴的体表吸附从数十秒降到毫秒
        o.geometry.computeBoundsTree();
      }
    });

    controls.target.set(0, state.H * 0.5, 0);
    camera.position.set(0, state.H * 0.55, state.H * 1.8);
    controls.update();

    buildLimbProfile();   // 须在建穴之前：四肢穴的吸附依赖肢体中心线
    buildAcupoints();
    state.needles = new NeedleManager(scene, state.H);

    buildMeridianList(MERIDIANS, { onSelectMeridian, onSelectPoint });
    buildPrescriptionList(PRESCRIPTIONS, { onSelectPrescription });

    state.refreshHighlight = applyHighlight;
    applyHighlight();
    document.getElementById("loading").classList.add("done");
  },
  undefined,
  (err) => {
    // 人体模型体积大，未纳入版本库（见 .gitignore），故新克隆的仓库须自备模型
    console.error(`模型载入失败：${MODEL.url}`, err);
    document.getElementById("loading").innerHTML =
      `<span>模型载入失败：${MODEL.url}<br><br>` +
      `本仓库未包含人体模型（体积过大）。<br>` +
      `请将站立人体 GLB 放入 <code>public/models/</code>，<br>` +
      `并修改 <code>src/main.js</code> 顶部的 <code>MODEL.url</code>。<br>` +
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
  ctx.fillStyle = "rgba(22,18,13,0.82)";
  ctx.fillRect(0, 0, w, 68);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, 65);
  ctx.fillStyle = "#fff7df";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 17, 36);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  const s = state.H * 0.00042;
  sprite.scale.set(w * s, 68 * s, 1);
  sprite.renderOrder = 999;
  return sprite;
}

function makeFlowMaterial(color, phase) {
  const uniforms = {
    uColor: { value: color.clone() },
    uTime: { value: 0 },
    uOpacity: { value: 0.58 },
    uActive: { value: 1.0 },
    uPhase: { value: phase },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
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
      varying vec2 vUv;

      void main() {
        float qi = 0.5 + 0.5 * sin((vUv.x * 2.0 - uTime * 0.24 + uPhase) * 6.2831853);
        float bead = pow(0.5 + 0.5 * sin((vUv.x * 3.0 - uTime * 0.45 + uPhase) * 6.2831853), 14.0);
        float edge = smoothstep(0.5, 0.0, abs(vUv.y - 0.5));
        float alpha = uOpacity * edge * (0.5 + qi * 0.18 + bead * (0.18 + uActive * 0.12));
        vec3 glow = uColor * (0.92 + qi * 0.12 + bead * 0.3);
        gl_FragColor = vec4(glow, alpha);
      }
    `,
  });

  state.flowMaterials.push(material);
  return material;
}

function buildAcupoints() {
  const sphereGeo = new THREE.SphereGeometry(state.H * 0.006, 16, 16);
  const ringGeo = new THREE.TorusGeometry(state.H * 0.0085, state.H * 0.0012, 8, 24);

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
          emissiveIntensity: 0.55,
          roughness: 0.28,
          metalness: 0.18,
        });
        const mesh = new THREE.Mesh(sphereGeo, mat);
        mesh.position.copy(world);
        mesh.userData = { meridian: m, point: p, pointKey, baseColor: color };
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
        ring.userData = { meridian: m, point: p, pointKey, isHalo: true };
        state.pointGroup.add(ring);

        const labelText = p.code === p.name ? p.name : `${p.code} ${p.name}`;
        const label = makeLabel(labelText, m.color);
        label.position.copy(world).add(new THREE.Vector3(0, state.H * 0.018, 0));
        label.userData = { meridianId: m.id, pointKey };
        state.labelGroup.add(label);
      }

      // 经络连线 (平滑曲线)；经外奇穴不成经，不画线
      if (!m.noLine && linePts.length > 1) {
        const curve = new THREE.CatmullRomCurve3(linePts);
        const segments = Math.max(48, linePts.length * 28);
        const geo = new THREE.TubeGeometry(curve, segments, state.H * 0.0027, 8, false);
        const line = new THREE.Mesh(geo, makeFlowMaterial(color, Math.random()));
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

function onPointerMove(e) {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
}

function pickPoint() {
  raycaster.far = Infinity;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(state.pointMeshes, false);
  return hits.length ? hits[0].object : null;
}

canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("click", () => {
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
}

function onSelectPoint(meridian, point) {
  selectPoint(meridian, point);
}

function selectPoint(meridian, point) {
  state.activeMeridian = meridian.id;
  state.activePointKey = `${meridian.id}:${point.code}`;
  markSelectedPoint(state.activePointKey);
  showPointInfo(meridian, point);
  applyHighlight();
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

    // pointKey 含镜像后缀，比较前缀即可
    const pointOn = activePoint && child.userData.pointKey.startsWith(activePoint);
    child.visible = meridianOn;

    if (child.userData.isHalo) {
      child.material.opacity = activePoint ? (pointOn ? 0.58 : 0.17) : inRx ? 0.5 : 0.34;
      child.scale.setScalar(pointOn ? 1.8 : inRx ? 1.5 : active && meridianOn ? 1.32 : 1);
      continue;
    }
    child.material.opacity = activePoint && !pointOn ? 0.5 : 1;
    child.material.emissiveIntensity = pointOn ? 1.05 : inRx ? 0.85 : 0.58;
    child.material.transparent = true;
    child.material.depthWrite = true;
    child.scale.setScalar(pointOn ? 2.35 : inRx ? 1.6 : active && meridianOn ? 1.45 : 1);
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
      label.visible = rxCodes.has(code) && (state._labelsOn || Boolean(activePoint && label.userData.pointKey.startsWith(activePoint)));
      continue;
    }
    label.visible = activePoint
      ? label.userData.pointKey.startsWith(activePoint)
      : state._labelsOn && (!active || label.userData.meridianId === active);
  }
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
});

// ---------------------------------------------------------------------------
// 渲染循环
// ---------------------------------------------------------------------------
function animate() {
  requestAnimationFrame(animate);
  // getDelta() 会顺带累加 elapsedTime，故须先取 delta 再读 elapsed，
  // 否则 getElapsedTime() 已消费掉本帧增量，dt 恒为 0、进针动画不会推进。
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  for (const material of state.flowMaterials) {
    material.uniforms.uTime.value = elapsed;
  }
  controls.update();
  state.needles?.update(elapsed, dt);

  // hover 高亮
  const obj = pickPoint();
  if (obj !== hovered) {
    if (hovered) applyHighlight();
    hovered = obj;
    if (hovered && !hovered.userData.pointKey.startsWith(state.activePointKey || " ")) {
      hovered.scale.setScalar(2.0);
    }
    canvas.style.cursor = obj ? "pointer" : "default";
  }
  renderer.render(scene, camera);
}
animate();

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

export { state };
