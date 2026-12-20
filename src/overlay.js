import * as T from "three";

// Labels and picking share the same projected, unoccluded set of points.
export function createOverlay(state, camera) {
  const canvas = document.querySelector("#overlay"),
    ctx = canvas.getContext("2d");
  const ray = new T.Raycaster(),
    v = new T.Vector3(),
    previous = new T.Matrix4(),
    matrix = new T.Matrix4();
  ray.firstHitOnly = true;
  const featured = [
    "EX-HN3",
    "LI20",
    "LU1",
    "CV17",
    "LU5",
    "CV12",
    "ST25",
    "PC6",
    "PC8",
    "SP10",
    "ST36",
    "ST40",
    "LR3",
    "GV14",
    "BL13",
    "BL23",
    "BL40",
    "BL57",
    "GB21",
    "GB31",
    "GB34",
    "GB39",
  ];
  let dots = [],
    labels = [],
    dirty = true,
    hovered,
    ratio;
  function circle(x, y, r, fill, stroke, width = 1) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }
  function render(ins) {
    const w = canvas.clientWidth,
      h = canvas.clientHeight,
      dpr = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!dirty && previous.equals(matrix) && ratio === dpr) return;
    previous.copy(matrix);
    dirty = false;
    ratio = dpr;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    // Fractional browser zoom rounds backing dimensions independently on each axis.
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const left = ins.left,
      right = w - ins.right,
      mid = (left + right) / 2;
    const top = ins.top,
      bottom = h - ins.bottom;
    const focus = state.activeMeridian || state.activeRx;
    dots = [];
    labels = [];
    for (const obj of state.pointMeshes) {
      if (!obj.visible || state.hideDots) continue;
      const { position: p, userData: u } = obj;
      v.copy(p).applyMatrix4(matrix);
      const x = ((v.x + 1) * w) / 2,
        y = ((1 - v.y) * h) / 2;
      if (Math.abs(v.z) > 1 || x < left || x > right || y < top - 12 || y > bottom + 14) continue;
      const distance = camera.position.distanceTo(p);
      if (state.model?.visible) {
        ray.set(camera.position, v.subVectors(p, camera.position).normalize());
        ray.far = distance - state.H * 0.001;
        if (ray.intersectObjects(state.bodyMeshes, false).length) continue;
      }
      const code = u.point.code;
      const rank = obj.selected ? -3 : featured.includes(code) ? featured.indexOf(code) : 100;
      dots.push({ x, y, obj, code, rank, color: u.meridian.color });
    }
    dots.sort((a, b) => a.rank - b.rank);
    const used = new Set();
    const narrow = right - left < 590;
    const maxRows = Math.max(2, Math.floor((bottom - top) / (focus ? 40 : narrow ? 120 : 78)));
    for (const dot of dots) {
      const { x, y, obj, code, rank, color } = dot;
      if (!state._labelsOn || (!obj.selected && state.activePointKey && !state.activeRx)) continue;
      if (used.has(code)) continue;
      if (!focus && rank === 100 && dots.length > 40 && labels.length >= 5) continue;
      const balance = labels.filter((l) => l.dir < 0).length - labels.filter((l) => l.dir > 0).length;
      const dir = Math.abs(x - mid) > 10 ? Math.sign(x - mid) : balance <= 0 ? -1 : 1;
      const sideLimit = Math.ceil(maxRows / 2);
      const group = labels.filter((l) => l.dir === dir);
      if (group.length >= sideLimit) continue;
      if (!focus && rank >= 0 && group.length >= sideLimit - 1 && y < top + (bottom - top) * 0.77) continue;
      const name = obj.userData.point.name;
      const width = name.length * 18 + (!narrow && code !== name ? code.length * 7 + 10 : 0);
      const gap = Math.min(
        (right - left) / 2 - width - (narrow ? 14 : 55),
        Math.max(145, (bottom - top) * 0.34),
      );
      let tx = mid + dir * gap;
      if ((tx - x) * dir < 21) tx = x + dir * 24;
      if (tx - width * (dir < 0) < left + 6 || tx + width * (dir > 0) > right - 6) continue;
      let ty = Math.max(top + 14, Math.min(bottom - 12, y));
      const spacing = focus ? 30 : Math.max(42, (bottom - top) * 0.085);
      if (group.some((l) => Math.abs(l.ty - ty) < spacing)) {
        if (!focus) continue;
        const free = [-32, 32, -64, 64]
          .map((d) => ty + d)
          .find((t) => t > top + 12 && t < bottom - 10 && group.every((l) => Math.abs(l.ty - t) >= 29));
        if (!free) continue;
        ty = free;
      }
      if (ty < top + 50 && (dir < 0 ? tx - width < left + 167 : tx + width > right - 227) && !obj.selected)
        continue;
      if (w >= 1060 && h >= 670 && dir < 0 && tx - width < left + 135 && ty < top + 360 && !obj.selected)
        continue;
      labels.push({ ...dot, tx, ty, dir, width });
      used.add(code);
      const end = tx - dir * 11;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (end - x) * 0.43, ty);
      ctx.lineTo(end, ty);
      ctx.lineWidth = 1;
      ctx.strokeStyle = color + "ef";
      ctx.stroke();
      circle(end, ty, 2.4, color);
      ctx.textBaseline = "middle";
      ctx.textAlign = dir < 0 ? "right" : "left";
      if (focus || hovered === obj) {
        ctx.fillStyle = "#fff9eaea";
        ctx.beginPath();
        ctx.roundRect(tx - (dir < 0 ? width : 0) - 5, ty - 12, width + 10, 24, 5);
        ctx.fill();
      }
      ctx.shadowBlur = 4;
      ctx.shadowColor = "#fffaed";
      ctx.font = 'bold 17px "STKaiti","KaiTi","Songti SC",serif';
      ctx.fillStyle = "#26362d";
      ctx.fillText(name, tx, ty);
      if (!narrow && code !== name) {
        ctx.font = "12px Consolas, monospace";
        ctx.fillStyle = "#725938";
        ctx.fillText(code, tx + dir * (name.length * 17 + 8), ty + 0.5);
      }
      ctx.shadowBlur = 0;
    }
    for (const { x, y, obj, color } of dots.slice().reverse()) {
      const active = obj === hovered || obj.selected;
      const dense = obj.position.y > state.H * 0.85 || obj.position.y < state.H * 0.06;
      const r = active
        ? 6
        : focus
          ? 4.3
          : Math.min(3.5, Math.max(2.2, (bottom - top) / 218)) * (dense ? 0.79 : 1);
      if (active) circle(x, y, r + 5, color + "4d", color, 1.6);
      ctx.globalAlpha = state.activePointKey && !active ? 0.65 : 1;
      circle(x, y, r, color, "#142228cc", 1);
      circle(x, y, r * 0.44, "#fffbea");
      ctx.globalAlpha = 1;
    }
  }
  function pick(x, y) {
    const label = labels.find(
      (l) => Math.abs(y - l.ty) < 13 && (x - l.tx) * l.dir >= -13 && (x - l.tx) * l.dir < l.width,
    );
    // The dot is painted on top, so it wins when a callout crosses another point.
    let dist = matchMedia("(pointer:coarse)").matches ? 19 : 11,
      best = null;
    for (const d of dots) {
      const r = Math.hypot(d.x - x, d.y - y);
      if (r < dist) {
        dist = r;
        best = d.obj;
      }
    }
    return dist < 6 ? best : (label?.obj ?? best);
  }
  return {
    render,
    pick,
    invalidate() {
      dirty = true;
    },
    hover(obj) {
      hovered = obj;
      dirty = true;
    },
  };
}
