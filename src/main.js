import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MERIDIANS } from "./data/meridians.js";
import { initUI, showPointInfo, buildMeridianList } from "./ui.js";

// ---------------------------------------------------------------------------
// 场景基础
// ---------------------------------------------------------------------------
const canvas = document.getElementById("scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1117);

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.01, 100);
camera.position.set(0, 1.0, 3.0);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0, 0.9, 0);

// 灯光
scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 1.1));
const key = new THREE.DirectionalLight(0xffffff, 1.6);
key.position.set(2, 4, 3);
scene.add(key);
const fill = new THREE.DirectionalLight(0x88aaff, 0.5);
fill.position.set(-3, 2, -2);
scene.add(fill);

// 地面网格
const grid = new THREE.GridHelper(4, 16, 0x30363d, 0x21262d);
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
  model: null,
  activeMeridian: null,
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
          color: 0xcdb7a0,
          roughness: 0.75,
          metalness: 0.05,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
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

// 将归一化坐标映射为世界坐标，并尝试吸附到模型表面
function placeOnSurface(pos, normal) {
  const H = state.H;
  const world = new THREE.Vector3(pos[0] * H, pos[1] * H, pos[2] * H);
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
  ctx.font = "bold 44px 'Microsoft YaHei', sans-serif";
  const w = ctx.measureText(text).width + 28;
  canvas.width = w;
  canvas.height = 64;
  ctx.font = "bold 44px 'Microsoft YaHei', sans-serif";
  ctx.fillStyle = "rgba(13,17,23,0.78)";
  ctx.fillRect(0, 0, w, 64);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, 61);
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 14, 34);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  const s = state.H * 0.00042;
  sprite.scale.set(w * s, 64 * s, 1);
  sprite.renderOrder = 999;
  return sprite;
}

function buildAcupoints() {
  const sphereGeo = new THREE.SphereGeometry(state.H * 0.006, 16, 16);

  for (const m of MERIDIANS) {
    const color = new THREE.Color(m.color);
    const sides = m.bilateral ? [1, -1] : [0];

    for (const side of sides) {
      const linePts = [];
      for (const p of m.points) {
        const normal = faceNormal(p);
        const pos = [p.pos[0] * (side === 0 ? 1 : side), p.pos[1], p.pos[2]];
        if (side === -1) normal.x *= -1;
        const world = placeOnSurface(pos, normal);
        linePts.push(world);

        const mat = new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.35,
          roughness: 0.4,
        });
        const mesh = new THREE.Mesh(sphereGeo, mat);
        mesh.position.copy(world);
        mesh.userData = { meridian: m, point: p, baseColor: color };
        state.pointGroup.add(mesh);
        state.pointMeshes.push(mesh);

        const label = makeLabel(`${p.code} ${p.name}`, m.color);
        label.position.copy(world).add(new THREE.Vector3(0, state.H * 0.018, 0));
        label.userData = { meridianId: m.id };
        state.labelGroup.add(label);
      }

      // 经络连线 (平滑曲线)
      if (linePts.length > 1) {
        const curve = new THREE.CatmullRomCurve3(linePts);
        const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(linePts.length * 12));
        const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.55 }));
        line.userData = { meridianId: m.id };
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
  if (obj) showPointInfo(obj.userData.meridian, obj.userData.point);
});

// ---------------------------------------------------------------------------
// 经络/穴位选择联动
// ---------------------------------------------------------------------------
function onSelectMeridian(id) {
  state.activeMeridian = state.activeMeridian === id ? null : id;
  applyHighlight();
}
function onSelectPoint(meridian, point) {
  showPointInfo(meridian, point);
}

function applyHighlight() {
  const active = state.activeMeridian;
  for (const mesh of state.pointMeshes) {
    const on = !active || mesh.userData.meridian.id === active;
    mesh.material.opacity = on ? 1 : 0.08;
    mesh.material.emissiveIntensity = on ? 0.35 : 0.0;
    mesh.material.transparent = true;
    mesh.material.depthWrite = on;
    mesh.scale.setScalar(active && on ? 1.6 : 1);
  }
  for (const line of state.lineGroup.children) {
    line.material.opacity = !active ? 0.55 : line.userData.meridianId === active ? 0.9 : 0.04;
  }
  for (const label of state.labelGroup.children) {
    label.visible = state._labelsOn && (!active || label.userData.meridianId === active);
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
  controls.update();

  // hover 高亮
  const obj = pickPoint();
  if (obj !== hovered) {
    if (hovered) hovered.scale.setScalar(state.activeMeridian ? 1.6 : 1);
    hovered = obj;
    if (hovered) hovered.scale.setScalar(2.0);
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
