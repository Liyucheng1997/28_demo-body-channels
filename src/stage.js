import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

// ---------------------------------------------------------------------------
// 舞台：让铜人「活」起来的一切与医学数据无关的东西
//   · 环境反射（金属没有环境可映，就只是一块上了色的塑料）
//   · 三点布光 + 一次性烘焙的阴影
//   · 子午流注罗盘台座、浮尘
//   · 辉光后期（经气、穴位、得气光晕）
//   · 镜头：入场推近、闲置缓转、飞向穴位、为侧栏让位的视口偏移
// ---------------------------------------------------------------------------

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createStage({ renderer, scene, camera, controls }) {
  let H = 1;

  // ---- 环境反射 ----
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  // ---- 布光：暖主光自右前上方，玉青轮廓光自两侧后方，正面只留极弱补光 ----
  // 旧版环境光 + 半球光 + 正面光叠得太满，明暗交界被抹平，铜人因此发「呆」。
  scene.add(new THREE.HemisphereLight(0xffe6c0, 0x1a1410, 0.35));
  const key = new THREE.DirectionalLight(0xffdcae, 2.6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.012;
  scene.add(key, key.target);
  const rimL = new THREE.DirectionalLight(0x8fe6d2, 1.5);
  const rimR = new THREE.DirectionalLight(0xff8a5c, 1.1);
  const fill = new THREE.DirectionalLight(0xffc98a, 0.35);
  scene.add(rimL, rimR, fill);

  // 阴影只在模型就位（或显隐变化）时烘焙一次：191 万面的高模不宜每帧再画一遍
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  // ---- 后期：辉光 ----
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.3, 0.6, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---- 台座 / 浮尘（待身高确定后再建） ----
  const decor = new THREE.Group();
  scene.add(decor);
  let compass = null;
  let dust = null;

  function makeCompassTexture() {
    const S = 1024, c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d");
    g.translate(S / 2, S / 2);
    g.strokeStyle = "rgba(232,190,110,0.9)";
    g.fillStyle = "rgba(255,228,170,0.95)";
    for (const [r, w] of [[500, 3], [430, 1.5], [338, 1.5], [326, 4], [210, 1.2]]) {
      g.lineWidth = w;
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
    }
    // 刻度：一周 120 分，每 10 分一长刻
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2, long = i % 10 === 0;
      g.lineWidth = long ? 3 : 1.2;
      g.beginPath();
      g.moveTo(Math.cos(a) * 500, Math.sin(a) * 500);
      g.lineTo(Math.cos(a) * (long ? 462 : 480), Math.sin(a) * (long ? 462 : 480));
      g.stroke();
    }
    // 十二时辰 —— 子午流注：十二经气血按时辰流注
    g.font = "600 58px 'STKaiti','KaiTi','Kaiti SC','SimSun',serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    [..."子丑寅卯辰巳午未申酉戌亥"].forEach((ch, i) => {
      const a = (i / 12) * Math.PI * 2;
      g.save();
      g.rotate(a);
      g.translate(0, -384);
      g.fillText(ch, 0, 0);
      g.restore();
      g.save();
      g.rotate(a + Math.PI / 12);
      g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(0, -338); g.lineTo(0, -430); g.stroke();
      g.restore();
    });
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }

  function radialTexture(stops) {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [o, col] of stops) grad.addColorStop(o, col);
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  function buildDecor() {
    decor.clear();

    // 台座：暗铜圆台，承接铜人的影子
    const R = H * 0.46;
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R * 1.06, H * 0.03, 96),
      new THREE.MeshStandardMaterial({ color: 0x241a13, metalness: 0.55, roughness: 0.72, envMapIntensity: 0.35 })
    );
    base.position.y = -H * 0.015;
    base.receiveShadow = true;
    decor.add(base);

    const rimEdge = new THREE.Mesh(
      new THREE.TorusGeometry(R, H * 0.0035, 8, 128),
      new THREE.MeshStandardMaterial({ color: 0xd8ad58, metalness: 1, roughness: 0.28, emissive: 0x6b4a1a, emissiveIntensity: 0.6 })
    );
    rimEdge.rotation.x = Math.PI / 2;
    decor.add(rimEdge);

    compass = new THREE.Mesh(
      new THREE.CircleGeometry(R * 0.985, 96),
      new THREE.MeshBasicMaterial({
        map: makeCompassTexture(), transparent: true, opacity: 0.5,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    compass.rotation.x = -Math.PI / 2;
    compass.position.y = H * 0.0012;
    decor.add(compass);

    // 地面光晕：台座之外向黑暗过渡，免得铜人悬在虚空里
    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(H * 7, H * 7),
      new THREE.MeshBasicMaterial({
        map: radialTexture([[0, "rgba(150,96,44,0.55)"], [0.22, "rgba(86,54,28,0.32)"], [0.6, "rgba(30,22,16,0.08)"], [1, "rgba(0,0,0,0)"]]),
        transparent: true, depthWrite: false, fog: false,
      })
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -H * 0.031;
    glow.renderOrder = -5;
    decor.add(glow);

    // 浮尘
    const N = 240, pos = new Float32Array(N * 3), speed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2, r = H * (0.35 + Math.random() * 1.1);
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * H * 1.5;
      pos[i * 3 + 2] = Math.sin(a) * r;
      speed[i] = 0.012 + Math.random() * 0.03;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    dust = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: H * 0.011, map: radialTexture([[0, "rgba(255,220,160,1)"], [0.4, "rgba(255,190,110,0.35)"], [1, "rgba(0,0,0,0)"]]),
        transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
      })
    );
    dust.userData.speed = speed;
    decor.add(dust);
  }

  // ---- 镜头 ----
  const home = { target: new THREE.Vector3(), dist: 1.8 };
  const VIEWS = {
    front: [0, 0.1, 1],
    back: [0, 0.1, -1],
    left: [1, 0.1, 0],    // 身体左侧在 +X
    right: [-1, 0.1, 0],
  };
  let anim = null;
  let lastInteract = -Infinity;
  let now = 0;
  const rig = { autoRotate: true, hold: false };
  const _off = new THREE.Vector3();
  const _sph = new THREE.Spherical();

  controls.addEventListener("start", () => { anim = null; lastInteract = Infinity; });
  controls.addEventListener("end", () => { lastInteract = now; });
  controls.autoRotateSpeed = 0.55;

  // 沿球面插值（而非直线），镜头才会绕着铜人转过去，而不是从胸口穿过去
  function flyTo(targetVec, dir, dist, dur = 1.15) {
    const from = new THREE.Spherical().setFromVector3(_off.copy(camera.position).sub(controls.target));
    const to = new THREE.Spherical().setFromVector3(_off.copy(dir).normalize().multiplyScalar(dist));
    to.phi = THREE.MathUtils.clamp(to.phi, 0.25, Math.PI / 2 + 0.25);
    let dTheta = to.theta - from.theta;
    dTheta = ((dTheta + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    anim = { t: 0, dur, from, to, dTheta, t0: controls.target.clone(), t1: targetVec.clone() };
  }

  function setView(name, dur) {
    const v = VIEWS[name] || VIEWS.front;
    flyTo(home.target, new THREE.Vector3(...v), home.dist, dur);
  }

  // 视口偏移：侧栏与面板占掉的屏幕不算数，铜人应居于「剩下的那块」正中
  const inset = { x: 0, y: 0, cx: 0, cy: 0, w: 0, h: 0 };
  function setInsets({ left = 0, right = 0, top = 0, bottom = 0 }) {
    inset.x = (left - right) / 2;
    inset.y = (top - bottom) / 2;
  }

  function setHeight(h) {
    H = h;
    home.target.set(0, H * 0.5, 0);
    home.dist = H * 1.85;

    key.position.set(H * 1.6, H * 2.6, H * 2.2);
    key.target.position.set(0, H * 0.5, 0);
    const sc = key.shadow.camera;
    sc.left = sc.bottom = -H * 0.75;
    sc.right = sc.top = H * 0.75;
    sc.near = H * 0.5;
    sc.far = H * 6;
    sc.updateProjectionMatrix();
    rimL.position.set(-H * 2.4, H * 1.5, -H * 2);
    rimR.position.set(H * 2.2, H * 1.0, -H * 2.4);
    fill.position.set(-H * 1.2, H * 0.6, H * 3);

    controls.minDistance = H * 0.22;
    controls.maxDistance = H * 4.2;
    controls.maxPolarAngle = Math.PI / 2 + 0.3;

    buildDecor();
    refreshShadow();

    // 入场：自斜后方远处推近并转到正面
    controls.target.copy(home.target);
    camera.position.set(-H * 2.4, H * 1.15, H * 2.3);
    setView("front", 2.6);
  }

  function refreshShadow() {
    renderer.shadowMap.needsUpdate = true;
  }

  // 画质自适应：连续掉帧就逐级降低像素比（高模 + 高分屏 + 集显时最易吃紧）。
  // 间隔超过 200ms 的帧多半是标签页被切到后台，不计入。
  let lastT = 0, slow = 0;
  function adaptQuality() {
    const t = performance.now(), d = t - lastT;
    lastT = t;
    if (d > 200) return;
    slow = d > 30 ? slow + 1 : Math.max(0, slow - 1);
    const pr = renderer.getPixelRatio();
    if (slow > 45 && pr > 1) {
      slow = 0;
      renderer.setPixelRatio(Math.max(1, pr - 0.5));
      resize(window.innerWidth, window.innerHeight);
    }
  }

  function update(elapsed, dt) {
    now = elapsed;
    adaptQuality();

    if (anim) {
      anim.t = Math.min(1, anim.t + dt / anim.dur);
      const k = easeInOut(anim.t);
      controls.target.lerpVectors(anim.t0, anim.t1, k);
      _sph.radius = THREE.MathUtils.lerp(anim.from.radius, anim.to.radius, k);
      _sph.phi = THREE.MathUtils.lerp(anim.from.phi, anim.to.phi, k);
      _sph.theta = anim.from.theta + anim.dTheta * k;
      camera.position.copy(controls.target).add(_off.setFromSpherical(_sph));
      if (anim.t >= 1) { anim = null; lastInteract = elapsed; }
    }
    controls.autoRotate = rig.autoRotate && !rig.hold && !anim && elapsed - lastInteract > 3.5;
    controls.update();

    // 视口偏移缓动
    const w = window.innerWidth, h = window.innerHeight;
    const nx = inset.cx + (inset.x - inset.cx) * Math.min(1, dt * 7);
    const ny = inset.cy + (inset.y - inset.cy) * Math.min(1, dt * 7);
    if (Math.abs(nx - inset.cx) > 0.2 || Math.abs(ny - inset.cy) > 0.2 || inset.w !== w || inset.h !== h) {
      inset.cx = nx; inset.cy = ny; inset.w = w; inset.h = h;
      camera.setViewOffset(w, h, -nx, -ny, w, h);
    }

    if (compass) compass.rotation.z = elapsed * 0.035;
    if (dust) {
      const p = dust.geometry.attributes.position, s = dust.userData.speed;
      for (let i = 0; i < s.length; i++) {
        let y = p.getY(i) + s[i] * H * dt;
        if (y > H * 1.5) y = 0;
        p.setY(i, y);
      }
      p.needsUpdate = true;
      dust.rotation.y = elapsed * 0.012;
    }
  }

  function resize(w, h) {
    camera.aspect = w / h;
    inset.w = 0; // 迫使下一帧重设视口偏移（内含 updateProjectionMatrix）
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }

  return {
    rig, home, setHeight, refreshShadow, update, resize, flyTo, setView, setInsets,
    render: () => composer.render(),
    isFlying: () => Boolean(anim),
  };
}
