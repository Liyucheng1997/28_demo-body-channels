import {
  createIcons,
  Bookmark,
  GraduationCap,
  CircleHelp,
  Route,
  ScrollText,
  Search,
  Layers,
  Info,
  PanelLeft,
  ChevronsUpDown,
  ChevronDown,
  Plus,
  Minus,
  RotateCcw,
  Maximize,
  Rotate3d,
  X,
  ChevronRight,
} from "lucide";
import { MERIDIANS, findPoint } from "./data/meridians.js";
import { CATEGORIES } from "./data/prescriptions.js";
const icons = {
  Bookmark,
  GraduationCap,
  CircleHelp,
  Route,
  ScrollText,
  Search,
  Layers,
  Info,
  PanelLeft,
  ChevronsUpDown,
  ChevronDown,
  Plus,
  Minus,
  RotateCcw,
  Maximize,
  Rotate3d,
  X,
  ChevronRight,
};
const $ = (id) => document.getElementById(id);
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/([nl])v(?![0-9])/g, "$1u")
    .normalize("NFD")
    .replace(/[\p{M}\s-]/gu, "");
const points = MERIDIANS.flatMap((m) => m.points);
const saved = new Set();
try {
  for (const code of JSON.parse(localStorage.getItem("atlas-bookmarks") || "[]"))
    if (findPoint(code)) saved.add(code);
} catch {}
const openPoint = (code) => {
  const f = findPoint(code);
  if (f) handlers.onSelectPoint(f.meridian, f.point);
};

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

    if (["LU", "DU", "EX"].includes(m.id)) {
      const title = document.createElement("h4");
      title.textContent = { LU: "十二正经", DU: "奇经八脉 · 任督二脉", EX: "经外奇穴" }[m.id];
      list.appendChild(title);
    }
    const head = document.createElement("button");
    head.className = "meridian-head";
    head.innerHTML = `<i class="swatch" style="--m:${m.color}"></i><span class="meridian-name">${m.name}</span>
      <span class="abbr">${m.id}</span><small>${m.points.length} 穴</small><i data-lucide="chevron-right"></i>`;
    head.onclick = () => h.onSelectMeridian(m.id);
    const sub = document.createElement("div");
    sub.className = "point-sublist";
    for (const p of m.points) {
      const row = document.createElement("button");
      row.className = "point-row";
      row.dataset.key = normalize([p.name, p.code, p.pinyin, ...(p.type || [])].join(" "));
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
  createIcons({ icons });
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
      const row = document.createElement("button");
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
  document
    .querySelectorAll(".rx-row")
    .forEach((el) => el.classList.toggle("selected", el.dataset.rxId === rxId));
}

// ---------------------------------------------------------------------------
// 穴位信息面板
// ---------------------------------------------------------------------------
function needlingBlock(p) {
  const nd = p.needling;
  if (!nd) return "";
  const angleClass =
    { 直刺: "a-zhi", 斜刺: "a-xie", 平刺: "a-ping", 点刺: "a-dian", 灸法: "a-jiu" }[nd.angle] || "a-zhi";
  const toward = nd.toward ? `<span class="nd-toward">向${nd.toward}</span>` : "";
  return `
    <section class="needling">
      <h3>针刺操作</h3>
      <div class="nd-grid">
        <div class="nd-cell">
          <b>角度</b>
          <span class="nd-angle ${angleClass}">${nd.angle}${nd.deg && nd.angle !== "灸法" && nd.angle !== "点刺" ? ` · ${nd.deg}°` : ""}</span>
          ${toward}
        </div>
        <div class="nd-cell"><b>深度</b><span>${nd.depth || "—"}</span></div>
        <div class="nd-cell"><b>灸法</b><span>${nd.moxa || "—"}</span></div>
      </div>
      ${nd.angle === "点刺" && !nd.toward && !nd.towardPoint ? '<p class="nd-caution">原资料未标明方向。点刺仅标出穴位，不演示针向。</p>' : ""}
      ${nd.caution ? `<p class="nd-caution"><b>注意</b>${nd.caution}</p>` : ""}
    </section>`;
}

function readLocation(location) {
  const glossary = [
    [/桡侧/, "桡侧指靠近拇指的一侧。"],
    [/尺侧/, "尺侧指靠近小指的一侧。"],
    [/掌侧/, "掌侧与手掌朝向相同。"],
    [/正中线.*旁开/, "旁开指从身体正中线向左右两侧量。"],
    [/前正中线/, "前正中线沿身体正面中央上下延伸。"],
    [/后正中线/, "后正中线沿背部中央上下延伸。"],
    [/内眦/, "内眦是靠近鼻梁的眼角。"],
    [/外眦/, "外眦是远离鼻梁的眼角。"],
    [/腘/, "腘指膝关节后方。"],
    [/寸/, "寸是相对身体比例的单位，不能直接换算成固定厘米数。"],
  ];
  const tips = glossary
    .filter(([re]) => re.test(location))
    .map(([, s]) => s)
    .slice(0, 2);
  return tips.length ? `<p class="reading">${tips.join("")}</p>` : "";
}

export function showPointInfo(meridian, point, state) {
  const panel = document.getElementById("info-panel");
  const c = document.getElementById("info-content");
  const bilateral = point.bilateral ?? meridian.bilateral;
  const tags = (point.type || []).map((t) => `<span class="tag">${t}</span>`).join("");
  const codeLine = point.code === point.name ? "" : `<span>${point.code}</span>`;

  c.innerHTML = `

    <p class="eyebrow" >${meridian.name} · ${bilateral ? "双侧" : point.code === "EX-HN1" ? "头顶四穴" : "正中线"}</p>
    <h2>${point.name}${codeLine}</h2>
    ${bilateral ? '<div id="sides"><button>左侧</button><button>右侧</button></div>' : ""}
    <div class="pinyin">${point.pinyin}<button id="save"><i data-lucide="bookmark"></i><span></span></button></div>
    <div class="tag-row">${tags}</div>
    <section><h3>定位</h3><p>${point.location || "—"}</p>${readLocation(point.location)}</section>
    <div id="neighbors"></div>
    <section><h3>传统功用</h3><p>${point.functions || "—"}</p></section>
    <section><h3>传统主治</h3><p>${point.indications || "—"}</p></section>
    <p class="disclaimer">三维定位为近似示意。传统主治不代表已证实的疗效，请勿自行施针。</p><details><summary>针灸资料与注意事项</summary>${needlingBlock(point)}</details>
    ${
      point.classic
        ? `<section><h3>古籍</h3><div class="classic">${point.classic.text}<span class="src">${point.classic.source}</span></div></section>`
        : ""
    }
    <section><h3>经脉</h3>
      <div class="classic">${meridian.summary}<span class="src">${meridian.flow === "—" ? "" : `传统流注 · ${meridian.flow} · 五行属${meridian.element}`}</span></div>
    </section>`;
  createIcons({ icons });
  const sides = c.querySelectorAll("#sides button");
  const syncSides = () => sides.forEach((b, j) => b.classList.toggle("on", !!j === !!state.rightSide));
  sides.forEach(
    (b, j) =>
      (b.onclick = () => {
        state.rightSide = !!j;
        syncSides();
        handlers.focusSide(!!j);
      }),
  );
  syncSides();
  const update = () => {
    const active = saved.has(point.code);
    $("save").classList.toggle("on", active);
    $("save").querySelector("span").textContent = active ? "已收藏" : "收藏";
  };
  $("save").onclick = () => {
    if (saved.has(point.code)) saved.delete(point.code);
    else saved.add(point.code);
    update();
    try {
      localStorage.setItem("atlas-bookmarks", JSON.stringify([...saved]));
    } catch {
      $("save").title = "仅本次浏览有效";
    }
  };
  update();
  const seq = meridian.points,
    i = seq.indexOf(point);
  if (!$("rx-panel").classList.contains("hidden") || $("rx-list").querySelector(".selected")) {
    $("neighbors").innerHTML = '<button id="return">← 返回针灸方</button>';
    $("return").onclick = handlers.closeInfo;
  } else {
    $("neighbors").innerHTML = [i - 1, i + 1]
      .map((j) =>
        seq[j]
          ? `<button data-code="${seq[j].code}">${j < i ? "‹ 上一穴" : "下一穴"} · ${seq[j].name}${j > i ? " ›" : ""}</button>`
          : "",
      )
      .join("");
    $("neighbors")
      .querySelectorAll("button")
      .forEach((b) => (b.onclick = () => openPoint(b.dataset.code)));
  }
  hidePrescription();
  panel.classList.remove("hidden");
  panel.scrollTop = 0;
}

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
    .map((p, i) => `<button class="pat-tab ${i === pIdx ? "on" : ""}" data-pat="${i}">${p.name}</button>`)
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
         </button>`,
    )
    .join("");

  c.innerHTML = `

    <p class="eyebrow">${rx.category}${rx.aka ? ` · ${rx.aka}` : ""}</p>
    <h2>${rx.name}</h2>
    <p class="disclaimer">配穴与操作仅作传统理论教学，不提供诊疗建议。急症请立即就医。</p>
    <section><h3>病机</h3><p>${rx.summary}</p></section>
    <section><h3>治法</h3><p class="treat">${rx.treat}</p></section>

    <section>
      <h3>主穴 <em class="h3-note">方中主穴</em></h3>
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
    btn.addEventListener("click", () =>
      handlers.onToggleSymptom?.(rx.symptomatic[Number(btn.dataset.sym)].when),
    );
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
      const op = it.markerOnly
        ? "<span>方向未标 · 仅示穴位</span>"
        : it.method === "灸"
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
  box.innerHTML = `<details><summary>${rxName} · ${items.length} 穴</summary><ul>${rows}</ul></details>`;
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
  const w = tip.offsetWidth,
    pad = 12;
  const left = Math.min(window.innerWidth - w - pad, Math.max(pad, x + 16));
  tip.style.transform = `translate(${left}px, ${Math.max(pad, y - 40)}px)`;
}

export function initUI(state, h = {}) {
  handlers = { ...handlers, ...h };

  // 视角条
  document.querySelectorAll("[data-view]").forEach((btn) => {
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

  const search = $("search");
  function filter() {
    const q = normalize(search.value);
    const rx = state.activeTab === "rx";
    const pane = rx ? $("pane-rx") : $("pane-meridian");
    let total = 0;
    for (const group of pane.querySelectorAll(rx ? ".rx-group" : ".meridian-item")) {
      const all = !rx && normalize(group.querySelector(".meridian-head").textContent).includes(q);
      let count = 0;
      for (const row of group.querySelectorAll(rx ? ".rx-row" : ".point-row")) {
        row.hidden = !(all || (row.dataset.key || normalize(row.textContent)).includes(q));
        if (!row.hidden) count++;
      }
      group.hidden = !count;
      total += count;
      group.classList.toggle("expanded", !!q || group.classList.contains("active"));
    }
    pane.querySelector(".empty").classList.toggle("hidden", total > 0);
    $("all").hidden = !!q;
    pane.querySelectorAll("h4").forEach((el) => (el.hidden = !!q));
  }
  search.oninput = filter;
  search.onkeydown = (e) => {
    if (e.key === "Enter" && search.value && !e.isComposing) {
      const rows = [...document.querySelectorAll(".pane:not(.hidden) :is(.point-row,.rx-row):not([hidden])")];
      const q = normalize(search.value);
      (rows.find((r) => normalize(r.querySelector(".code")?.textContent || "") === q) || rows[0])?.click();
      search.blur();
    }
  };
  function tab(name) {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
    $("pane-meridian").classList.toggle("hidden", name !== "meridian");
    $("pane-rx").classList.toggle("hidden", name !== "rx");
    search.placeholder = name === "rx" ? "搜索病症或别名" : "搜索经络、穴位、拼音或代码";
    search.value = "";
    state.activeTab = name;
    filter();
  }

  state.filter = filter;
  document.querySelectorAll(".tab-btn").forEach(
    (b) =>
      (b.onclick = () => {
        if (b.dataset.tab === state.activeTab) return;
        h.onView("home");
        tab(b.dataset.tab);
      }),
  );
  $("info-close").onclick = h.closeInfo;
  $("rx-close").onclick = h.onClearPrescription;
  $("all").onclick = () => {
    h.onView("home");
    if (innerWidth <= 760) $("app").classList.add("sidebar-collapsed");
  };
  $("plus").onclick = () => state.stage.zoom(0.8);
  $("minus").onclick = () => state.stage.zoom(1.25);
  $("fullscreen").onclick = () =>
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  $("layers").onclick = () => {
    $("options").hidden = !$("options").hidden;
    $("layers").setAttribute("aria-expanded", !$("options").hidden);
  };
  document.addEventListener("pointerdown", (e) => {
    if (!$("options").hidden && !e.target.closest("#scene-tools")) $("layers").click();
    if (innerWidth <= 760 && e.target === $("scene")) $("app").classList.add("sidebar-collapsed");
  });
  if (innerWidth <= 760) $("app").classList.add("sidebar-collapsed");
  $("material").onclick = () => {
    const bronze = $("material").classList.toggle("bronze");
    $("material").querySelector("b").textContent = bronze ? "青铜" : "白瓷";
    for (const m of state.bodyMeshes) {
      m.material.color.setHex(bronze ? 0xad8051 : 0xb8b4a9);
      m.material.metalness = bronze ? 0.55 : 0.28;
      m.material.roughness = bronze ? 0.54 : 0.56;
    }
  };
  $("toggle-skin").onchange = (e) => {
    state.model.visible = e.target.checked;
    state.refreshHighlight();
  };
  $("toggle-lines").onchange = (e) => (state.lineGroup.visible = e.target.checked);
  $("toggle-points").onchange = (e) => {
    state.hideDots = !e.target.checked;
    state.refreshHighlight();
  };
  $("toggle-labels").onchange = (e) => {
    state._labelsOn = e.target.checked;
    state.refreshHighlight();
  };
  $("toggle-needles").onchange = (e) => h.onToggleNeedles(e.target.checked);
  const dialog = $("dialog"),
    sheet = $("sheet");
  function show(html) {
    sheet.innerHTML = html;
    if (!dialog.open) dialog.showModal();
    sheet.querySelectorAll("[data-code]").forEach(
      (b) =>
        (b.onclick = () => {
          dialog.close();
          if (state.activeTab === "rx") {
            h.onView("home");
            tab("meridian");
          }
          search.value = "";
          filter();
          openPoint(b.dataset.code);
        }),
    );
  }
  $("help").onclick = () =>
    show(`
    <h2>如何阅读图谱</h2>
    <h3>观察与定位</h3><p>拖动旋转，滚轮或双指缩放，右键拖动平移。左右按模型自身方向区分。点击彩色圆点或引线旁的穴名可打开详情。按 / 搜索，按 Esc 返回。</p>
    <h3>读懂经线</h3><p>颜色对应左侧经络。选中一条经络后，亮点按收录顺序移动。图谱收录十四经的部分穴位及经外奇穴，共 132 个条目。连线仅示意体表走向，未完整呈现分支及体内循行。相邻按钮按收录顺序跳转。</p>
    <h3>定位与寸法</h3><p>定位先看解剖标志，再读方向和距离。“寸”是相对身体比例的单位。这里的三维模型、针具和距离不可用于实际取穴或进针。</p>
    <h3>资料核对</h3><p>图谱沿用项目原有资料，未经逐条临床审核。穴位定位可查阅 <a href="https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=397548AE7248D3D87DD15E0AB8107185" target="_blank" rel="noopener">GB/T 12346—2021</a> 与 <a href="https://iris.who.int/bitstream/handle/10665/353407/9789290613831-eng.pdf?sequence=1" target="_blank" rel="noopener">WHO 定位标准</a>。不当针刺可能导致感染或器官损伤，详见 <a href="https://www.nccih.nih.gov/health/acupuncture-effectiveness-and-safety" target="_blank" rel="noopener">NCCIH 安全说明</a>。</p>`);
  $("favorites").onclick = () =>
    show(
      "<h2>我的收藏</h2>" +
        (saved.size
          ? [...saved]
              .map((code) => {
                const { point: p, meridian: m } = findPoint(code);
                return `<button class="choice" data-code="${code}">${p.name} · ${code}<small>${m.name}</small></button>`;
              })
              .join("")
          : "<p>打开穴位详情，点击「收藏」，即可在这里复习。收藏保存在当前浏览器。</p>"),
    );
  $("quiz").onclick = () => {
    const shuffle = (arr) => {
      const a = [...arr];
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    };
    const m = MERIDIANS.find((m) => m.id === state.activeMeridian);
    const questions = shuffle(m && !state.activeRx ? m.points : points).slice(0, 5);
    let i = 0,
      score = 0;
    function ask() {
      const p = questions[i],
        mer = findPoint(p.code).meridian;
      const options = shuffle([p, ...shuffle(mer.points.filter((v) => v !== p)).slice(0, 3)]);
      show(`<h2>穴位自测 · ${i + 1} / ${questions.length}</h2><p>根据定位，辨认${mer.name}的穴位。</p><p>${p.location}</p>
        ${options.map((o) => `<button class="choice">${o.name}<small>${o.code}</small></button>`).join("")}<div id="feedback"></div>`);
      const buttons = [...sheet.querySelectorAll(".choice")];
      buttons.forEach(
        (b, j) =>
          (b.onclick = () => {
            const ok = options[j] === p;
            if (ok) score++;
            buttons.forEach((btn, k) => {
              btn.disabled = true;
              btn.classList.toggle("on", options[k] === p);
            });
            if (!ok) b.classList.add("wrong");
            i++;
            $("feedback").innerHTML =
              `<p>${ok ? "回答正确" : "正确答案是" + p.name} · 已答对 ${score} / ${i} 题</p><button id="review">在模型上查看</button><button class="on" id="next">${i === questions.length ? "完成" : "下一题"}</button>`;
            $("next").onclick = () => (i === questions.length ? dialog.close() : ask());
            $("review").onclick = () => {
              dialog.close();
              if (state.activeTab === "rx") {
                h.onView("home");
                tab("meridian");
              }
              openPoint(p.code);
            };
          }),
      );
    }
    ask();
  };
  window.addEventListener("keydown", (e) => {
    if (dialog.open) return;
    if (e.key === "/" && e.target !== search) {
      e.preventDefault();
      $("app").classList.remove("sidebar-collapsed");
      search.focus();
    }
    if (e.key !== "Escape") return;
    if (!$("options").hidden) $("layers").click();
    else if (e.target === search) search.blur();
    else if (state.activePointKey) h.closeInfo();
    else if (state.activeRx) h.onClearPrescription();
    else h.onView("home");
  });
}
