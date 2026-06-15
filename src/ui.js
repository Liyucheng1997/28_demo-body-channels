// 侧边栏列表、信息面板、显隐控制
let handlers = {};

export function buildMeridianList(meridians, h) {
  handlers = h;
  const list = document.getElementById("meridian-list");
  list.innerHTML = "";

  for (const m of meridians) {
    const item = document.createElement("div");
    item.className = "meridian-item";
    item.dataset.id = m.id;

    const head = document.createElement("div");
    head.className = "meridian-head";
    head.innerHTML = `
      <span class="swatch" style="background:${m.color}"></span>
      <span class="meridian-name">${m.name}</span>
      <span class="meridian-meta">${m.points.length}穴</span>`;
    head.addEventListener("click", () => {
      const wasExpanded = item.classList.contains("expanded");
      document.querySelectorAll(".meridian-item").forEach((el) => el.classList.remove("active"));
      item.classList.toggle("expanded", !wasExpanded);
      item.classList.add("active");
      h.onSelectMeridian(m.id);
    });

    const sub = document.createElement("div");
    sub.className = "point-sublist";
    for (const p of m.points) {
      const row = document.createElement("div");
      row.className = "point-row";
      row.innerHTML = `<span class="code">${p.code}</span>${p.name} <span style="color:#586069">${p.pinyin}</span>`;
      row.addEventListener("click", (e) => {
        e.stopPropagation();
        h.onSelectPoint(m, p);
      });
      sub.appendChild(row);
    }

    item.appendChild(head);
    item.appendChild(sub);
    list.appendChild(item);
  }
}

export function showPointInfo(meridian, point) {
  const panel = document.getElementById("info-panel");
  const c = document.getElementById("info-content");
  const tags = (point.type || []).map((t) => `<span class="tag">${t}</span>`).join("");

  c.innerHTML = `
    <h2>${point.name} <span style="font-size:15px;color:var(--text-dim)">${point.code}</span></h2>
    <div class="pinyin">${point.pinyin} · 属 <b style="color:${meridian.color}">${meridian.name}</b></div>
    <div>${tags}</div>
    <section><h3>定位</h3><p>${point.location || "—"}</p></section>
    <section><h3>功能主治</h3><p>${point.functions || "—"}</p></section>
    <section><h3>主治病症</h3><p>${point.indications || "—"}</p></section>
    ${
      point.classic
        ? `<section><h3>古籍记载</h3><div class="classic">${point.classic.text}<span class="src">— ${point.classic.source}</span></div></section>`
        : ""
    }
    <section><h3>所属经脉</h3>
      <div class="classic">${meridian.summary}<span class="src">— 流注：${meridian.flow} · 五行属${meridian.element}</span></div>
    </section>`;
  panel.classList.remove("hidden");
}

export function initUI(state) {
  document.getElementById("info-close").addEventListener("click", () => {
    document.getElementById("info-panel").classList.add("hidden");
  });

  document.getElementById("toggle-skin").addEventListener("change", (e) => {
    if (state.model) state.model.visible = e.target.checked;
  });
  document.getElementById("toggle-lines").addEventListener("change", (e) => {
    state.lineGroup.visible = e.target.checked;
  });
  document.getElementById("toggle-labels").addEventListener("change", (e) => {
    state._labelsOn = e.target.checked;
    if (state.refreshHighlight) state.refreshHighlight();
  });

  // 搜索过滤
  const search = document.getElementById("search");
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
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
      if (q) item.classList.add("expanded");
    });
  });
}
