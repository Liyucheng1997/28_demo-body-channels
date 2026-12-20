import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export function createStage({ renderer, scene, camera, controls }) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.035).texture;
  scene.environmentIntensity = 0.38;
  pmrem.dispose();
  room.dispose();
  function light(color, strength, x, y, z) {
    const lamp = new THREE.DirectionalLight(color, strength);
    lamp.position.set(x, y, z);
    scene.add(lamp);
    return lamp;
  }
  light(0xffeed9, 2.15, -3, 4, 3);
  light(0xc1def3, 0.64, 3, 1, 2);
  light(0xb6fff2, 2.1, 2, 1, -2);
  light(0xffebce, 1.1, -3, 2, -3);
  scene.add(new THREE.HemisphereLight(0xfff8ee, 0x899da5, 0.54));
  const rig = { autoRotate: false };
  const home = { target: new THREE.Vector3(), dist: 1.9 };
  const views = { front: [0, 0.015, 1], back: [0, 0.015, -1], left: [1, 0.015, 0], right: [-1, 0.015, 0] };
  let H = 1,
    anim = null,
    full = true,
    view = "front";
  const offset = new THREE.Vector3(),
    sph = new THREE.Spherical();
  const inset = { x: 0, y: 0 };
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  function markView(id) {
    view = id;
    document.querySelectorAll("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === id));
  }
  function manual() {
    anim = null;
    full = false;
    markView(null);
  }
  controls.addEventListener("start", manual);
  controls.autoRotateSpeed = 0.65;
  function flyTo(target, dir, dist, dur = 0.72) {
    full = false;
    markView(null);
    const from = new THREE.Spherical().setFromVector3(offset.copy(camera.position).sub(controls.target));
    const to = new THREE.Spherical().setFromVector3(offset.copy(dir).normalize().multiplyScalar(dist));
    to.phi = THREE.MathUtils.clamp(to.phi, 0.13, Math.PI - 0.13);
    const diff = to.theta - from.theta;
    anim = {
      start: performance.now(),
      duration: reduce.matches ? 0 : dur * 1000,
      from,
      to,
      delta: Math.atan2(Math.sin(diff), Math.cos(diff)),
      a: controls.target.clone(),
      b: target.clone(),
    };
  }
  function setView(name, dur) {
    flyTo(home.target, new THREE.Vector3(...views[name]), home.dist, dur);
    full = true;
    markView(name);
  }
  function setInsets({ left, right, top, bottom }) {
    const w = innerWidth,
      h = innerHeight;
    const x = (left - right) / 2,
      y = (top - bottom) / 2;
    if (inset.x === x && inset.y === y && inset.w === w && inset.h === h) return;
    Object.assign(inset, { x, y, w, h });
    camera.setViewOffset(w, h, -x, -y, w, h);
    const fit = Math.max(
      (1.055 * h) / Math.max(100, h - top - bottom),
      (0.51 * h) / Math.max(120, w - left - right),
    );
    home.dist = (H * fit) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    if (full) {
      if (anim) anim.to.radius = home.dist;
      else camera.position.sub(controls.target).setLength(home.dist).add(controls.target);
    }
  }
  function setHeight(h) {
    H = h;
    inset.w = 0;
    home.target.set(0, H * 0.5, 0);
    controls.minDistance = 0.12 * H;
    controls.maxDistance = 8 * H;
    controls.target.copy(home.target);
    camera.position.copy(home.target).add(new THREE.Vector3(...views.front).multiplyScalar(home.dist));
    markView("front");
  }
  function zoom(factor) {
    manual();
    camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
    controls.update();
  }
  function update(elapsed, dt) {
    if (anim) {
      const t = anim.duration ? Math.min(1, (performance.now() - anim.start) / anim.duration) : 1;
      const k = t * t * (3 - 2 * t);
      controls.target.lerpVectors(anim.a, anim.b, k);
      sph.radius = THREE.MathUtils.lerp(anim.from.radius, anim.to.radius, k);
      sph.phi = THREE.MathUtils.lerp(anim.from.phi, anim.to.phi, k);
      sph.theta = anim.from.theta + anim.delta * k;
      camera.position.copy(controls.target).add(offset.setFromSpherical(sph));
      if (t >= 1) anim = null;
    }
    controls.autoRotate = rig.autoRotate && !anim;
    if (controls.autoRotate && view) markView(null);
    controls.update(dt);
    camera.updateMatrixWorld();
  }
  function resize(w, h) {
    renderer.setSize(w, h, false);
    inset.w = 0;
  }
  return {
    rig,
    home,
    setHeight,
    setInsets,
    flyTo,
    setView,
    zoom,
    update,
    resize,
    render: () => renderer.render(scene, camera),
    isFlying: () => !!anim,
  };
}
