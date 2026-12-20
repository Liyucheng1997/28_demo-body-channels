import { NodeIO, Document } from "@gltf-transform/core";
import { EXTMeshoptCompression } from "@gltf-transform/extensions";
import { MeshoptEncoder, MeshoptSimplifier } from "meshoptimizer";
import * as T from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { MeshBVH } from "three-mesh-bvh";

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO()
  .registerExtensions([EXTMeshoptCompression])
  .registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const input = await io.read("public/models/3D铜人.glb");
const src = input.getRoot().listMeshes()[0].listPrimitives()[0];
const raw = new T.BufferGeometry();
raw.setAttribute("position", new T.BufferAttribute(src.getAttribute("POSITION").getArray(), 3));
raw.setIndex(new T.BufferAttribute(src.getIndices().getArray(), 1));
// Strip the painted channels and weld UV seams before reducing the scan.
const geo = mergeVertices(raw, 1e-6);
const positions = geo.attributes.position.array;
const [index] = MeshoptSimplifier.simplify(new Uint32Array(geo.index.array), positions, 3, 840000, 0.00045);
const [map, count] = MeshoptEncoder.reorderMesh(index, true, false);
const verts = new Float32Array(count * 3);
map.forEach((v, i) => {
  if (v < count) verts.set(positions.subarray(i * 3, i * 3 + 3), v * 3);
});
console.log(count, "vertices", index.length / 3, "faces");
// Alternating Laplacian passes soften surface noise while retaining the silhouette.
const adj = Array.from({ length: count }, () => new Set());
for (let i = 0; i < index.length; i++) {
  const a = index[i],
    b = index[i % 3 === 2 ? i - 2 : i + 1];
  adj[a].add(b);
  adj[b].add(a);
}
function smooth(data, stride, k) {
  const copy = data.slice();
  adj.forEach((neighbors, i) => {
    for (let d = 0; d < stride; d++) {
      let total = 0;
      for (const j of neighbors) total += copy[j * stride + d];
      data[i * stride + d] += k * (total / neighbors.size - copy[i * stride + d]);
    }
  });
}
// Blend the pelvis into a neutral teaching mannequin.
for (let i = 0; i < verts.length; i += 3) {
  const z = verts[i],
    y = verts[i + 1],
    x = verts[i + 2];
  const w = Math.exp(-((x / 0.036) ** 4) - ((y + 0.021) / 0.053) ** 4);
  if (z > 0) {
    const t = Math.max(0, Math.min(1, z / 0.027));
    verts[i + 1] += t * t * (3 - 2 * t) * w * 0.024;
    verts[i] *= 1 - 0.32 * w;
  }
}
for (let i = 0; i < 14; i++) {
  smooth(verts, 3, 0.56);
  smooth(verts, 3, -0.32);
}
const torso = verts.slice();
for (let i = 0; i < 55; i++) smooth(torso, 3, 0.53);
for (let i = 0; i < verts.length; i += 3) {
  const k = Math.exp(-((verts[i + 2] / 0.047) ** 4) - ((verts[i + 1] + 0.01) / 0.055) ** 4);
  for (let d = 0; d < 3; d++) verts[i + d] += (torso[i + d] - verts[i + d]) * k;
}
const model = new T.BufferGeometry();
model.setAttribute("position", new T.BufferAttribute(verts, 3));
model.setIndex(new T.BufferAttribute(index, 1));
model.computeVertexNormals();
const normals = model.attributes.normal.array;
smooth(normals, 3, 0.42);
model.normalizeNormals();
// Bake a short-range, cosine weighted ambient occlusion field into vertex colour.
const tree = new MeshBVH(model, { indirect: true });
const ray = new T.Ray(),
  n = new T.Vector3(),
  q = new T.Quaternion(),
  up = new T.Vector3(0, 1, 0);
const ao = new Float32Array(count);
const samples = 28;
for (let i = 0; i < count; i++) {
  n.fromArray(normals, 3 * i);
  q.setFromUnitVectors(up, n);
  ray.origin.fromArray(verts, 3 * i).addScaledVector(n, 0.00024);
  let dark = 0;
  for (let j = 0; j < samples; j++) {
    const t = (j + 0.5) / samples,
      a = (i + j) * 2.39996323;
    ray.direction
      .set(Math.sqrt(t) * Math.cos(a), Math.sqrt(1 - t), Math.sqrt(t) * Math.sin(a))
      .applyQuaternion(q);
    const hit = tree.raycastFirst(ray, T.DoubleSide, 0, 0.115);
    if (hit) dark += 1 - hit.distance / 0.115;
  }
  ao[i] = Math.max(0.09, (1 - dark / samples) ** 1.85);
}
for (let i = 0; i < 3; i++) smooth(ao, 1, 0.6);
const colors = new Uint8Array(count * 4);
ao.forEach((a, i) => colors.set([a * 255, a * 255, a * 255, 255], i * 4));
const doc = new Document(),
  buf = doc.createBuffer();
const attr = (data, type) => doc.createAccessor().setBuffer(buf).setType(type).setArray(data);
const prim = doc
  .createPrimitive()
  .setIndices(attr(index, "SCALAR"))
  .setAttribute("POSITION", attr(verts, "VEC3"))
  .setAttribute("NORMAL", attr(normals, "VEC3"))
  .setAttribute("COLOR_0", attr(colors, "VEC4").setNormalized(true));
doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(prim)));
doc
  .createExtension(EXTMeshoptCompression)
  .setRequired(true)
  .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write("public/models/atlas.glb", doc);
