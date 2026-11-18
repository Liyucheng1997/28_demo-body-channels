// 侧边栏（经脉谱 / 针灸方）、信息面板、处方面板、显隐控制
import { CATEGORIES } from "./data/prescriptions.js";
import { findPoint, pointLabel } from "./data/meridians.js";

let handlers = {};

// ---------------------------------------------------------------------------
// 经脉列表
// ---------------------------------------------------------------------------
export function buildMeridianList(meridians, h) {
  handlers = { ...handlers, ...h };
  const list = document.getElementById("meridian-list");
  list.innerHTML = "";

  for (const m of meridians) {
    const item = document.createElement("div");
    item.className = "meridian-item";
    item.dataset.id = m.id;

    const head = document.createElement("div");
    head.className = "meridian-head";
    head.innerHTML = `
      <span class="swatch" style="--m:${m.color}"></span>
      <span class="meridian-title">
        <span class="meridian-name">${m.name}</span>
        <span class="meridian-note">${m.organ} · 五行${m.element} · ${m.flow}</span>
      </span>
      <span class="meridian-meta">${m.points.length}穴</span>`;
    head.addEventListener("click", () => {
      const willActivate = !item.classList.contains("active");
      document.querySelectorAll(".meridian-item").forEach((el) => el.classList.remove("active"));
      item.classList.toggle("active", willActivate);
      item.classList.toggle("expanded", willActivate || !item.classList.contains("expanded"));
      h.onSelectMeridian(m.id);
    });

    const sub = document.createElement("div");
    sub.className = "point-sublist";
    for (const p of m.points) {
      const row = document.createElement("div");
      row.className = "point-row";
      row.dataset.pointKey = `${m.id}:${p.code}`;
      const code = p.code === p.name ? "奇穴" : p.code;
      row.innerHTML = `<span class="code">${code}</span><span>${p.name}</span><span class="pinyin-mini">${p.pinyin}</span>`;
      row.addEventListener("click", (e) => {
        e.stopPropagation();
        markSelectedPoint(row.dataset.pointKey);
        h.onSelectPoint(m, p);
      });
      sub.appendChild(row);
    }

    item.appendChild(head);
    item.appendChild(sub);
    list.appendChild(item);
  }
}

export function markSelectedPoint(pointKey) {
  document.querySelectorAll(".point-row").forEach((el) => el.classList.remove("selected"));
  if (!pointKey) return;

  const row = document.querySelector(`.point-row[data-point-key="${CSS.escape(pointKey)}"]`);
  if (!row) return;

  document.querySelectorAll(".meridian-item").forEach((el) => el.classList.remove("active"));
  row.classList.add("selected");
  const item = row.closest(".meridian-item");
  item?.classList.add("active", "expanded");
}

// ---------------------------------------------------------------------------
// 针灸方列表（按科别分组）
// ---------------------------------------------------------------------------
export function buildPrescriptionList(prescriptions, h) {
  handlers = { ...handlers, ...h };
  const list = document.getElementById("rx-list");
  list.innerHTML = "";

  for (const cat of CATEGORIES) {
    const inCat = prescriptions.filter((r) => r.category === cat);
    if (!inCat.length) continue;

    const group = document.createElement("div");
    group.className = "rx-group";
    group.innerHTML = `<div class="rx-group-head"><span>${cat}</span><i>${inCat.length}</i></div>`;

    const body = document.createElement("div");
    body.className = "rx-group-body";
    for (const rx of inCat) {
      const row = document.createElement("div");
      row.className = "rx-row";
      row.dataset.rxId = rx.id;
      row.innerHTML = `
        <span class="rx-name">${rx.name}</span>
        <span class="rx-aka">${rx.aka || ""}</span>
        <span class="rx-count">${(rx.main || []).length}主穴</span>`;
      row.addEventListener("click", () => h.onSelectPrescription(rx.id));
      body.appendChild(row);
    }
    group.appendChild(body);
    list.appendChild(group);
  }
}

export function markSelectedRx(rxId) {
  document.querySelectorAll(".rx-row").forEach((el) => el.classList.toggle("selected", el.dataset.rxId === rxId));
}

// ---------------------------------------------------------------------------
// 穴位信息面板
// ---------------------------------------------------------------------------
function needlingBlock(p) {
  const nd = p.needling;
  if (!nd) return "";
  const angleClass = { 直刺: "a-zhi", 斜刺: "a-xie", 平刺: "a-ping", 点刺: "a-dian", 灸法: "a-jiu" }[nd.angle] || "a-zhi";
  const toward = nd.toward ? `<span class="nd-toward">向${nd.toward}</span>` : "";
  return `
    <section class="needling">
      <h3>针刺操作</h3>
      <div class="nd-grid">
        <div class="nd-cell">
          <b>角度</b>
          <span class="nd-angle ${angleClass}">${nd.angle}${nd.deg && nd.angle !== "灸法" ? ` · ${nd.deg}°` : ""}</span>
          ${toward}
        </div>
        <div class="nd-cell"><b>深度</b><span>${nd.depth || "—"}</span></div>
        <div class="nd-cell"><b>灸法</b><span>${nd.moxa || "—"}</span></div>
      </div>
      ${nd.caution ? `<p class="nd-caution"><b>注意</b>${nd.caution}</p>` : ""}
    </section>`;
}

export function showPointInfo(meridian, point) {
  const panel = document.getElementById("info-panel");
  const c = document.getElementById("info-content");
  const tags = (point.type || []).map((t) => `<span class="tag">${t}</span>`).join("");
  const codeLine = point.code === point.name ? "" : `<span>${point.code}</span>`;

  c.innerHTML = `
    <div class="seal">穴</div>
    <p class="eyebrow" style="color:${meridian.color}">${meridian.name} · ${meridian.organ} · ${meridian.flow}</p>
    <h2>${point.name}${codeLine}</h2>
    <div class="pinyin">${point.pinyin}</div>
    <div class="tag-row">${tags}</div>
    <section><h3>定位</h3><p>${point.location || "—"}</p></section>
    <section><h3>功用</h3><p>${point.functions || "—"}</p></section>
    <section><h3>主治</h3><p>${point.indications || "—"}</p></section>
    ${needlingBlock(point)}
    ${
      point.classic
        ? `<section><h3>古籍</h3><div class="classic">${point.classic.text}<span class="src">${point.classic.source}</span></div></section>`
        : ""
    }
    <section><h3>经脉</h3>
      <div class="classic">${meridian.summary}<span class="src">流注：${meridian.flow} · 五行属${meridian.element}</span></div>
    </section>`;
  panel.classList.remove("hidden");
  panel.scrollTop = 0;
  replay(c);
}

// 内容换新时重播分节入场动画
function replay(el) {
  el.classList.remove("enter");
  void el.offsetWidth;
  el.classList.add("enter");
}

// ---------------------------------------------------------------------------
// 处方面板
// ---------------------------------------------------------------------------
function pointChip(item, role) {
  if (item.noPoint || !item.code) {
    return `<span class="chip chip-textonly" title="${item.note || ""}">${item.name}<i>无固定穴</i></span>`;
  }
  const found = findPoint(item.code);
  if (!found) return `<span class="chip chip-textonly">${item.code}</span>`;
  const { meridian, point } = found;
  const nd = point.needling || {};
  const title = `${point.location || ""}\n${nd.depth || ""}`;
  return `<span class="chip chip-${role}" data-code="${item.code}" style="--m:${meridian.color}" title="${title}">
      <b>${point.name}</b><i>${point.code === point.name ? "奇穴" : point.code}</i>
      ${item.note ? `<em>${item.note}</em>` : ""}
    </span>`;
}

export function showPrescription(rx, state) {
  const panel = document.getElementById("rx-panel");
  const c = document.getElementById("rx-content");
  const isNewRx = c.dataset.rx !== rx.id;
  const keepScroll = isNewRx ? 0 : panel.scrollTop;
  c.dataset.rx = rx.id;
  const pIdx = state.activePattern;

  const mainChips = (rx.main || []).map((i) => pointChip(i, "main")).join("");

  const patternTabs = (rx.patterns || [])
    .map(
      (p, i) =>
        `<button class="pat-tab ${i === pIdx ? "on" : ""}" data-pat="${i}">${p.name}</button>`
    )
    .join("");

  const pat = rx.patterns?.[pIdx];
  const patBody = pat
    ? `<div class="pat-body">
         <p class="pat-signs"><b>证候</b>${pat.signs}</p>
         ${pat.add?.length ? `<div class="chip-row">${pat.add.map((i) => pointChip(i, "pattern")).join("")}</div>` : `<p class="pat-signs muted">本型不另加配穴。</p>`}
         ${pat.method ? `<p class="pat-method"><b>操作</b>${pat.method}</p>` : ""}
       </div>`
    : `<div class="pat-body"><p class="pat-signs muted">请选择证型以查看配穴。</p></div>`;

  const symptomChips = (rx.symptomatic || [])
    .map(
      (s, i) =>
        `<button class="sym-item ${state.activeSymptoms.includes(s.when) ? "on" : ""}" data-sym="${i}">
           <span class="sym-when">${s.when}</span>
           <span class="sym-add">${s.add.map((a) => (a.noPoint ? a.name : findPoint(a.code)?.point.name || a.code)).join(" · ")}</span>
         </button>`
    )
    .join("");

  c.innerHTML = `
    <div class="seal seal-rx">针</div>
    <p class="eyebrow">${rx.category}${rx.aka ? ` · ${rx.aka}` : ""}</p>
    <h2>${rx.name}</h2>
    <section><h3>病机</h3><p>${rx.summary}</p></section>
    <section><h3>治法</h3><p class="treat">${rx.treat}</p></section>

    <section>
      <h3>主穴 <em class="h3-note">每次必取</em></h3>
      <div class="chip-row">${mainChips}</div>
    </section>

    ${
      rx.patterns?.length
        ? `<section>
             <h3>辨证配穴 <em class="h3-note">择一型</em></h3>
             <div class="pat-tabs">${patternTabs}</div>
             ${patBody}
           </section>`
        : ""
    }

    ${
      rx.symptomatic?.length
        ? `<section>
             <h3>随症配穴 <em class="h3-note">可多选 · 点击加针</em></h3>
             <div class="sym-list">${symptomChips}</div>
           </section>`
        : ""
    }

    <section><h3>操作</h3><p>${rx.method}</p></section>
    <section><h3>方义</h3><p>${rx.rationale}</p></section>
    ${
      rx.classic
        ? `<section><h3>古籍</h3><div class="classic">${rx.classic.text}<span class="src">${rx.classic.source}</span></div></section>`
        : ""
    }
    ${rx.caution ? `<section><h3 class="warn">注意事项</h3><div class="caution">${rx.caution}</div></section>` : ""}
    <p class="disclaimer">本方为教学参考，据《针灸治疗学》规划教材整理。临床须四诊合参、辨证施治，由执业医师操作。</p>`;

  // 证型切换
  c.querySelectorAll(".pat-tab").forEach((btn) => {
    btn.addEventListener("click", () => handlers.onSelectPattern?.(Number(btn.dataset.pat)));
  });
  // 随症配穴多选
  c.querySelectorAll(".sym-item").forEach((btn) => {
    btn.addEventListener("click", () => handlers.onToggleSymptom?.(rx.symptomatic[Number(btn.dataset.sym)].when));
  });
  // 点击穴位芯片 → 跳转穴位详情
  c.querySelectorAll(".chip[data-code]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const f = findPoint(chip.dataset.code);
      if (f) handlers.onSelectPoint?.(f.meridian, f.point);
    });
  });

  panel.classList.remove("hidden");
  document.getElementById("info-panel").classList.add("hidden");
  // 切换证型 / 勾选随症配穴只是同一方内的小改动：保持滚动位置，也不重播动画
  panel.scrollTop = keepScroll;
  if (isNewRx) replay(c);
}

export function hidePrescription() {
  document.getElementById("rx-panel").classList.add("hidden");
}

// ---------------------------------------------------------------------------
// 已下针清单（浮层）
// ---------------------------------------------------------------------------
export function showNeedleRoster(items, rxName) {
  const box = document.getElementById("needle-roster");
  if (!items.length) {
    box.classList.add("hidden");
    return;
  }
  const rows = items
    .map((it) => {
      const f = findPoint(it.code);
      if (!f) return "";
      const { meridian, point } = f;
      const nd = point.needling || {};
      const roleMap = { main: "主", pattern: "配", symptom: "症" };
      // 神阙一类本身「禁不可刺」，与本方只是以灸为主（如灸至阴转胎）应予区分
      const forbidden = nd.angle === "灸法" || /禁针/.test(nd.depth || "") || /禁针/.test(nd.caution || "");
      const op =
        it.method === "灸"
          ? `<span class="r-moxa">${forbidden ? "灸法 · 禁针" : "灸法 · 不用针"}</span>`
          : `<span class="r-nd">${nd.angle || ""}${nd.cun ? ` ${nd.cun} 寸` : ""}${it.method ? ` · ${it.method}法` : ""}</span>`;
      return `<li style="--m:${meridian.color}">
          <span class="r-role r-${it.role}">${roleMap[it.role] || "主"}</span>
          <span class="r-name">${point.name}</span>
          <span class="r-code">${point.code === point.name ? "奇穴" : point.code}</span>
          ${op}
        </li>`;
    })
    .join("");
  box.innerHTML = `<div class="roster-head">${rxName} · 共 ${items.length} 穴</div><ul>${rows}</ul>`;
  box.classList.remove("hidden");
}

// ---------------------------------------------------------------------------
// 初始化：标签切换、开关、搜索
// ---------------------------------------------------------------------------
export function setLoadingProgress(ratio) {
  const pct = Math.max(0, Math.min(1, ratio || 0));
  const fill = document.getElementById("load-fill");
  const label = document.getElementById("load-pct");
  if (fill) fill.style.transform = `scaleX(${pct})`;
  if (label) label.textContent = pct >= 1 ? "贴穴布经…" : `${Math.round(pct * 100)}%`;
}

// 悬停浮签：不必点开就知道这是哪个穴
export function showTip(data, x, y) {
  const tip = document.getElementById("tip");
  if (!data) {
    tip.classList.add("hidden");
    return;
  }
  const { point, meridian } = data;
  if (tip.dataset.key !== data.pointKey) {
    tip.dataset.key = data.pointKey;
    const code = point.code === point.name ? "奇穴" : point.code;
    tip.innerHTML = `<i style="background:${meridian.color}"></i><b>${point.name}</b><span>${code} · ${meridian.name}</span>`;
  }
  tip.classList.remove("hidden");
  const w = tip.offsetWidth, pad = 12;
  const left = Math.min(window.innerWidth - w - pad, Math.max(pad, x + 16));
  tip.style.transform = `translate(${left}px, ${Math.max(pad, y - 40)}px)`;
}

export function initUI(state, h = {}) {
  handlers = { ...handlers, ...h };

  // 视角条
  document.querySelectorAll("#viewbar [data-view]").forEach((btn) => {
    btn.addEventListener("click", () => handlers.onView?.(btn.dataset.view));
  });
  const rot = document.getElementById("vb-rotate");
  rot.addEventListener("click", () => {
    const on = !rot.classList.contains("on");
    rot.classList.toggle("on", on);
    rot.setAttribute("aria-pressed", String(on));
    handlers.onAutoRotate?.(on);
  });

  // 侧栏收起（小屏上把舞台让给铜人）
  document.getElementById("sidebar-toggle").addEventListener("click", () => {
    document.getElementById("app").classList.toggle("sidebar-collapsed");
  });

  // Esc：先关穴位面板，再关处方
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const info = document.getElementById("info-panel");
    if (!info.classList.contains("hidden")) info.classList.add("hidden");
    else if (!document.getElementById("rx-panel").classList.contains("hidden")) {
      hidePrescription();
      handlers.onClearPrescription?.();
    }
  });

  document.getElementById("info-close").addEventListener("click", () => {
    document.getElementById("info-panel").classList.add("hidden");
  });
  document.getElementById("rx-close").addEventListener("click", () => {
    hidePrescription();
    handlers.onClearPrescription?.();
  });

  // 侧栏标签：经脉谱 / 针灸方
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("on", b === btn));
      document.getElementById("pane-meridian").classList.toggle("hidden", tab !== "meridian");
      document.getElementById("pane-rx").classList.toggle("hidden", tab !== "rx");
      document.getElementById("search").placeholder =
        tab === "rx" ? "搜索病症、别名（如 头痛 / 失眠）" : "搜索经络、穴位、拼音或代码";
      state.activeTab = tab;
      applySearch();
    });
  });

  document.getElementById("toggle-skin").addEventListener("change", (e) => {
    if (state.model) state.model.visible = e.target.checked;
    state.stage?.refreshShadow();
  });
  document.getElementById("toggle-lines").addEventListener("change", (e) => {
    state.lineGroup.visible = e.target.checked;
  });
  document.getElementById("toggle-labels").addEventListener("change", (e) => {
    state._labelsOn = e.target.checked;
    state.refreshHighlight?.();
  });
  document.getElementById("toggle-needles").addEventListener("change", (e) => {
    handlers.onToggleNeedles?.(e.target.checked);
  });

  // 搜索：按当前标签页过滤
  const search = document.getElementById("search");
  function applySearch() {
    const q = search.value.trim().toLowerCase();

    if (state.activeTab === "rx") {
      document.querySelectorAll(".rx-group").forEach((group) => {
        let any = false;
        group.querySelectorAll(".rx-row").forEach((row) => {
          const hit = !q || row.textContent.toLowerCase().includes(q);
          row.style.display = hit ? "" : "none";
          if (hit) any = true;
        });
        group.style.display = any ? "" : "none";
      });
      document.getElementById("empty-rx").classList.toggle(
        "hidden", [...document.querySelectorAll(".rx-group")].some((g) => g.style.display !== "none"));
      return;
    }

    document.querySelectorAll(".meridian-item").forEach((item) => {
      let anyMatch = false;
      item.querySelectorAll(".point-row").forEach((row) => {
        const txt = row.textContent.toLowerCase();
        const hit = !q || txt.includes(q);
        row.style.display = hit ? "" : "none";
        if (hit && q) anyMatch = true;
      });
      const nameHit = item.querySelector(".meridian-name").textContent.toLowerCase().includes(q);
      item.style.display = !q || anyMatch || nameHit ? "" : "none";
      item.classList.toggle("expanded", Boolean(q) || item.classList.contains("active"));
    });
    document.getElementById("empty-meridian").classList.toggle(
      "hidden", [...document.querySelectorAll(".meridian-item")].some((g) => g.style.display !== "none"));
  }
  search.addEventListener("input", applySearch);
}
