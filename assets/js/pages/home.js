/**
 * home.js — 首頁：搜尋、分類／狀態篩選（可複選）、排序、無限捲動、熱門收藏
 *
 * 篩選條件會同步到網址（?q=天官&cat=BL小說&status=available&sort=price-asc），
 * 所以可以直接分享「篩選後的書單」連結，商品頁點作者/標籤也能帶入搜尋。
 */
(function () {
  "use strict";
  const { $, esc, cfg } = App;
  const PAGE_SIZE = 40; // 每次顯示幾筆，捲到底再載入更多（500 本也很順）

  const state = {
    q: "",
    cats: new Set(),
    statuses: new Set(),
    sort: "new",
    shown: PAGE_SIZE,
  };
  let all = [];
  let ents = [];   // 顯示用項目（同群組合併成一個系列）
  let result = [];
  const setAll = (list) => { all = list; ents = App.entries(list); };
  const searchCache = new WeakMap(); // 商品 → 搜尋用文字（避免每次重算）

  /* ---------- 網址 ↔ 狀態 ---------- */
  function readURL() {
    const sp = new URLSearchParams(location.search);
    state.q = sp.get("q") || "";
    state.cats = new Set((sp.get("cat") || "").split(",").filter(Boolean));
    state.statuses = new Set((sp.get("status") || "").split(",").filter(Boolean));
    state.sort = sp.get("sort") || "new";
  }
  function writeURL() {
    const sp = new URLSearchParams();
    if (state.q) sp.set("q", state.q);
    if (state.cats.size) sp.set("cat", [...state.cats].join(","));
    if (state.statuses.size) sp.set("status", [...state.statuses].join(","));
    if (state.sort !== "new") sp.set("sort", state.sort);
    const qs = sp.toString();
    history.replaceState(null, "", qs ? "?" + qs : location.pathname);
  }

  /* ---------- 篩選 + 排序 ---------- */
  function compute() {
    // 搜尋：空白分隔多個關鍵字，全部都要符合（AND）
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    result = ents.filter((p) => {
      if (state.cats.size && !p.categories.some((c) => state.cats.has(c))) return false;
      if (state.statuses.size && !state.statuses.has(p.status)) return false;
      if (words.length) {
        let t = searchCache.get(p);
        if (!t) searchCache.set(p, (t = App.searchText(p)));
        if (!words.every((w) => t.includes(w))) return false;
      }
      return true;
    });

    const zh = new Intl.Collator("zh-Hant-TW", { numeric: true });
    const sorters = {
      new: (a, b) => App.idNum(b.id) - App.idNum(a.id) || String(b.updatedAt).localeCompare(String(a.updatedAt)),
      "price-asc": (a, b) => a.price - b.price,
      "price-desc": (a, b) => b.price - a.price,
      author: (a, b) => zh.compare(a.author, b.author) || zh.compare(a.title, b.title),
      title: (a, b) => zh.compare(a.title, b.title),
    };
    const rankStatus = { available: 0, reserved: 1, sold: 2 };
    // 已售出一律排到最後（除非只篩選已售出）
    result.sort((a, b) => rankStatus[a.status] - rankStatus[b.status] || (sorters[state.sort] || sorters.new)(a, b));
  }

  /* ---------- 畫面 ---------- */
  function renderChips() {
    const catCount = {};
    const stCount = { available: 0, reserved: 0, sold: 0 };
    ents.forEach((p) => {
      p.categories.forEach((c) => (catCount[c] = (catCount[c] || 0) + 1));
      stCount[p.status]++;
    });
    // 設定檔的分類 + 後台新增的分類 + 資料中出現的分類（沒有商品的分類不顯示）
    const cats = App.categories(all).filter((c) => catCount[c]);

    $("#cat-chips").innerHTML =
      `<button class="chip ${state.cats.size ? "" : "on"}" data-cat="" type="button">全部分類</button>` +
      cats
        .map(
          (c) =>
            `<button class="chip ${state.cats.has(c) ? "on" : ""}" data-cat="${esc(c)}" type="button" aria-pressed="${state.cats.has(c)}">${esc(c)}<span class="n">${catCount[c] || 0}</span></button>`
        )
        .join("");

    $("#status-chips").innerHTML =
      `<button class="chip ${state.statuses.size ? "" : "on"}" data-st="" type="button">全部狀態</button>` +
      Object.entries(App.STATUS)
        .map(
          ([k, v]) =>
            `<button class="chip st-${k} ${state.statuses.has(k) ? "on" : ""}" data-st="${k}" type="button" aria-pressed="${state.statuses.has(k)}">${v.icon} ${v.label}<span class="n">${stCount[k]}</span></button>`
        )
        .join("");
  }

  function renderGrid() {
    const grid = $("#grid");
    $("#count").textContent = `共 ${result.length} 項` + (result.length !== ents.length ? `（全部 ${ents.length}）` : "");
    $("#empty").hidden = result.length > 0;
    grid.innerHTML = result.slice(0, state.shown).map((p) => App.card(p)).join("");
    if (result.length > state.shown) {
      grid.insertAdjacentHTML("beforeend", `<div id="more-sentinel" style="grid-column:1/-1;height:1px"></div>`);
      observer.observe($("#more-sentinel"));
    }
  }

  // 捲到底自動載入更多
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        observer.disconnect();
        state.shown += PAGE_SIZE;
        renderGrid();
      }
    },
    { rootMargin: "600px" }
  );

  function update({ resetPage = true } = {}) {
    if (resetPage) state.shown = PAGE_SIZE;
    compute();
    renderChips();
    renderGrid();
    writeURL();
    $("#q-clear").hidden = !state.q;
  }

  /* ---------- 熱門收藏 ---------- */
  async function renderHot() {
    const stats = await App.loadFavStats();
    const top = ents
      .filter((p) => (stats[p.id] || 0) > 0 && p.status !== "sold")
      .sort((a, b) => stats[b.id] - stats[a.id])
      .slice(0, 10);
    if (top.length < 3) return; // 資料太少就不顯示
    $("#hot-list").innerHTML = top.map((p, i) => App.card(p, { rank: i + 1 })).join("");
    $("#hot").hidden = false;
  }

  /* ---------- 事件 ---------- */
  function bind() {
    const q = $("#q");
    q.value = state.q;
    q.addEventListener("input", App.debounce(() => { state.q = q.value.trim(); update(); }, 120));
    $("#q-clear").addEventListener("click", () => { q.value = ""; state.q = ""; update(); q.focus(); });

    $("#cat-chips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cat]");
      if (!b) return;
      const c = b.dataset.cat;
      if (!c) state.cats.clear();
      else state.cats.has(c) ? state.cats.delete(c) : state.cats.add(c);
      update();
    });
    $("#status-chips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-st]");
      if (!b) return;
      const s = b.dataset.st;
      if (!s) state.statuses.clear();
      else state.statuses.has(s) ? state.statuses.delete(s) : state.statuses.add(s);
      update();
    });

    const sort = $("#sort");
    sort.value = state.sort;
    sort.addEventListener("change", () => { state.sort = sort.value; update(); });

    $("#reset-btn").addEventListener("click", () => {
      state.q = ""; q.value = ""; state.cats.clear(); state.statuses.clear(); state.sort = "new"; sort.value = "new";
      update();
    });

    $("#print-btn").addEventListener("click", () => {
      const title = state.q || state.cats.size ? `書單（${[state.q, ...state.cats].filter(Boolean).join("、")}）` : "完整書單";
      App.printList(title, result);
    });

    const toTop = $("#to-top");
    window.addEventListener("scroll", () => toTop.classList.toggle("show", scrollY > 900), { passive: true });
    toTop.addEventListener("click", () => scrollTo({ top: 0 }));
  }

  /* ---------- 啟動 ---------- */
  async function init() {
    readURL();
    $("#hero-title").textContent = cfg.siteName;
    // 首頁副標題：優先用 heroSubtitle，沒填就用 siteDescription
    const sub = cfg.heroSubtitle || cfg.siteDescription;
    if (sub) $("#hero-desc").textContent = sub;
    document.title = `${cfg.siteName}｜二手小說・輕小說・收藏品`;
    bind();
    try {
      setAll(await App.loadProducts({
        onUpdate: (list) => { setAll(list); update({ resetPage: false }); },
      }));
      update();
      renderHot();
    } catch (e) {
      console.error(e);
      $("#grid").innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="big">⚠️</div><p>商品資料載入失敗，請稍後重新整理。</p><p class="small muted">${esc(e.message)}</p></div>`;
      $("#count").textContent = "";
    }
  }
  init();
})();
