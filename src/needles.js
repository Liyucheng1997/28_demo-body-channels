import * as THREE from "three";

// ---------------------------------------------------------------------------
// 毫针的三维表现
//
// 进针方向的计算（教学核心）：
//   deg = 针身与「皮肤表面」的夹角
//     直刺 90° → 针身沿表面法线刺入
//     斜刺 45° → 针身与皮肤成 45°
//     平刺 15° → 针身几乎贴着皮肤（沿切线）
//   轴向 axis（朝体外的一端）= normalize(n·sin(deg) + t·cos(deg))
//     n 为体表法向，t 为切向（由 toward / towardPoint 指定并投影到切平面）
//   进针后针尖位于 skin - axis * depth，depth = cun × 同身寸
//
// 同身寸换算：成人身高约 170cm、1 寸约 2.5cm → 1 寸 ≈ 身高的 1/68。
// 引擎按加载模型的实际身高 H 折算，故换模型后深度自动保持正确比例。
// ---------------------------------------------------------------------------

export const CUN_RATIO = 1 / 68;

const TOWARD_VECTORS = {
  上: [0, 1, 0],
  下: [0, -1, 0],
  前: [0, 0, 1],
  后: [0, 0, -1],
  内: [-1, 0, 0], // 朝向正中线（左侧为 +x，故内为 -x；右侧由引擎镜像）
  外: [1, 0, 0],
};

// 补泻手法配色：泻法偏赤（泻热），补法偏金（温补），平补平泻为玉色
const METHOD_STYLE = {
  泻: { handle: 0xc4452f, glow: 0xff6a4a, twist: 1.0 },
  补: { handle: 0xd8ad58, glow: 0xffd27a, twist: 0.45 },
  平: { handle: 0xa8b6ae, glow: 0x9fe0ce, twist: 0.7 },
  灸: { handle: 0xb5651d, glow: 0xff9d3c, twist: 0.0 },
};

// 推断某穴在本方中所用手法，决定着色、行针幅度，以及「下针」还是「下艾炷」。
// 判断次序：穴位本身的禁忌优先于处方文字（如神阙禁针，任何方中都只能灸）。
export function inferMethod(text = "", point = null) {
  const nd = point?.needling || {};

  // 1) 该穴本身禁针只灸 —— 神阙「禁不可刺」
  if (nd.angle === "灸法") return "灸";
  if (/禁针/.test(nd.depth || "") || /禁针/.test(nd.caution || "")) return "灸";

  // 2) 本方以灸为主且未言针刺 —— 如胎位不正灸至阴
  const saysMoxa = /艾条.{0,4}灸|温和灸|隔盐灸|隔姜灸|艾炷灸|以灸为主|灸法为主|不用针|重灸/.test(text);
  const saysNeedle = /毫针|针刺|浅刺|直刺|斜刺|平刺|留针|提插|捻转/.test(text);
  if (saysMoxa && !saysNeedle) return "灸";

  // 3) 补泻手法
  if (/平补平泻/.test(text)) return "平";
  if (/补法/.test(text)) return "补";
  if (/泻法|点刺出血|刺络/.test(text)) return "泻";
  return "平";
}

// ---------------------------------------------------------------------------
// 几何：一支毫针 = 针尖 + 针身 + 针柄(铜丝缠绕纹) + 针尾
// 局部坐标：进针点在原点，+Y 为「朝向体外」，针尖位于 -Y 侧
// ---------------------------------------------------------------------------
function makeHandleGeometry(handleR, handleLen) {
  // 针柄：主体圆柱 + 螺旋缠绕纹（用若干细圆环近似铜丝缠绕）
  const geos = [];
  const core = new THREE.CylinderGeometry(handleR * 0.42, handleR * 0.42, handleLen, 8);
  core.translate(0, handleLen / 2, 0);
  geos.push(core);

  const rings = 9;
  for (let i = 0; i < rings; i++) {
    const t = (i + 0.5) / rings;
    const ring = new THREE.TorusGeometry(handleR * 0.5, handleR * 0.34, 5, 10);
    ring.rotateX(Math.PI / 2);
    ring.translate(0, t * handleLen, 0);
    geos.push(ring);
  }
  // 针尾（环形柄尾）
  const tail = new THREE.TorusGeometry(handleR * 0.62, handleR * 0.3, 6, 12);
  tail.rotateX(Math.PI / 2);
  tail.translate(0, handleLen + handleR * 0.5, 0);
  geos.push(tail);

  return mergeGeometries(geos);
}

// 轻量的 BufferGeometry 合并（避免额外依赖 BufferGeometryUtils）
function mergeGeometries(geos) {
  let vertexCount = 0;
  let indexCount = 0;
  for (const g of geos) {
    vertexCount += g.attributes.position.count;
    indexCount += g.index ? g.index.count : g.attributes.position.count;
  }
  const position = new Float32Array(vertexCount * 3);
  const normal = new Float32Array(vertexCount * 3);
  const index = new Uint32Array(indexCount);

  let vOff = 0;
  let iOff = 0;
  for (const g of geos) {
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    position.set(p, vOff * 3);
    normal.set(n, vOff * 3);
    const cnt = g.attributes.position.count;
    if (g.index) {
      const gi = g.index.array;
      for (let i = 0; i < gi.length; i++) index[iOff + i] = gi[i] + vOff;
      iOff += gi.length;
    } else {
      for (let i = 0; i < cnt; i++) index[iOff + i] = i + vOff;
      iOff += cnt;
    }
    vOff += cnt;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(position, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  return merged;
}

// ---------------------------------------------------------------------------
// 针管理器
// ---------------------------------------------------------------------------
export class NeedleManager {
  constructor(scene, H) {
    this.H = H;
    this.group = new THREE.Group();
    this.group.renderOrder = 6;
    scene.add(this.group);
    this.needles = [];
    this.enabled = true;

    this.shaftR = H * 0.00085;   // 针身半径（略夸张以便可见）
    this.handleR = H * 0.0026;   // 针柄半径
    this.handleLen = H * 0.021;  // 针柄长约 2cm@1.7m

    // 共享几何
    this.tipGeo = new THREE.ConeGeometry(this.shaftR, H * 0.0045, 8);
    this.tipGeo.translate(0, H * 0.00225, 0);
    this.shaftGeo = new THREE.CylinderGeometry(this.shaftR, this.shaftR, 1, 8);
    this.shaftGeo.translate(0, 0.5, 0); // 底端在原点，沿 +Y
    this.handleGeo = makeHandleGeometry(this.handleR, this.handleLen);

    // 艾炷：禁针只灸之穴（如神阙）与纯灸法处方（如灸至阴转胎）用之
    this.moxaGeo = new THREE.ConeGeometry(H * 0.008, H * 0.017, 12);
    this.moxaGeo.translate(0, H * 0.0085, 0);

    // 光晕贴图：Sprite 不给贴图就是一块实心方片，叠上辉光后期后尤其扎眼
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.3, "rgba(255,255,255,0.45)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    this.glowTex = new THREE.CanvasTexture(c);

    this.steelMat = new THREE.MeshStandardMaterial({
      color: 0xd9e2e6, metalness: 0.92, roughness: 0.22,
      emissive: 0x2b3338, emissiveIntensity: 0.5,
    });
  }

  clear() {
    for (const n of this.needles) {
      this.group.remove(n.root);
      n.root.traverse((o) => { if ((o.isMesh || o.isSprite) && o.material?.dispose && o.material !== this.steelMat) o.material.dispose(); });
    }
    this.needles = [];
  }

  setVisible(v) {
    this.enabled = v;
    this.group.visible = v;
  }

  // 计算进针轴（指向体外的单位向量）与深度
  static insertionAxis(point, normal, side) {
    const n = normal.clone().normalize();
    const nd = point.needling || {};
    const deg = typeof nd.deg === "number" ? nd.deg : 90;

    if (deg >= 88) return n; // 直刺

    // 切向：由 towardPoint 或 toward 求得，再投影到切平面
    let t = null;
    if (nd.towardPoint) {
      const target = new THREE.Vector3(
        nd.towardPoint[0] * (side === -1 ? -1 : 1),
        nd.towardPoint[1],
        nd.towardPoint[2]
      );
      const here = new THREE.Vector3(
        point.pos[0] * (side === -1 ? -1 : 1),
        point.pos[1],
        point.pos[2]
      );
      t = target.sub(here); // 由穴位指向目标（针尖前进方向）
      t.negate();           // 轴向取「朝体外」的一端，故取反
    } else if (nd.toward) {
      const v = TOWARD_VECTORS[nd.toward];
      if (v) {
        t = new THREE.Vector3(v[0] * (side === -1 ? -1 : 1), v[1], v[2]);
        // toward 描述的是针尖前进方向，轴向朝体外故取反
        t.negate();
      }
    }
    if (!t || t.lengthSq() < 1e-8) {
      // 缺省切向：沿身体向上
      t = new THREE.Vector3(0, 1, 0);
    }
    // 投影到切平面并归一化
    t.addScaledVector(n, -t.dot(n));
    if (t.lengthSq() < 1e-8) {
      t = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y);
      if (t.lengthSq() < 1e-8) t = new THREE.Vector3(1, 0, 0);
    }
    t.normalize();

    const rad = (deg * Math.PI) / 180;
    return n.multiplyScalar(Math.sin(rad)).addScaledVector(t, Math.cos(rad)).normalize();
  }

  // 在某个穴位下针（或下艾炷）
  insert({ point, meridian, skinPos, normal, side, method = "平", role = "main", note = "" }) {
    const nd = point.needling || {};
    const style = METHOD_STYLE[method] || METHOD_STYLE["平"];
    const isMoxa = method === "灸";

    const axis = NeedleManager.insertionAxis(point, normal, side);

    const root = new THREE.Group();
    root.position.copy(skinPos);
    // 局部 +Y 对齐到 axis（朝体外）
    root.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);

    // 得气/温热辉光：穴位处的一点光晕
    const glowMat = new THREE.SpriteMaterial({
      map: this.glowTex, color: style.glow, transparent: true, opacity: 0.0,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.renderOrder = 998;
    root.add(glow);

    const rec = {
      root, glow, glowMat, axis, style,
      point, meridian, role, note, method, isMoxa,
      t: 0,                       // 进针/施灸动画进度 0→1
      delay: this.needles.length * 0.09,
      depth: 0, exposed: 0,
    };

    if (isMoxa) {
      // 禁针只灸之穴不下针，改置艾炷于体表之上
      const moxaMat = new THREE.MeshStandardMaterial({
        color: 0x8a5a2b, roughness: 0.92, metalness: 0.04,
        emissive: 0xff7a2a, emissiveIntensity: 0.5,
      });
      const cone = new THREE.Mesh(this.moxaGeo, moxaMat);
      cone.position.set(0, this.H * 0.004, 0);
      root.add(cone);
      rec.cone = cone;
      rec.moxaMat = moxaMat;
    } else {
      const cun = typeof nd.cun === "number" ? nd.cun : 0.5;
      const depth = Math.max(this.H * CUN_RATIO * cun, this.H * 0.003);
      const exposed = this.H * 0.016; // 露在体外的针身长度

      // 针身：自针尖(-depth) 向上贯穿皮肤，直至针柄根部(+exposed)
      const shaft = new THREE.Mesh(this.shaftGeo, this.steelMat);
      shaft.scale.set(1, depth + exposed, 1);
      shaft.position.set(0, -depth, 0);
      root.add(shaft);

      // 针尖（体内端）
      const tip = new THREE.Mesh(this.tipGeo, this.steelMat);
      tip.rotation.x = Math.PI; // 尖端朝下（朝体内）
      tip.position.set(0, -depth, 0);
      root.add(tip);

      // 针柄
      const handleMat = new THREE.MeshStandardMaterial({
        color: style.handle, metalness: 0.78, roughness: 0.34,
        emissive: style.handle, emissiveIntensity: 0.32,
      });
      const handle = new THREE.Mesh(this.handleGeo, handleMat);
      handle.position.set(0, exposed, 0);
      root.add(handle);

      Object.assign(rec, { shaft, tip, handle, handleMat, depth, exposed });
    }

    root.userData = { point, meridian, role, note, method };
    this.group.add(root);
    this.needles.push(rec);
    return rec;
  }

  // 每帧：进针动画 + 提插捻转（行针）
  update(elapsed, dt) {
    if (!this.enabled) return;
    for (const n of this.needles) {
      // 进针：沿轴由外向内推进
      if (n.t < 1) {
        n.t = Math.min(1, n.t + dt / 0.45);
      }
      const ease = 1 - Math.pow(1 - Math.max(0, (n.t * 1.25) - n.delay * 0.6), 3);
      const e = THREE.MathUtils.clamp(ease, 0, 1);

      if (n.isMoxa) {
        // 艾炷：燃烧的明灭，不作提插捻转
        const burn = 0.6 + 0.4 * Math.sin(elapsed * 2.2 + n.delay * 5);
        n.moxaMat.emissiveIntensity = 0.35 + burn * 0.75;
        n.cone.scale.setScalar(0.6 + e * 0.4);
        n.glowMat.opacity = e * 0.8 * (0.5 + burn * 0.5);
        const ms = this.H * 0.05 * (0.85 + burn * 0.35);
        n.glow.scale.set(ms, ms, 1);
        continue;
      }

      // 未进针到位时，整支针沿针轴停在体外，随进针动画推入
      const out = (1 - e) * n.depth * 1.6;

      // 行针：捻转（绕针轴自转）+ 提插（沿针轴微动）
      const twist = n.style.twist;
      const spin = twist > 0 ? Math.sin(elapsed * 2.6 + n.delay * 3) * 0.9 * twist : 0;
      const thrust = twist > 0 ? Math.sin(elapsed * 1.7 + n.delay * 2) * n.depth * 0.05 * twist : 0;

      n.handle.rotation.y = spin * 3.2;
      n.shaft.rotation.y = spin * 3.2;

      const offset = out + (e >= 1 ? thrust : 0);
      n.shaft.position.y = -n.depth + offset;
      n.tip.position.y = -n.depth + offset;
      n.handle.position.y = n.exposed + offset;

      // 得气辉光：进针到位后脉动
      const pulse = 0.45 + 0.3 * Math.sin(elapsed * 3.1 + n.delay * 4);
      n.glowMat.opacity = e * 0.5 * pulse;
      const gs = this.H * 0.028 * (0.85 + pulse * 0.3);
      n.glow.scale.set(gs, gs, 1);
    }
  }
}
