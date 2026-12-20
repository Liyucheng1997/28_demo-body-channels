import * as T from "three";

// Model-specific landmarks in thousandths of stature. +X is the figure's left.
// The data catalogue keeps its independent fallback coordinates.
const anchors = {
  LU1: [83, 781, 30],
  LU5: [151, 643, -16],
  LU7: [181, 544, -4],
  LU9: [185, 514, 7],
  LU10: [193, 481, 31],
  LU11: [219, 448, 33],
  LI1: [210, 413, 5],
  LI2: [211, 449, 7],
  LI4: [204, 470, -8],
  LI10: [168, 614, -27],
  LI11: [165, 645, -33],
  LI15: [126, 793, 3],
  LI20: [14, 900, 56],
  ST2: [23, 920, 52],
  ST4: [20, 884, 51],
  ST6: [36, 883, 24],
  ST7: [43, 910, 16],
  ST8: [39, 967, 30],
  ST21: [28, 671, 60],
  ST25: [28, 619, 60],
  ST28: [28, 556, 58],
  ST29: [28, 536, 55],
  ST36: [76, 274, 6],
  ST37: [77, 235, 5],
  ST38: [77, 208, 3],
  ST40: [87, 208, 0],
  ST44: [85, 27, 73],
  SP3: [53, 20, 45],
  SP4: [50, 22, 32],
  SP6: [46, 108, -24],
  SP8: [32, 244, -27],
  SP9: [33, 285, -26],
  SP10: [39, 369, 29],
  SP21: [89, 700, -25],
  HT1: [105, 736, -12],
  HT3: [123, 643, -19],
  HT5: [156, 530, 4],
  HT7: [158, 514, 8],
  HT9: [170, 414, 3],
  SI3: [156, 455, -11],
  SI9: [116, 744, -75],
  SI11: [74, 746, -95],
  SI18: [32, 903, 44],
  SI19: [48, 916, 4],
  BL1: [12, 928, 54],
  BL2: [12, 940, 57],
  BL7: [22, 998, -12],
  BL10: [21, 871, -45],
  BL12: [24, 797, -84],
  BL13: [24, 784, -88],
  BL14: [24, 771, -89],
  BL15: [24, 758, -90],
  BL17: [24, 732, -90],
  BL18: [24, 706, -85],
  BL19: [24, 693, -80],
  BL20: [24, 680, -78],
  BL21: [24, 667, -77],
  BL23: [24, 620, -70],
  BL25: [24, 581, -76],
  BL28: [24, 538, -86],
  BL32: [16, 538, -85],
  BL40: [59, 305, -61],
  BL43: [54, 771, -94],
  BL57: [67, 182, -64],
  BL60: [91, 58, -43],
  BL62: [95, 43, -23],
  BL67: [116, 14, 55],
  KI1: [78, 0, 35],
  KI3: [45, 58, -41],
  KI6: [46, 44, -26],
  KI7: [46, 91, -40],
  KI27: [30, 795, 25],
  PC3: [137, 643, -14],
  PC4: [158, 571, -3],
  PC6: [166, 539, 3],
  PC8: [181, 464, 12],
  PC9: [195, 398, -1],
  TE1: [183, 401, -5],
  TE3: [174, 451, -18],
  TE5: [166, 539, -42],
  TE6: [163, 552, -46],
  TE14: [129, 793, -63],
  TE17: [47, 898, -14],
  TE23: [36, 937, 43],
  GB2: [47, 907, 4],
  GB8: [47, 961, -8],
  GB14: [23, 956, 56],
  GB20: [33, 875, -35],
  GB21: [77, 834, -32],
  GB30: [97, 515, -64],
  GB31: [104, 410, -11],
  GB34: [99, 282, -15],
  GB39: [91, 108, -21],
  GB40: [94, 49, 1],
  GB41: [100, 34, 32],
  GB43: [106, 24, 52],
  GB44: [108, 17, 67],
  LR1: [79, 18, 93],
  LR2: [78, 25, 79],
  LR3: [74, 35, 51],
  LR8: [27, 305, -32],
  LR13: [85, 679, 6],
  LR14: [60, 704, 46],
  GV1: [0, 480, -68],
  GV3: [0, 581, -76],
  GV4: [0, 620, -68],
  GV14: [0, 825, -75],
  GV16: [0, 874, -46],
  GV20: [0, 1000, -5],
  GV23: [0, 971, 55],
  GV25: [0, 905, 74],
  GV26: [0, 893, 62],
  CV3: [0, 536, 55],
  CV4: [0, 556, 58],
  CV6: [0, 588, 60],
  CV8: [0, 619, 60],
  CV9: [0, 632, 61],
  CV10: [0, 645, 61],
  CV12: [0, 671, 61],
  CV13: [0, 684, 61],
  CV14: [0, 697, 61],
  CV17: [0, 739, 58],
  CV22: [0, 819, 19],
  CV23: [0, 850, 23],
  CV24: [0, 872, 58],
  "EX-HN3": [0, 940, 59],
  "EX-HN4": [23, 940, 54],
  "EX-HN5": [43, 929, 27],
  安眠: [41, 886, -29],
  "EX-B1": [9, 825, -74],
  "EX-UE8": [181, 464, -23],
};

// Intermediate guides keep sparse routes on the intended limb and side of the trunk.
const guides = {
  LU5: [
    [112, 747, 0],
    [128, 691, -4],
  ],
  LI15: [[151, 701, -25]],
  LI20: [
    [94, 817, -8],
    [40, 844, 5],
    [30, 879, 49],
  ],
  ST21: [
    [44, 927, 25],
    [31, 881, 40],
    [34, 830, 12],
    [62, 787, 42],
    [62, 735, 59],
    [36, 701, 61],
  ],
  ST36: [
    [48, 486, 57],
    [66, 398, 49],
    [69, 323, 28],
  ],
  ST44: [
    [75, 95, -3],
    [79, 52, 36],
  ],
  SP6: [[47, 52, -10]],
  SP10: [[27, 312, 0]],
  SP21: [
    [38, 453, 54],
    [55, 539, 56],
    [57, 637, 54],
    [76, 689, 34],
  ],
  HT3: [[113, 706, -12]],
  SI9: [
    [157, 541, -40],
    [132, 645, -70],
  ],
  SI18: [
    [44, 815, -78],
    [40, 860, -34],
    [46, 895, 3],
  ],
  BL7: [[22, 971, 54]],
  BL10: [[22, 954, -70]],
  BL40: [
    [35, 496, -87],
    [56, 409, -70],
  ],
  BL67: [[105, 29, 25]],
  KI3: [[47, 17, 14]],
  KI27: [
    [34, 243, -46],
    [27, 311, -32],
    [23, 394, -6],
    [29, 464, 42],
    [8, 534, 58],
    [8, 675, 64],
    [27, 722, 64],
  ],
  TE14: [
    [139, 644, -70],
    [136, 725, -73],
  ],
  TE17: [
    [86, 827, -56],
    [45, 854, -40],
  ],
  TE23: [
    [40, 918, -30],
    [43, 943, -23],
    [49, 952, 19],
  ],
  GB20: [
    [47, 960, 2],
    [47, 926, -41],
  ],
  GB30: [
    [75, 803, 11],
    [92, 726, 14],
    [92, 662, -11],
    [109, 571, -20],
  ],
  LR8: [
    [48, 58, 4],
    [46, 144, -11],
    [32, 258, -17],
  ],
  LR13: [
    [23, 406, -6],
    [25, 467, 44],
    [44, 560, 56],
    [70, 627, 39],
  ],
  GV20: [[0, 961, -65]],
  CV23: [[0, 837, 21]],
  CV24: [[0, 859, 53]],
};
const directions = {
  LI4: [0.8, 0, -0.7],
  SI3: [-1, 0, -0.4],
  HT9: [-0.4, -0.7, 0.6],
  PC9: [0, -1, 0.3],
  TE1: [0, -0.7, -0.6],
  KI3: [-1, 0, -0.4],
  KI7: [-1, 0, -0.4],
  SP6: [-1, 0, 0.1],
  LR8: [-1, 0, -0.3],
  BL67: [1, 0, 0.5],
  ST44: [0, 1, 0.4],
  LR3: [0, 1, 0.35],
  GB41: [0.2, 1, 0.3],
  GB43: [0.2, 1, 0.5],
  GB44: [0.4, 0.8, 0.7],
  LR2: [0, 1, 0.6],
  LR1: [0, 1, 0.6],
  GB21: [0, 1, 0.25],
  HT1: [-0.35, 0, 1],
  CV23: [0, -0.25, 1],
};
const crown = [
  [0, 1000, 11],
  [0, 1000, -21],
  [16, 1000, -5],
  [-16, 1000, -5],
];

export function createSurface(meshes, H) {
  function fromLocal(xyz, side) {
    const v = new T.Vector3(...xyz).multiplyScalar(H / 1000);
    if (side < 0) v.x *= -1;
    return v;
  }
  function nearest(v) {
    let best,
      d = Infinity;
    for (const mesh of meshes) {
      const hit = mesh.geometry.boundsTree.closestPointToPoint(mesh.worldToLocal(v.clone()));
      const w = mesh.localToWorld(hit.point);
      if (w.distanceTo(v) < d) {
        d = w.distanceTo(v);
        best = w;
      }
    }
    return best;
  }
  function locate(p, side, normal) {
    if (directions[p.code]) normal.set(...directions[p.code]).normalize();
    if (side < 0) normal.x *= -1;
    const targets = p.code === "EX-HN1" ? crown : [anchors[p.code] || p.pos.map((x) => 1000 * x)];
    return targets.map((xyz) => {
      const target = fromLocal(xyz, side);
      // Cast within a small neighbourhood so an inner-leg anchor cannot hit the other leg.
      const ray = new T.Raycaster(
        target.clone().addScaledVector(normal, H * 0.032),
        normal.clone().negate(),
        0,
        H * 0.064,
      );
      ray.firstHitOnly = true;
      const hit = ray.intersectObjects(meshes, false)[0];
      const surface = hit && hit.point.distanceTo(target) < H * 0.017 ? hit.point : nearest(target);
      return { surface, marker: surface.clone().addScaledVector(normal, 0.002 * H) };
    });
  }
  function path(points, side) {
    const knots = [];
    for (const { marker, code } of points) {
      for (const v of guides[code] || []) knots.push(fromLocal(v, side));
      knots.push(marker);
    }
    const route = new T.CatmullRomCurve3(knots);
    const samples = route.getSpacedPoints(Math.ceil(route.getLength() / (H * 0.0035)));
    const snapped = [];
    // Subdivide jumps around concave areas (ear, jaw, groin) before smoothing.
    function connect(a, b, depth = 0) {
      if (a && a.distanceTo(b) > H * 0.004 && depth < 6) {
        const mid = nearest(a.clone().lerp(b, 0.5));
        if (mid.distanceTo(a) > H * 0.0002 && mid.distanceTo(b) > H * 0.0002) {
          connect(a, mid, depth + 1);
          connect(mid, b, depth + 1);
          return;
        }
      }
      snapped.push(b);
    }
    for (const sample of samples) connect(snapped.at(-1), nearest(sample));
    // Relax tiny scan grooves without bridging a large gap between body parts.
    return new T.CatmullRomCurve3(
      snapped.map((v, i) => {
        if (!i || i === snapped.length - 1) return v;
        return nearest(
          v
            .clone()
            .multiplyScalar(0.5)
            .addScaledVector(snapped[i - 1], 0.25)
            .addScaledVector(snapped[i + 1], 0.25),
        );
      }),
    );
  }
  return { locate, path };
}

// Search outward from the preferred view. The opposite knee, fingers or jaw
// can block a camera aligned to the nominal anatomical direction.
function visibleDirection(meshes, target, normal, distance, H) {
  const ray = new T.Raycaster();
  ray.firstHitOnly = true;
  ray.far = distance - H * 0.001;
  const preferred = normal.clone().normalize();
  const candidates = [preferred];
  for (let i = 0; i < 160; i++) {
    const y = 1 - (2 * (i + 0.5)) / 160,
      radius = Math.sqrt(1 - y * y),
      theta = i * 2.39996323;
    candidates.push(new T.Vector3(radius * Math.sin(theta), y, radius * Math.cos(theta)));
  }
  candidates.sort((a, b) => preferred.dot(b) - preferred.dot(a));
  for (const dir of candidates) {
    const phi = Math.acos(dir.y);
    if (phi < 0.13 || phi > Math.PI - 0.13) continue;
    ray.set(target.clone().addScaledVector(dir, distance), dir.clone().negate());
    if (!ray.intersectObjects(meshes, false).length) return dir;
  }
  return preferred;
}

export function focusView(meshes, target, normal, side, H) {
  const n = normal.clone();
  if (n.x * side < -0.5 && target.y < H * 0.35) {
    // Look past the opposite leg rather than through it.
    n.z = n.z < 0 ? -2 : 2;
    n.x *= 0.55;
  }
  const h = target.y / H;
  const close = h > 0.85 || h < 0.09 || Math.abs(target.x) > H * 0.15;
  const dist = H * (close ? 0.39 : 0.62);
  return { direction: visibleDirection(meshes, target, n, dist, H), dist };
}
