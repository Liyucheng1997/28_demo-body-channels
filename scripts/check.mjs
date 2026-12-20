import { strict as assert } from "node:assert";
import { NodeIO } from "@gltf-transform/core";
import { EXTMeshoptCompression } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import * as T from "three";
import { MeshBVH, acceleratedRaycast } from "three-mesh-bvh";
import { MERIDIANS, findPoint } from "../src/data/meridians.js";
import { PRESCRIPTIONS, collectCodes } from "../src/data/prescriptions.js";
import { createSurface, focusView } from "../src/surface.js";
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression])
  .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
const src = (await io.read("public/models/atlas.glb")).getRoot().listMeshes()[0].listPrimitives()[0];
const geo = new T.BufferGeometry();
geo.setAttribute("position", new T.BufferAttribute(src.getAttribute("POSITION").getArray(), 3));
geo.setIndex(new T.BufferAttribute(src.getIndices().getArray(), 1));
geo.boundsTree = new MeshBVH(geo);
const mesh = new T.Mesh(geo);
mesh.raycast = acceleratedRaycast;
mesh.rotation.y = -Math.PI / 2;
const box = new T.Box3().setFromObject(mesh);
const H = box.max.y - box.min.y;
box.getCenter(mesh.position).negate();
mesh.position.y = -box.min.y;
mesh.updateMatrixWorld();
const skin = createSurface([mesh], H);
const seen = new Set(),
  invisible = [],
  gaps = [];
let total = 0,
  maxGap = 0;
for (const m of MERIDIANS) {
  for (const side of m.bilateral ? [1, -1] : [0]) {
    const points = [];
    for (const p of m.points) {
      const bilateral = p.bilateral ?? m.bilateral;
      if (side < 0 && !bilateral) continue;
      if (side >= 0) {
        assert(!seen.has(p.code), p.code);
        seen.add(p.code);
        assert(p.location, p.code);
      }
      const n = new T.Vector3(...(p.n || { F: [0, 0, 1], B: [0, 0, -1], U: [0, 1, 0] }[p.face])).normalize();
      const anchors = skin.locate(p, bilateral ? side : 0, n);
      assert.equal(anchors.length, p.code === "EX-HN1" ? 4 : 1);
      for (const { marker, surface } of anchors) {
        total++;
        if (!p.offLine) points.push({ marker, code: p.code });
        if (bilateral) assert(surface.x * side > 0, p.code);
        assert(
          geo.boundsTree.closestPointToPoint(mesh.worldToLocal(surface.clone())).distance < 1e-5,
          p.code,
        );
        const {direction:d, dist} = focusView([mesh], marker, n, bilateral ? side : 0, H);
        const ray = new T.Raycaster(marker.clone().addScaledVector(d, dist), d.negate(), 0, dist - H * 0.001);
        if (ray.intersectObject(mesh).length) invisible.push(p.code);
      }
    }
    if (!m.noLine) {
      const path = skin.path(points, side);
      for (const point of path.getPoints(path.points.length * 3)) {
        const gap = geo.boundsTree.closestPointToPoint(mesh.worldToLocal(point.clone())).distance / H;
        maxGap = Math.max(maxGap, gap);
        if (gap > 0.002)
          gaps.push([m.id, point.toArray().map((x) => Math.round((x / H) * 1000)), gap.toFixed(4)]);
      }
    }
  }
}
for (const rx of PRESCRIPTIONS) {
  for (let i = -1; i < (rx.patterns?.length || 0); i++) {
    for (const item of collectCodes(
      rx,
      i,
      (rx.symptomatic || []).map((s) => s.when),
    ))
      assert(findPoint(item.code), item.code);
  }
}
console.log({
  codes: seen.size,
  markers: total,
  prescriptions: PRESCRIPTIONS.length,
  invisible,
  maxGap,
  gaps: JSON.stringify(gaps.slice(0, 24)),
});
assert.equal(seen.size, 132);
assert.equal(total, 243);
assert.equal(invisible.length, 0);
assert.equal(gaps.length, 0);
