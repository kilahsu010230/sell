/**
 * =====================================================================
 *  core.js — 全站共用程式
 *  ---------------------------------------------------------------
 *  所有頁面都會載入這支檔案，內容包含：
 *    1. 小工具（跳脫 HTML、價格格式、提示訊息、複製文字…）
 *    2. 資料讀取（Apps Script / Google Sheet CSV / 本地 JSON）＋快取
 *    3. 收藏、購物車（LocalStorage，不影響庫存）
 *    4. 迷你 Markdown 轉換器（商品介紹用）
 *    5. 共用 UI：頁首、手機底部導覽、深色模式、商品卡片
 *
 *  所有東西都掛在全域物件 window.App 底下，頁面程式透過 App.xxx 使用。
 * =====================================================================
 */
(function () {
  "use strict";

  const cfg = window.SITE_CONFIG || {};
  const App = (window.App = { cfg });

  /* ===================================================================
   * 1. 小工具
   * ================================================================= */

  /** 取得單一元素 / 多個元素 */
  App.$ = (sel, root = document) => root.querySelector(sel);
  App.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /** 跳脫 HTML，避免資料中的 < > 被當成標籤（防 XSS） */
  App.esc = (s) =>
    String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  /** 價格格式：1550 → NT$1,550 */
  App.price = (n) => "NT$" + Number(n || 0).toLocaleString("zh-TW");

  /** 防抖：輸入停止 wait 毫秒後才執行（即時搜尋用） */
  App.debounce = (fn, wait = 150) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  };

  /** 右下角小提示 */
  App.toast = (msg, ms = 2200) => {
    let box = App.$("#toast");
    if (!box) {
      box = document.createElement("div");
      box.id = "toast";
      box.setAttribute("role", "status");
      box.setAttribute("aria-live", "polite");
      document.body.appendChild(box);
    }
    box.textContent = msg;
    box.classList.add("show");
    clearTimeout(box._t);
    box._t = setTimeout(() => box.classList.remove("show"), ms);
  };

  /** 複製文字到剪貼簿（含舊瀏覽器備援） */
  App.copyText = async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (_) {}
      ta.remove();
      return ok;
    }
  };

  /** SHA-256（示範模式後台密碼比對用） */
  App.sha256 = async (text) => {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  };

  /** 讀取網址參數 ?id=A001 */
  App.param = (key) => new URLSearchParams(location.search).get(key);

  /** 安全讀寫 LocalStorage（無痕模式或容量滿時不會讓網站壞掉） */
  App.ls = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem(key);
        return v == null ? fallback : JSON.parse(v);
      } catch (e) {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (e) {
        console.warn("LocalStorage 寫入失敗", e);
      }
    },
  };

  /* ===================================================================
   * 2. 商品資料
   * ================================================================= */

  /**
   * Google Sheet 欄位（中文）↔ 程式內部欄位（英文）對照表。
   * Sheet 第一列標題請照左邊的中文名稱。「系列」「集數」是為了
   * 搜尋系列名稱與卡片顯示集數而加的欄位。
   */
  App.FIELDS = [
    ["ID", "id"],
    ["書名", "title"],
    ["作者", "author"],
    ["出版社", "publisher"],
    ["系列", "series"],
    ["群組", "group"],   // （舊版欄位，已改用「規格」；後台可一鍵轉換）
    ["分部", "part"],    // （舊版欄位）
    ["集數", "volume"],
    ["分類", "categories"],
    ["價格", "price"],
    ["庫存", "stock"],   // 數量，購物車最多只能加到這個數量；空白 = 1（有規格時以各選項庫存為準）
    ["規格", "variants"], // 像蝦皮的商品選項（JSON，由後台編輯）：分部 → 各選項的價格／庫存／預覽圖
    ["狀態", "status"],
    ["書況", "condition"],
    ["位置", "location"],
    ["封面圖", "cover"],
    ["圖片集", "images"],   // 細節圖：顯示在商品頁下方「商品細節圖」區
    ["補充圖片", "extras"], // 補充圖片：顯示在商品頁大圖輪播（封面之後）
    ["標籤", "tags"],
    ["更新時間", "updatedAt"],
    ["介紹", "description"],
  ];

  /** 狀態定義：代碼 → 中文 / 圖示 */
  App.STATUS = {
    available: { label: "可購買", icon: "🟢" },
    reserved: { label: "保留中", icon: "🟡" },
    sold: { label: "已售出", icon: "⚪" },
  };

  /** 把各種寫法的狀態統一成 available / reserved / sold */
  App.normStatus = (s) => {
    s = String(s || "").trim().toLowerCase();
    if (/reserv|保留|預留|hold/.test(s)) return "reserved";
    if (/sold|售出|賣出|已售/.test(s)) return "sold";
    return "available";
  };

  /** 字串 → 陣列（支援 , ， 、 | 換行 分隔） */
  const splitList = (v, re = /[,，、|\n]+/) =>
    Array.isArray(v)
      ? v.map((x) => String(x).trim()).filter(Boolean)
      : String(v || "").split(re).map((x) => x.trim()).filter(Boolean);

  /**
   * 圖片網址整理：
   *  - Google Drive 分享連結 → 可直接顯示的圖片網址
   *  - 其他網址（Cloudflare R2、imgur、專案內圖片）原樣使用
   */
  App.img = (url, width) => {
    url = String(url || "").trim();
    if (!url) return "";
    const m =
      url.match(/drive\.google\.com\/file\/d\/([\w-]{10,})/) ||
      url.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?(?:.*&)?id=([\w-]{10,})/) ||
      url.match(/googleusercontent\.com\/d\/([\w-]{10,})/);
    if (m) return `https://lh3.googleusercontent.com/d/${m[1]}${width ? "=w" + width : ""}`;
    return url;
  };

  /** 圖片載入失敗時：Drive 圖改用備援網址，仍失敗就換成預設圖 */
  App.imgFallback = (el) => {
    const m = el.src.match(/googleusercontent\.com\/d\/([\w-]{10,})/);
    if (m && !el.dataset.fb) {
      el.dataset.fb = 1;
      el.src = `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1200`;
      return;
    }
    el.onerror = null;
    el.src = "assets/img/no-image.svg";
  };
  window.__imgErr = App.imgFallback; // 給 HTML onerror 使用

  /**
   * 解析「規格」欄（JSON）。格式：
   * {
   *   "label": "集數",                       // 選項名稱（顯示用）
   *   "groups": [                             // 分部；不需要分部時只有一個 name 為 "" 的群組
   *     { "name": "第一部", "options": [
   *         { "k": "1", "name": "第1集", "price": 100, "stock": 1, "img": "圖片網址", "condition": 4, "loc": "位置（不公開）" }
   *     ]}
   *   ]
   * }
   * 沒有任何選項 → 回傳 null（一般單一商品）
   */
  App.parseVariants = (v, p = {}) => {
    if (!v) return null;
    if (typeof v === "string") {
      try { v = JSON.parse(v); } catch (e) { return null; }
    }
    if (!v || !Array.isArray(v.groups)) return null;
    const groups = v.groups
      .map((g) => ({
        name: String(g.name || "").trim(),
        options: (g.options || [])
          .filter((o) => o && String(o.name || "").trim())
          .map((o) => ({
            k: String(o.k),
            name: String(o.name).trim(),
            price: Number(o.price) || 0,
            stock: Math.max(0, parseInt(o.stock, 10) || 0),
            img: String(o.img || "").trim(),
            condition: Math.min(5, Math.max(1, parseInt(o.condition, 10) || parseInt(p.condition, 10) || 4)),
            loc: String(o.loc || "").trim(),
          })),
      }))
      .filter((g) => g.options.length);
    return groups.length ? { label: String(v.label || "規格").trim(), groups } : null;
  };

  /** 選項完整名稱：沉月之鑰 第一部 第1集 */
  App.optionTitle = (p, o) => [App.fullTitle(p), o.part, o.name].filter(Boolean).join(" ");

  /**
   * 購物車的 key → 可直接顯示的「商品」物件。
   *  - "A001"   → 一般商品
   *  - "A013-3" → A013 的第 3 個選項（價格、庫存、圖片、書況都換成選項的）
   * 找不到回傳 null
   */
  App.resolveKey = (list, key) => {
    key = String(key);
    const direct = list.find((p) => p.id === key);
    if (direct) return direct.options.length ? null : direct; // 有規格的商品必須選選項
    const i = key.lastIndexOf("-");
    if (i < 0) return null;
    const p = list.find((x) => x.id === key.slice(0, i));
    const o = p && p.options.find((x) => x.k === key.slice(i + 1));
    if (!o) return null;
    return Object.assign({}, p, {
      id: key,
      parentId: p.id,
      opt: o,
      title: App.optionTitle(p, o),
      part: "",
      volume: "",
      price: o.price,
      priceMax: o.price,
      stock: o.stock,
      cover: o.img || p.cover,
      condition: o.condition,
      location: o.loc || p.location,
      status: o.stock === 0 ? "sold" : p.status,
      options: [],
    });
  };

  /** 把任一來源的一列資料轉成統一格式的商品物件 */
  App.normalize = (row) => {
    const get = (zh, en) => {
      const v = row[en] != null ? row[en] : row[zh];
      return v == null ? "" : v;
    };
    const p = {};
    App.FIELDS.forEach(([zh, en]) => (p[en] = get(zh, en)));
    p.id = String(p.id).trim();
    p.title = String(p.title).trim();
    p.author = String(p.author).trim();
    p.publisher = String(p.publisher).trim();
    p.series = String(p.series).trim();
    p.group = String(p.group).trim();
    p.part = String(p.part).trim();
    p.volume = String(p.volume).trim();
    p.categories = splitList(p.categories);
    p.price = Number(String(p.price).replace(/[^\d.]/g, "")) || 0;
    p.status = App.normStatus(p.status);
    const st = String(p.stock).trim();
    p.stock = st === "" ? 1 : Math.max(0, parseInt(st, 10) || 0);
    p.condition = Math.min(5, Math.max(1, parseInt(p.condition, 10) || 4));

    // 規格（選項）：每個選項有獨立價格、庫存、預覽圖
    p.variants = App.parseVariants(p.variants, p);
    p.options = [];
    p.priceMax = p.price;
    if (p.variants) {
      p.variants.groups.forEach((g) =>
        g.options.forEach((o) => p.options.push(Object.assign({}, o, { part: g.name, key: `${p.id}-${o.k}` })))
      );
      const live = p.options.filter((o) => o.stock > 0);
      const pool = live.length ? live : p.options;
      p.stock = p.options.reduce((s, o) => s + o.stock, 0); // 總庫存
      p.price = Math.min(...pool.map((o) => o.price));
      p.priceMax = Math.max(...pool.map((o) => o.price));
    }
    if (p.stock === 0) p.status = "sold"; // 總庫存 0 → 整個商品變已售出
    p.location = String(p.location).trim();
    p.cover = String(p.cover).trim();
    p.images = splitList(p.images, /[\s|]+/).slice(0, cfg.maxGalleryImages || 30);
    p.extras = splitList(p.extras, /[\s|]+/).slice(0, cfg.maxGalleryImages || 30);
    p.tags = splitList(p.tags);
    p.updatedAt = String(p.updatedAt || "").trim();
    p.description = String(p.description || "");
    return p;
  };

  /** 簡易 CSV 解析（支援引號、逗號、換行） */
  App.parseCSV = (text) => {
    const rows = [];
    let row = [], cell = "", q = false;
    text = text.replace(/^﻿/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const head = (rows.shift() || []).map((h) => h.trim());
    return rows
      .filter((r) => r.some((c) => c.trim()))
      .map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ""])));
  };

  /** 產生 CSV（後台匯出用） */
  App.toCSV = (products) => {
    const q = (v) => {
      v = String(v == null ? "" : v);
      return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    const lines = [App.FIELDS.map((f) => f[0]).join(",")];
    products.forEach((p) => {
      lines.push(
        App.FIELDS.map(([, en]) => {
          let v = p[en];
          if (en === "categories" || en === "tags") v = (v || []).join(",");
          if (en === "images" || en === "extras") v = (v || []).join("|");
          if (en === "variants") v = v ? JSON.stringify(v) : "";
          return q(v);
        }).join(",")
      );
    });
    return "﻿" + lines.join("\r\n");
  };

  /** 目前資料來源 */
  App.source = cfg.appsScriptUrl ? "apps-script" : cfg.sheetCsvUrl ? "sheet-csv" : "local";

  const CACHE_KEY = "bookstore.products.cache";
  const CACHE_VER = 4; // 商品資料格式版本：新增欄位時 +1，買家手機上的舊快取會自動作廢
  const DEMO_KEY = "bookstore.demo.products"; // 示範模式下，後台修改存在這裡

  /** 從遠端抓資料（不含快取） */
  async function fetchRemote() {
    let list;
    if (App.source === "apps-script") {
      const r = await fetch(cfg.appsScriptUrl + "?action=list&t=" + Date.now());
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "Apps Script 讀取失敗");
      list = j.products;
      _cats = j.categories || [];
    } else if (App.source === "sheet-csv") {
      const r = await fetch(cfg.sheetCsvUrl + (cfg.sheetCsvUrl.includes("?") ? "&" : "?") + "t=" + Date.now());
      list = App.parseCSV(await r.text());
    } else {
      // 示範模式：後台改過的資料優先
      const demo = App.ls.get(DEMO_KEY, null);
      _cats = App.ls.get(DEMO_KEY + ".cats", []);
      if (demo) list = demo;
      else {
        const r = await fetch(cfg.localDataUrl, { cache: "no-cache" });
        list = await r.json();
      }
    }
    return list.map(App.normalize).filter((p) => p.id && p.title);
  }

  let _memo = null;
  let _cats = []; // 後台手動新增的分類

  /** 所有分類 = config 預設 + 後台新增 + 商品資料中出現過的 */
  App.categories = (list = _memo || []) => [
    ...new Set([...(cfg.categories || []), ..._cats, ...list.flatMap((p) => p.categories)]),
  ];
  App.setExtraCategories = (cats) => (_cats = cats);
  App.getExtraCategories = () => [..._cats];

  /**
   * 取得所有商品。
   *  - 先回傳快取（速度快），超過 cacheMinutes 才重新抓
   *  - force=true 一定重新抓（後台用）
   *  - onUpdate：若背景抓到新資料，會呼叫這個函式讓頁面重畫
   */
  App.loadProducts = async ({ force = false, onUpdate } = {}) => {
    if (_memo && !force) return _memo;
    let cache = App.ls.get(CACHE_KEY, null);
    // 舊版網站存的快取格式不同（例如缺少新欄位）→ 直接丟掉重抓，避免頁面出錯
    if (cache && cache.v !== CACHE_VER) cache = null;
    let cachedList = null;
    if (cache && cache.list) {
      try {
        cachedList = cache.list.map(App.normalize).filter((p) => p.id && p.title); // 再整理一次，確保欄位齊全
      } catch (e) {
        cachedList = null;
      }
    }
    const fresh = cache && cache.src === App.source && Date.now() - cache.time < (cfg.cacheMinutes || 5) * 60000;

    if (!force && cachedList && cache.src === App.source) {
      _memo = cachedList;
      _cats = cache.cats || [];
      if (!fresh) {
        // 舊快取先顯示，背景更新
        fetchRemote()
          .then((list) => {
            const changed = JSON.stringify(list) !== JSON.stringify(_memo);
            _memo = list;
            App.ls.set(CACHE_KEY, { v: CACHE_VER, src: App.source, time: Date.now(), list, cats: _cats });
            if (changed && onUpdate) onUpdate(list);
          })
          .catch((e) => console.warn("背景更新失敗", e));
      }
      return _memo;
    }
    _memo = await fetchRemote();
    App.ls.set(CACHE_KEY, { v: CACHE_VER, src: App.source, time: Date.now(), list: _memo, cats: _cats });
    return _memo;
  };

  /**
   * 後台專用：讀取「含存放位置」的完整資料。
   * 公開的 list 不含位置（買家看不到），後台用密碼另外讀取。
   */
  App.loadAdminProducts = async (password) => {
    if (App.source !== "apps-script") {
      App.clearCache();
      return App.loadProducts({ force: true });
    }
    let j;
    try {
      j = await App.api("adminList", { password });
    } catch (e) {
      if (!/unknown action/.test(e.message)) throw e;
      // 舊版 Apps Script 沒有 adminList：先用公開資料，提醒更新
      App.backendVersion = 0;
      App.clearCache();
      return App.loadProducts({ force: true });
    }
    App.backendVersion = j.version || 0; // 舊版（v2）沒有回傳 version
    _cats = j.categories || [];
    _memo = null; // 前台快取不含位置，不要混用
    return j.products.map(App.normalize).filter((p) => p.id && p.title);
  };

  /**
   * 首頁顯示用項目。現在一件商品就是一列（分集改用「規格」），所以直接回傳。
   * （保留這個函式名稱，讓各頁面程式不用改）
   */
  App.entries = (list) => list;

  /** 依分部、集數排序（舊版群組轉換成規格時使用；數字依大小：第2集 在 第10集 前面） */
  App.sortVolumes = (items) => {
    const zh = new Intl.Collator("zh-Hant-TW", { numeric: true });
    const partNum = (s) => {
      const map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
      const m = String(s).match(/[一二三四五六七八九十]/);
      return m ? map[m[0]] : parseInt(String(s).replace(/\D/g, ""), 10) || 0;
    };
    return [...items].sort(
      (a, b) =>
        partNum(a.part) - partNum(b.part) || zh.compare(a.part, b.part) || zh.compare(a.volume, b.volume) || App.idNum(a.id) - App.idNum(b.id)
    );
  };


  /** 清除商品快取（後台儲存後呼叫） */
  App.clearCache = () => {
    _memo = null;
    localStorage.removeItem(CACHE_KEY);
  };

  /** 示範模式資料存取（後台用） */
  App.demo = {
    key: DEMO_KEY,
    save(list) { App.ls.set(DEMO_KEY, list); App.clearCache(); },
    reset() { localStorage.removeItem(DEMO_KEY); App.clearCache(); },
    has() { return !!localStorage.getItem(DEMO_KEY); },
  };

  /** 呼叫 Apps Script（POST，用 text/plain 避免 CORS 預檢） */
  App.api = async (action, data = {}) => {
    if (!cfg.appsScriptUrl) throw new Error("尚未設定 appsScriptUrl");
    const r = await fetch(cfg.appsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({ action }, data)),
    });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || "操作失敗");
    return j;
  };

  /** 全站熱門收藏數（需 Apps Script） */
  App.loadFavStats = async () => {
    if (!cfg.appsScriptUrl) return {};
    const c = App.ls.get("bookstore.favstats", null);
    if (c && Date.now() - c.time < 10 * 60000) return c.data;
    try {
      const r = await fetch(cfg.appsScriptUrl + "?action=favstats");
      const j = await r.json();
      if (j.ok) {
        App.ls.set("bookstore.favstats", { time: Date.now(), data: j.stats });
        return j.stats;
      }
    } catch (e) {}
    return {};
  };

  /** 商品搜尋用文字（書名、作者、系列、標籤、出版社、ID） */
  App.searchText = (p) =>
    [p.id, p.title, p.author, p.series, p.part, p.volume, p.publisher, p.tags.join(" "), p.categories.join(" "),
     (p.options || []).map((o) => o.part + " " + o.name).join(" ")]
          .join(" ")
          .toLowerCase();

  /** 依 ID 排序用的數字（A012 → 12） */
  App.idNum = (id) => parseInt(String(id).replace(/\D/g, ""), 10) || 0;

  /** 自動產生下一個商品編號（A001 → A002） */
  App.nextId = (list) => {
    const prefix = cfg.idPrefix || "A";
    const digits = cfg.idDigits || 3;
    const max = list
      .filter((p) => String(p.id).startsWith(prefix))
      .reduce((m, p) => Math.max(m, App.idNum(p.id)), 0);
    return prefix + String(max + 1).padStart(digits, "0");
  };

  /* ===================================================================
   * 3. 收藏 / 購物車（只存在買家自己的瀏覽器，不影響庫存）
   * ================================================================= */

  const FAV_KEY = "bookstore.favorites";
  const CART_KEY = "bookstore.cart";

  /** 通知所有頁面元件：收藏或購物車有變動 */
  const emit = () => {
    document.dispatchEvent(new CustomEvent("store:change"));
    App.updateBadges();
  };

  App.fav = {
    list: () => App.ls.get(FAV_KEY, []),
    has: (id) => App.fav.list().includes(id),
    toggle(id) {
      const list = App.fav.list();
      const i = list.indexOf(id);
      const added = i < 0;
      if (added) list.unshift(id);
      else list.splice(i, 1);
      App.ls.set(FAV_KEY, list);
      // 匿名回報收藏數（熱門排行榜用，失敗也沒關係）
      if (cfg.appsScriptUrl) {
        fetch(cfg.appsScriptUrl, {
          method: "POST",
          mode: "no-cors",
          keepalive: true,
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action: "fav", id, delta: added ? 1 : -1 }),
        }).catch(() => {});
      }
      emit();
      return added;
    },
    clear() { App.ls.set(FAV_KEY, []); emit(); },
  };

  App.cart = {
    /** { "A001": 1, "A005": 2 } */
    get: () => App.ls.get(CART_KEY, {}),
    count: () => Object.values(App.cart.get()).reduce((a, b) => a + b, 0),
    has: (id) => !!App.cart.get()[id],
    /** 加入購物車，最多加到 max（庫存）。回傳實際加入後的數量 */
    add(id, n = 1, max = 99) {
      const c = App.cart.get();
      c[id] = Math.min(max, 99, (c[id] || 0) + n);
      if (c[id] <= 0) delete c[id];
      App.ls.set(CART_KEY, c);
      emit();
      return c[id] || 0;
    },
    set(id, qty, max = 99) {
      const c = App.cart.get();
      qty = Math.max(0, Math.min(max, 99, parseInt(qty, 10) || 0));
      if (qty) c[id] = qty;
      else delete c[id];
      App.ls.set(CART_KEY, c);
      emit();
    },
    remove(id) { App.cart.set(id, 0); },
    clear() { App.ls.set(CART_KEY, {}); emit(); },
  };

  // 其他分頁修改時同步（例如開兩個分頁）
  window.addEventListener("storage", (e) => {
    if (e.key === FAV_KEY || e.key === CART_KEY) emit();
  });

  /* ===================================================================
   * 4. 迷你 Markdown（先跳脫 HTML，再轉換常用語法，確保安全）
   *    支援：# 標題、**粗體**、*斜體*、~~刪除線~~、`程式碼`、
   *          - 清單、1. 編號清單、> 引用、--- 分隔線、[連結](網址)、
   *          ![圖片](網址)、``` 程式碼區塊
   * ================================================================= */
  App.markdown = (src) => {
    const safeUrl = (u) => (/^(https?:\/\/|\/|\.\/|[\w-]+\/|#)/i.test(u) ? u : "#");
    const inline = (s) =>
      s
        .replace(/`([^`]+)`/g, "<code>$1</code>")
        .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, a, u) => `<img src="${safeUrl(App.img(u))}" alt="${a}" loading="lazy" referrerpolicy="no-referrer">`)
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${safeUrl(u)}" target="_blank" rel="noopener">${t}</a>`)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
        .replace(/~~([^~]+)~~/g, "<del>$1</del>");

    const lines = App.esc(src || "").split(/\r?\n/);
    const out = [];
    let para = [], list = null, code = null;
    const flushPara = () => { if (para.length) { out.push("<p>" + para.map(inline).join("<br>") + "</p>"); para = []; } };
    const flushList = () => { if (list) { out.push(`<${list.tag}>` + list.items.map((i) => "<li>" + inline(i) + "</li>").join("") + `</${list.tag}>`); list = null; } };

    for (const line of lines) {
      if (code) {
        if (/^```/.test(line)) { out.push("<pre><code>" + code.join("\n") + "</code></pre>"); code = null; }
        else code.push(line);
        continue;
      }
      let m;
      if (/^```/.test(line)) { flushPara(); flushList(); code = []; }
      else if ((m = line.match(/^(#{1,4})\s+(.*)/))) { flushPara(); flushList(); const n = m[1].length + 1; out.push(`<h${n}>${inline(m[2])}</h${n}>`); }
      else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushPara(); flushList(); out.push("<hr>"); }
      else if ((m = line.match(/^&gt;\s?(.*)/))) { flushPara(); flushList(); out.push("<blockquote>" + inline(m[1]) + "</blockquote>"); }
      else if ((m = line.match(/^\s*[-*+]\s+(.*)/))) { flushPara(); if (!list || list.tag !== "ul") { flushList(); list = { tag: "ul", items: [] }; } list.items.push(m[1]); }
      else if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) { flushPara(); if (!list || list.tag !== "ol") { flushList(); list = { tag: "ol", items: [] }; } list.items.push(m[1]); }
      else if (!line.trim()) { flushPara(); flushList(); }
      else { flushList(); para.push(line); }
    }
    if (code) out.push("<pre><code>" + code.join("\n") + "</code></pre>");
    flushPara(); flushList();
    return out.join("\n").replace(/<\/blockquote>\n<blockquote>/g, "<br>");
  };

  /* ===================================================================
   * 5. 共用 UI
   * ================================================================= */

  /** 書況星等：4 → ★★★★☆ 良好 */
  App.stars = (n) => "★".repeat(n) + "☆".repeat(5 - n);
  App.conditionText = (n) => `${App.stars(n)} ${(cfg.conditions || {})[n] || ""}`;

  /** 狀態標籤 HTML */
  App.statusBadge = (s) => {
    const st = App.STATUS[s] || App.STATUS.available;
    return `<span class="badge badge-${s}">${st.icon} ${st.label}</span>`;
  };

  /** 沒有封面時的替代封面（依 ID 產生固定顏色） */
  App.coverPlaceholder = (p) => {
    let h = 0;
    for (const c of p.id + p.title) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `<div class="cover-ph" style="--h:${h}"><span>${App.esc(p.title)}</span><small>${App.esc(p.author)}</small></div>`;
  };

  /** 封面 HTML（有圖用圖，沒圖用替代封面） */
  App.coverHTML = (p, width = 480, eager = false) =>
    p.cover
      ? `<img src="${App.esc(App.img(p.cover, width))}" alt="${App.esc(p.title)} 封面" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" referrerpolicy="no-referrer" onerror="__imgErr(this)">`
      : App.coverPlaceholder(p);

  /** 書名 + 集數（集數已包含在書名中就不重複） */
  App.fullTitle = (p) => {
    let t = p.title;
    if (p.part && !t.includes(p.part)) t += " " + p.part;
    if (p.volume && !t.includes(p.volume)) t += " " + p.volume;
    return t;
  };

  /** 價格文字：有規格且價格不同 → NT$100 起 */
  App.priceText = (p) => (p.priceMax > p.price ? `${App.price(p.price)} 起` : App.price(p.price));

  /** 有規格的商品卡片：顯示價格區間與可選數量，按鈕改為「選擇規格」 */
  App.variantCard = (p, { rank } = {}) => {
    const fav = App.fav.has(p.id);
    const href = `product.html?id=${encodeURIComponent(p.id)}`;
    const avail = p.options.filter((o) => o.stock > 0).length;
    const label = p.variants.label || "規格";
    return `
<article class="card status-${p.status}" data-id="${App.esc(p.id)}">
  <a class="card-cover" href="${href}" aria-label="${App.esc(p.title)}">
    ${App.coverHTML(p)}
    ${rank ? `<span class="rank rank-${rank}">${rank}</span>` : ""}
    ${p.status !== "available" ? `<span class="cover-flag">${App.STATUS[p.status].label}</span>` : `<span class="series-flag">📚 ${p.options.length} 種可選</span>`}
  </a>
  <div class="card-body">
    <a class="card-title" href="${href}">${App.esc(p.title)}</a>
    <div class="card-meta">${App.esc(p.author)} · <span class="vol">${avail} 個可選</span></div>
    <div class="card-row">
      <span class="card-price">${App.priceText(p)}</span>
      ${App.statusBadge(p.status)}
    </div>
    <div class="card-actions">
      <button class="icon-btn fav-btn ${fav ? "on" : ""}" data-fav="${App.esc(p.id)}" aria-pressed="${fav}" aria-label="收藏" title="收藏">${fav ? "❤️" : "🤍"}</button>
      ${p.status === "sold"
        ? `<button class="btn btn-sm btn-cart" disabled>已售出</button>`
        : `<a class="btn btn-sm btn-cart" href="${href}#volumes">📖 選擇${App.esc(label)}</a>`}
    </div>
  </div>
</article>`;
  };

  /** 商品卡片 HTML（有規格的商品會自動改用 variantCard） */
  App.card = (p, opts = {}) => {
    if (p.options && p.options.length) return App.variantCard(p, opts);
    const { rank } = opts;
    const fav = App.fav.has(p.id);
    const inCart = App.cart.has(p.id);
    return `
<article class="card status-${p.status}" data-id="${App.esc(p.id)}">
  <a class="card-cover" href="product.html?id=${encodeURIComponent(p.id)}" aria-label="${App.esc(App.fullTitle(p))}">
    ${App.coverHTML(p)}
    ${rank ? `<span class="rank rank-${rank}">${rank}</span>` : ""}
    ${p.status !== "available" ? `<span class="cover-flag">${App.STATUS[p.status].label}</span>` : ""}
  </a>
  <div class="card-body">
    <a class="card-title" href="product.html?id=${encodeURIComponent(p.id)}">${App.esc(p.title)}</a>
    <div class="card-meta">${App.esc(p.author)}${p.volume ? ` · <span class="vol">${App.esc(p.volume)}</span>` : ""}</div>
    <div class="card-row">
      <span class="card-price">${App.price(p.price)}</span>
      ${App.statusBadge(p.status)}${p.stock > 1 && p.status !== "sold" ? `<span class="stock-txt">剩 ${p.stock}</span>` : ""}
    </div>
    <div class="card-actions">
      <button class="icon-btn fav-btn ${fav ? "on" : ""}" data-fav="${App.esc(p.id)}" aria-pressed="${fav}" aria-label="收藏" title="收藏">${fav ? "❤️" : "🤍"}</button>
      <button class="btn btn-sm btn-cart ${inCart ? "in" : ""}" data-cart="${App.esc(p.id)}" ${p.status === "sold" ? "disabled" : ""}>
        ${p.status === "sold" ? "已售出" : inCart ? "✓ 已在購物車" : "🛒 加入購物車"}
      </button>
    </div>
  </div>
</article>`;
  };

  /** 全站點擊代理：所有 ❤️ / 🛒 按鈕都在這裡處理 */
  document.addEventListener("click", (e) => {
    const favBtn = e.target.closest("[data-fav]");
    if (favBtn) {
      e.preventDefault();
      const added = App.fav.toggle(favBtn.dataset.fav);
      App.toast(added ? "❤️ 已加入收藏" : "已取消收藏");
      return;
    }
    const cartBtn = e.target.closest("[data-cart]");
    if (cartBtn) {
      e.preventDefault();
      const id = cartBtn.dataset.cart;
      const p = (_memo || []).find((x) => x.id === id);
      if (App.cart.has(id)) {
        App.toast(p && p.stock > 1 ? `已在購物車中（庫存 ${p.stock}），可到購物車調整數量` : "已在購物車中");
        return;
      }
      App.cart.add(id, 1, p ? p.stock : 99);
      App.toast(p && p.status === "reserved" ? "🛒 已加入（此商品保留中，可登記候補）" : "🛒 已加入購物車");
    }
  });

  /** 收藏 / 購物車變動時，更新頁面上所有卡片按鈕狀態（不用整頁重畫） */
  document.addEventListener("store:change", () => {
    const favs = App.fav.list();
    const cart = App.cart.get();
    App.$$("[data-fav]").forEach((b) => {
      const on = favs.includes(b.dataset.fav);
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
      if (b.classList.contains("icon-btn")) b.textContent = on ? "❤️" : "🤍";
      else b.innerHTML = on ? "❤️ 已收藏" : "🤍 收藏";
    });
    App.$$(".btn-cart[data-cart]").forEach((b) => {
      if (b.disabled) return;
      const inCart = !!cart[b.dataset.cart];
      b.classList.toggle("in", inCart);
      b.innerHTML = inCart ? "✓ 已在購物車" : "🛒 加入購物車";
    });
  });

  /** 頁首、底部導覽的數量徽章 */
  App.updateBadges = () => {
    const f = App.fav.list().length;
    const c = App.cart.count();
    App.$$("[data-badge=fav]").forEach((b) => { b.textContent = f; b.hidden = !f; });
    App.$$("[data-badge=cart]").forEach((b) => { b.textContent = c; b.hidden = !c; });
  };

  /** 深色模式：auto（跟隨系統）→ light → dark 循環 */
  App.theme = {
    get: () => localStorage.getItem("theme") || "auto",
    set(t) {
      localStorage.setItem("theme", t);
      document.documentElement.dataset.theme = t;
      App.$$(".theme-btn").forEach((b) => {
        b.textContent = { auto: "🌗", light: "☀️", dark: "🌙" }[t];
        b.title = { auto: "跟隨系統", light: "淺色模式", dark: "深色模式" }[t];
      });
    },
    cycle() {
      const order = ["auto", "light", "dark"];
      const next = order[(order.indexOf(App.theme.get()) + 1) % 3];
      App.theme.set(next);
      App.toast({ auto: "🌗 跟隨系統", light: "☀️ 淺色模式", dark: "🌙 深色模式" }[next]);
    },
  };

  /**
   * 產生頁首與手機底部導覽。
   * 頁面 <body data-page="home|product|cart|favorites|admin"> 決定哪個項目亮起。
   */
  App.renderChrome = () => {
    const page = document.body.dataset.page || "";
    const name = App.esc(cfg.siteName || "二手書庫");
    const header = App.$("#site-header");
    if (header) {
      header.innerHTML = `
<div class="container header-inner">
  <a class="logo" href="./" aria-label="${name} 首頁">
    <span class="logo-mark" aria-hidden="true">📚</span><span class="logo-text">${name}</span>
  </a>
  <nav class="top-nav" aria-label="主選單">
    <a href="./" class="${page === "home" ? "active" : ""}">全部商品</a>
    <a href="favorites.html" class="${page === "favorites" ? "active" : ""}">收藏 <b class="badge-count" data-badge="fav" hidden></b></a>
    <a href="cart.html" class="${page === "cart" ? "active" : ""}">購物車 <b class="badge-count" data-badge="cart" hidden></b></a>
  </nav>
  <div class="header-tools">
    <button class="icon-btn theme-btn" type="button" aria-label="切換深色模式"></button>
    <a class="icon-btn cart-shortcut" href="cart.html" aria-label="購物車">🛒<b class="badge-count" data-badge="cart" hidden></b></a>
  </div>
</div>`;
      header.querySelector(".theme-btn").addEventListener("click", App.theme.cycle);
    }

    if (page !== "admin") {
      const nav = document.createElement("nav");
      nav.className = "bottom-nav";
      nav.setAttribute("aria-label", "手機導覽");
      nav.innerHTML = `
  <a href="./" class="${page === "home" ? "active" : ""}"><span>🏠</span>首頁</a>
  <a href="favorites.html" class="${page === "favorites" ? "active" : ""}"><span>❤️<b class="badge-count" data-badge="fav" hidden></b></span>收藏</a>
  <a href="cart.html" class="${page === "cart" ? "active" : ""}"><span>🛒<b class="badge-count" data-badge="cart" hidden></b></span>購物車</a>`;
      document.body.appendChild(nav);

      const footer = App.$("#site-footer");
      if (footer) {
        footer.innerHTML = `<div class="container">
          <p>© ${new Date().getFullYear()} ${name}・本站僅供展示與登記購買意願，不提供線上付款。</p>
          <p class="muted small">收藏與購物車只存在你的瀏覽器中，不會影響庫存。</p>
        </div>`;
      }
    }
    App.theme.set(App.theme.get());
    App.updateBadges();
  };

  /** 設定 SEO / 分享預覽資訊（Google 會執行 JS 讀到；FB/LINE 用 p/ 靜態頁） */
  App.setMeta = ({ title, description, image, url }) => {
    if (title) document.title = title;
    const set = (sel, attr, key, val) => {
      if (!val) return;
      let el = document.head.querySelector(sel);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute("content", val);
    };
    set('meta[name="description"]', "name", "description", description);
    set('meta[property="og:title"]', "property", "og:title", title);
    set('meta[property="og:description"]', "property", "og:description", description);
    set('meta[property="og:image"]', "property", "og:image", image && new URL(image, location.href).href);
    set('meta[property="og:url"]', "property", "og:url", url);
    set('meta[name="twitter:card"]', "name", "twitter:card", "summary_large_image");
  };

  /**
   * 書單匯出 PDF：產生列印用表格後呼叫瀏覽器列印，
   * 在列印視窗選「另存為 PDF / 儲存為 PDF」即可。
   * @param {string} title 標題
   * @param {Array} products 商品陣列
   * @param {Object} [qty] 數量表（購物車用），{ A001: 2 }
   * @param {boolean} [withLocation] 是否列出存放位置（後台揀貨單用）
   */
  App.printList = (title, products, qty, withLocation) => {
    const area = App.$("#print-area") || document.body.appendChild(Object.assign(document.createElement("div"), { id: "print-area" }));
    let total = 0;
    const rows = products
      .map((p, i) => {
        const n = qty ? qty[p.id] || 1 : 1;
        total += p.price * n;
        return `<tr>
          <td class="num">${i + 1}</td>
          <td>${p.cover ? `<img src="${App.esc(App.img(p.cover, 120))}" referrerpolicy="no-referrer" alt="">` : ""}</td>
          <td>${App.esc(p.id)}</td>
          <td><b>${App.esc(App.fullTitle(p))}</b><br>${App.esc(p.author)}${p.publisher ? "／" + App.esc(p.publisher) : ""}</td>
          <td>${App.stars(p.condition)}</td>
          <td>${App.STATUS[p.status].label}</td>
          ${withLocation ? `<td>${App.esc(p.location)}</td>` : ""}
          ${qty ? `<td class="num">${n}</td>` : ""}
          <td class="num">${App.price(p.price * n)}</td>
        </tr>`;
      })
      .join("");
    area.innerHTML = `
      <h1>${App.esc(cfg.siteName)}｜${App.esc(title)}</h1>
      <p>匯出時間：${new Date().toLocaleString("zh-TW")}　共 ${products.length} 項　合計 ${App.price(total)}　網址：${App.esc(cfg.siteUrl || location.origin)}</p>
      <table><thead><tr><th>#</th><th>封面</th><th>編號</th><th>書名／作者</th><th>書況</th><th>狀態</th>${withLocation ? "<th>位置</th>" : ""}${qty ? "<th>數量</th>" : ""}<th>價格</th></tr></thead>
      <tbody>${rows}</tbody></table>`;
    // 等圖片載入後再列印
    const imgs = App.$$("img", area);
    Promise.race([
      Promise.all(imgs.map((im) => (im.complete ? 0 : new Promise((r) => (im.onload = im.onerror = r))))),
      new Promise((r) => setTimeout(r, 2500)),
    ]).then(() => window.print());
  };

  /** 註冊 PWA Service Worker（可安裝到手機桌面、離線瀏覽） */
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }

  /** PWA 安裝按鈕（Android / 桌機 Chrome 會觸發） */
  let deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    App.$$(".install-btn").forEach((b) => (b.hidden = false));
  });
  App.install = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt = null;
    } else {
      App.toast("iPhone：點 Safari 分享鍵 →「加入主畫面」", 4000);
    }
  };

  // 套用主題色
  if (cfg.accentColor) document.documentElement.style.setProperty("--accent", cfg.accentColor);

  document.addEventListener("DOMContentLoaded", App.renderChrome);
})();
