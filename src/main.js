import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MERIDIANS } from "./data/meridians.js";
import { initUI, showPointInfo, buildMeridianList, markSelectedPoint } from "./ui.js";

// ---------------------------------------------------------------------------
// 场景基础
// ---------------------------------------------------------------------------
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
  lineGroup: new THREE.Group(),
  pointGroup: new THREE.Group(),
  labelGroup: new THREE.Group(),
  flowMaterials: [],
  model: null,
  activeMeridian: null,
  activePointKey: null,
};
scene.add(state.lineGroup, state.pointGroup, state.labelGroup);
state._labelsOn = false;

// ---------------------------------------------------------------------------
// 载入人体模型
// ---------------------------------------------------------------------------
function poseArmsDown(model) {
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const set = (name, x, y, z) => {
    const b = bones[name];
    if (b) b.rotation.set(x, y, z);
  };
  // 上臂下垂 (T-pose → 立正)，前臂略内收，手自然下垂
  set("mixamorigLeftArm", 0, 0, -1.18);
  set("mixamorigRightArm", 0, 0, 1.18);
  set("mixamorigLeftForeArm", 0, 0, -0.15);
  set("mixamorigRightForeArm", 0, 0, 0.15);
}

const loader = new GLTFLoader();
loader.load(
  "/models/Xbot.glb",
  (gltf) => {
    const model = gltf.scene;
    state.model = model;
    scene.add(model);

    // 模型默认是 T-pose，将上臂旋转到自然下垂的标准站立姿势
    poseArmsDown(model);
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
          color: 0xd19045,
          emissive: 0x4a2d12,
          emissiveIntensity: 0.42,
          roughness: 0.42,
          metalness: 0.46,
          transparent: true,
          opacity: 0.9,
          depthWrite: true,
        });
        o.frustumCulled = false;
        o.renderOrder = -1;
      }
    });

    controls.target.set(0, state.H * 0.5, 0);
    camera.position.set(0, state.H * 0.55, state.H * 1.8);
    controls.update();

    buildAcupoints();
    buildMeridianList(MERIDIANS, { onSelectMeridian, onSelectPoint });
    state.refreshHighlight = applyHighlight;
    applyHighlight();
    document.getElementById("loading").classList.add("done");
  },
  undefined,
  (err) => {
    console.error("模型载入失败", err);
    document.getElementById("loading").innerHTML = "<span>模型载入失败，请看控制台。</span>";
  }
);

// ---------------------------------------------------------------------------
// 构建穴位与经络连线
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const tmpDir = new THREE.Vector3();

function faceNormal(p) {
  if (p.n) return new THREE.Vector3(p.n[0], p.n[1], p.n[2]).normalize();
  switch (p.face) {
    case "F": return new THREE.Vector3(0, 0, 1);
    case "B": return new THREE.Vector3(0, 0, -1);
    case "L": return new THREE.Vector3(1, 0, 0);
    case "M": return new THREE.Vector3(-1, 0, 0);
    case "U": return new THREE.Vector3(0, 1, 0);
    default:  return new THREE.Vector3(0, 0, 1);
  }
}

const HAND_MERIDIANS = new Set(["LU", "LI", "HT", "SI", "PC", "TE"]);

function isDistalHandPoint(meridian, point) {
  return HAND_MERIDIANS.has(meridian.id) && point.pos[1] <= 0.5;
}

function adjustedPointPosition(meridian, point, side) {
  const mirror = side === 0 ? 1 : side;
  const pos = [point.pos[0] * mirror, point.pos[1], point.pos[2]];

  // 手臂下垂时手掌贴近大腿，低位手穴容易被全身射线吸附到腿上。
  // 将手腕/掌指端略外移，保持“手经在手上”的教学可读性。
  if (isDistalHandPoint(meridian, point)) {
    const y = point.pos[1];
    const absX = y <= 0.415 ? 0.178 : y <= 0.455 ? 0.166 : 0.154;
    pos[0] = absX * mirror;
  }

  return pos;
}

// 将归一化坐标映射为世界坐标，并尝试吸附到模型表面
function placeOnSurface(pos, normal, options = {}) {
  const H = state.H;
  const world = new THREE.Vector3(pos[0] * H, pos[1] * H, pos[2] * H);
  if (options.snap === false) {
    return world.add(normal.clone().multiplyScalar(H * 0.006));
  }

  if (state.bodyMeshes.length) {
    const n = normal.clone();
    const origin = world.clone().add(n.clone().multiplyScalar(H * 0.4));
    raycaster.set(origin, n.clone().multiplyScalar(-1));
    raycaster.far = H * 0.8;
    const hits = raycaster.intersectObjects(state.bodyMeshes, true);
    if (hits.length) {
      return hits[0].point.clone().add(n.multiplyScalar(H * 0.004));
    }
  }
  return world;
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
        const pointKey = `${m.id}:${p.code}`;
        const normal = faceNormal(p);
        const pos = adjustedPointPosition(m, p, side);
        if (side === -1) normal.x *= -1;
        const world = placeOnSurface(pos, normal, { snap: !isDistalHandPoint(m, p) });
        linePts.push(world);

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

        const label = makeLabel(`${p.code} ${p.name}`, m.color);
        label.position.copy(world).add(new THREE.Vector3(0, state.H * 0.018, 0));
        label.userData = { meridianId: m.id, pointKey };
        state.labelGroup.add(label);
      }

      // 经络连线 (平滑曲线)
      if (linePts.length > 1) {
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
  for (const child of state.pointGroup.children) {
    const meridianOn = !active || child.userData.meridian?.id === active;
    const pointOn = activePoint && child.userData.pointKey === activePoint;
    child.visible = meridianOn;

    if (child.userData.isHalo) {
      child.material.opacity = activePoint ? (pointOn ? 0.58 : 0.17) : 0.34;
      child.scale.setScalar(pointOn ? 1.8 : active && meridianOn ? 1.32 : 1);
      continue;
    }
    child.material.opacity = activePoint && !pointOn ? 0.5 : 1;
    child.material.emissiveIntensity = pointOn ? 1.05 : 0.58;
    child.material.transparent = true;
    child.material.depthWrite = true;
    child.scale.setScalar(pointOn ? 2.35 : active && meridianOn ? 1.45 : 1);
  }
  for (const line of state.lineGroup.children) {
    const on = !active || line.userData.meridianId === active;
    line.visible = on;
    line.material.uniforms.uOpacity.value = !active ? 0.56 : activePoint ? 0.52 : 0.96;
    line.material.uniforms.uActive.value = on ? 1.0 : 0.0;
  }
  for (const label of state.labelGroup.children) {
    label.visible = activePoint
      ? label.userData.pointKey === activePoint
      : state._labelsOn && (!active || label.userData.meridianId === active);
  }
}

// ---------------------------------------------------------------------------
// UI 钩子 (显隐控制)
// ---------------------------------------------------------------------------
initUI(state, { onSelectMeridian, onSelectPoint, MERIDIANS });

// ---------------------------------------------------------------------------
// 渲染循环
// ---------------------------------------------------------------------------
function animate() {
  requestAnimationFrame(animate);
  const elapsed = clock.getElapsedTime();
  for (const material of state.flowMaterials) {
    material.uniforms.uTime.value = elapsed;
  }
  controls.update();

  // hover 高亮
  const obj = pickPoint();
  if (obj !== hovered) {
    if (hovered) applyHighlight();
    hovered = obj;
    if (hovered && hovered.userData.pointKey !== state.activePointKey) hovered.scale.setScalar(2.0);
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
