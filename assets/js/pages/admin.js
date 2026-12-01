/**
 * =====================================================================
 *  admin.js — 後台管理
 *  ---------------------------------------------------------------
 *  三種模式（依 config.js 自動判斷）：
 *   remote   ：有設定 appsScriptUrl → 直接讀寫 Google Sheet、上傳圖片到 Google Drive（正式使用）
 *   readonly ：只設定 sheetCsvUrl   → 只能看，請到 Google Sheet 修改
 *   local    ：都沒設定（示範模式）→ 修改存在本機瀏覽器，可匯出 products.json
 *
 *  功能：商品列表（快速改價格/狀態）、新增/編輯/刪除、封面與多圖上傳、
 *        批量圖片上傳（依檔名對應）、揀貨單、儀表板、匯出 CSV/JSON
 * =====================================================================
 */
(function () {
  "use strict";
  const { $, $$, esc, cfg } = App;

  const MODE = App.source === "apps-script" ? "remote" : App.source === "sheet-csv" ? "readonly" : "local";
  const PW_KEY = "bookstore.admin.pw"; // 存在 sessionStorage，關閉瀏覽器即登出

  const A = {
    pw: "",
    list: [],        // 所有商品
    editingId: null, // 正在編輯的商品 ID（null = 新增）
    gallery: [],     // 編輯中的細節圖網址
    extras: [],      // 編輯中的補充圖片網址
  };

  /* ===================================================================
   * 登入
   * ================================================================= */
  const hints = {
    remote: "已連線 Google Apps Script，請輸入你在 Apps Script 設定的密碼。",
    readonly: "目前為 CSV 唯讀模式，後台只能檢視（示範密碼 admin1234）。",
    local: "目前為示範模式（未設定 Apps Script），示範密碼：admin1234",
  };
  $("#mode-hint").textContent = hints[MODE];

  $("#login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = $("#pw").value;
    $("#login-btn").disabled = true;
    $("#login-err").textContent = "";
    try {
      if (MODE === "remote") {
        await App.api("login", { password: pw });
      } else if ((await App.sha256(pw)) !== cfg.demoAdminPasswordHash) {
        throw new Error("密碼錯誤");
      }
      sessionStorage.setItem(PW_KEY, pw);
      A.pw = pw;
      enter();
    } catch (err) {
      $("#login-err").textContent = err.message === "unauthorized" ? "密碼錯誤" : err.message;
    } finally {
      $("#login-btn").disabled = false;
    }
  });

  async function enter() {
    $("#login-view").hidden = true;
    $("#admin-view").hidden = false;
    const banner = $("#mode-banner");
    if (MODE === "remote") {
      banner.innerHTML = "✅ 已連線 Google Sheet：儲存後會直接寫入試算表，買家重新整理網頁後即可看到（最多延遲 " + (cfg.cacheMinutes || 5) + " 分鐘）。";
    } else if (MODE === "readonly") {
      banner.className = "mode-banner warn";
      banner.innerHTML = "⚠️ 唯讀模式：目前用 Google Sheet CSV 讀資料，請直接到 Google Sheet 修改。想在這裡編輯請設定 <code>appsScriptUrl</code>。";
    } else {
      banner.className = "mode-banner warn";
      banner.innerHTML = "⚠️ 示範模式：修改只存在<b>這台裝置的瀏覽器</b>。要讓買家看到，請到「⚙️ 匯出」下載 products.json 取代專案中的 <code>data/products.json</code>；建議設定 Google Apps Script 正式使用（見 README）。";
      $("#reset-demo").hidden = false;
    }
    $("#tools-hint").textContent = MODE === "local" ? "示範模式資料來源：data/products.json + 本機修改" : "資料來源：" + (MODE === "remote" ? "Google Apps Script" : "Google Sheet CSV");
    initForm();
    await reload();
    checkBackend();
  }

  /** 後端（Apps Script）需要的最低版本：v3 才會儲存「規格」 */
  //   v3：「規格」　v4：「補充圖片」
  const NEED_BACKEND = 4;
  const backendOutdated = (need = NEED_BACKEND) => MODE === "remote" && (App.backendVersion || 0) < need;

  /** 部署的 Apps Script 是舊版 → 顯示紅色警告（舊版會把規格欄存成空白） */
  function checkBackend() {
    if (!backendOutdated()) return;
    const banner = $("#mode-banner");
    banner.className = "mode-banner warn";
    banner.style.background = "#fee2e2";
    banner.style.color = "#b91c1c";
    banner.innerHTML = `⛔ <b>Google Apps Script 部署的是舊版</b>（目前 v${App.backendVersion || "2 以下"}，需要 v${NEED_BACKEND}）。
      舊版會把「商品規格／補充圖片」存成空白，所以<b>暫時禁止儲存使用這些功能的商品</b>。<br>
      修正：Apps Script 編輯器貼上新版 Code.gs 並儲存 → 右上角「部署」→「管理部署作業」→ 點 ✏️ 編輯 →
      「版本」下拉選 <b>新版本</b> → 部署。完成後重新整理此頁。<br>
      <span class="small">（只在編輯器按「執行 setup」或「儲存」不會更新網站使用的版本）</span>`;
  }

  function logout() {
    sessionStorage.removeItem(PW_KEY);
    location.reload();
  }

  /* ===================================================================
   * 資料存取（依模式切換）
   * ================================================================= */
  const now = () => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  async function reload() {
    $("#a-list").innerHTML = `<div class="skeleton" style="aspect-ratio:auto;height:200px"></div>`;
    try {
      A.list = await App.loadAdminProducts(A.pw); // 含存放位置（買家端讀不到）
    } catch (e) {
      App.toast("讀取失敗：" + e.message, 4000);
      A.list = [];
    }
    refreshAll();
  }

  function assertWritable() {
    if (MODE === "readonly") throw new Error("唯讀模式無法修改，請到 Google Sheet 編輯");
  }

  /** 新增或更新一件商品 */
  async function saveProduct(p, isNew) {
    assertWritable();
    if (MODE === "remote") {
      const sentVariants = !!(p.variants && p.variants.groups);
      const sentExtras = (p.extras || []).length > 0;
      const j = await App.api("save", { password: A.pw, product: p, isNew, oldId: A.editingId });
      p = App.normalize(j.product);
      // 安全檢查：有送出規格／補充圖片但存回來沒有 → 後端是舊版，把資料丟掉了
      if ((sentVariants && !p.variants) || (sentExtras && !p.extras.length)) {
        App.backendVersion = 0;
        checkBackend();
        throw new Error("Google Sheet 沒有存到規格／補充圖片（Apps Script 部署的是舊版），請依上方紅色說明部署新版本");
      }
    } else {
      p.updatedAt = now();
      p = App.normalize(p);
    }
    // 改了編號：移除舊的
    const oldId = isNew ? null : A.editingId || p.id;
    A.list = A.list.filter((x) => x.id !== p.id && x.id !== oldId);
    A.list.push(p);
    if (MODE === "local") App.demo.save(A.list);
    App.clearCache();
    return p;
  }

  /** 一次新增多件（系列多集快速建立） */
  async function saveMany(products) {
    assertWritable();
    let saved;
    if (MODE === "remote") {
      const j = await App.api("saveMany", { password: A.pw, products });
      saved = j.products.map(App.normalize);
    } else {
      saved = products.map((p) => App.normalize(Object.assign({}, p, { updatedAt: now() })));
    }
    A.list.push(...saved);
    if (MODE === "local") App.demo.save(A.list);
    App.clearCache();
    return saved;
  }

  /** 儲存自訂分類清單 */
  async function saveCategories(cats) {
    if (MODE === "remote") await App.api("setCategories", { password: A.pw, categories: cats });
    else App.ls.set(App.demo.key + ".cats", cats);
    A.customCats = cats;
    App.setExtraCategories(cats);
    App.clearCache();
  }

  async function deleteProduct(id) {
    assertWritable();
    if (MODE === "remote") await App.api("delete", { password: A.pw, id });
    A.list = A.list.filter((x) => x.id !== id);
    if (MODE === "local") App.demo.save(A.list);
    App.clearCache();
  }

  /** 批量修改（例：揀貨單一次標記已售出） */
  async function bulkUpdate(updates) {
    assertWritable();
    if (MODE === "remote") {
      const j = await App.api("bulk", { password: A.pw, updates });
      j.products.forEach((raw) => {
        const p = App.normalize(raw);
        const i = A.list.findIndex((x) => x.id === p.id);
        if (i >= 0) A.list[i] = p;
      });
    } else {
      updates.forEach((u) => {
        const i = A.list.findIndex((x) => x.id === u.id);
        // 重新整理一次，讓規格的總庫存、最低價、已售出狀態重新計算
        if (i >= 0) A.list[i] = App.normalize(Object.assign({}, A.list[i], u, { updatedAt: now() }));
      });
      App.demo.save(A.list);
    }
    App.clearCache();
  }

  /**
   * 壓縮圖片：長邊最多 1600px、JPEG 品質 0.85
   * 手機原圖常常 3~8MB，壓縮後約 200~400KB，載入快很多也省空間。
   */
  async function compressImage(file, max = 1600, quality = 0.85) {
    let src;
    try {
      src = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (e) {
      src = await new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = () => rej(new Error("無法讀取圖片：" + file.name));
        img.src = URL.createObjectURL(file);
      });
    }
    const w0 = src.width, h0 = src.height;
    const scale = Math.min(1, max / Math.max(w0, h0));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w0 * scale);
    canvas.height = Math.round(h0 * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; // PNG 透明背景轉白底
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", quality));
    const dataUrl = await new Promise((r) => {
      const fr = new FileReader();
      fr.onload = () => r(fr.result);
      fr.readAsDataURL(blob);
    });
    return { base64: dataUrl.split(",")[1], dataUrl };
  }

  /** 上傳一張圖片到 Google Drive，回傳圖片網址 */
  async function uploadImage(file, productId, name) {
    if (MODE !== "remote") {
      throw new Error("示範模式無法上傳圖片，請設定 Apps Script，或先把圖片放到 Google Drive 後貼上分享連結");
    }
    const { base64 } = await compressImage(file);
    const j = await App.api("upload", {
      password: A.pw,
      productId,
      filename: `${productId}-${name}-${Date.now()}.jpg`,
      mimeType: "image/jpeg",
      data: base64,
    });
    return j.url;
  }

  /* ===================================================================
   * 分頁籤
   * ================================================================= */
  function showTab(name) {
    $$(".tab").forEach((t) => t.classList.toggle("on", t.dataset.tab === name));
    $$(".tab-panel").forEach((p) => (p.hidden = p.dataset.panel !== name));
    if (name === "dash") renderDash();
    scrollTo({ top: 0 });
  }
  $(".tabs").addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab]");
    if (!t) return;
    if (t.dataset.tab === "edit" && !A.editingId) openEditor(null);
    else showTab(t.dataset.tab);
  });

  function refreshAll() {
    A.customCats = App.getExtraCategories();
    renderList();
    fillDatalists();
    renderCustomCats();
    if (!$('[data-panel="dash"]').hidden) renderDash();
  }

  /* ===================================================================
   * 商品列表
   * ================================================================= */
  function renderList() {
    const q = $("#a-q").value.trim().toLowerCase();
    const st = $("#a-status").value;
    const rows = A.list
      .filter((p) => (!st || p.status === st) && (!q || (App.searchText(p) + " " + p.location.toLowerCase()).includes(q)))
      .sort((a, b) => App.idNum(b.id) - App.idNum(a.id));
    $("#a-count").textContent = `顯示 ${rows.length} / ${A.list.length} 件`;

    // 舊版「群組」資料 → 提示一鍵轉換成規格商品
    const legacy = [...new Set(A.list.filter((p) => p.group).map((p) => p.group))];
    const legacyHTML = legacy.length
      ? `<div class="legacy-box">⚠️ 偵測到 ${legacy.length} 個舊版「群組」系列（${legacy.map(esc).join("、")}），建議轉換成新的「規格」商品。
          <button class="btn btn-sm" type="button" id="migrate-btn">一鍵轉換</button></div>`
      : "";

    $("#a-list").innerHTML =
      legacyHTML +
      (rows
        .map((p) => {
          const hasOpt = p.options.length > 0;
          return `
<div class="a-row status-${p.status}" data-id="${esc(p.id)}">
  <div class="thumb">${App.coverHTML(p, 120)}</div>
  <div>
    <div class="t">${hasOpt ? `<span class="grp">📚 ${p.options.length} 個${esc(p.variants.label)}</span>` : p.group ? `<span class="grp">舊群組 ${esc(p.group)}</span>` : ""}${esc(p.id)}｜${esc(App.fullTitle(p))}</div>
    <div class="s">${esc(p.author)} ・ 📍${esc(p.location || "未設定位置")} ・ ${esc(p.updatedAt)}</div>
  </div>
  <div class="ctrl">
    ${hasOpt
      ? `<span class="small muted" title="有規格的商品請按「編輯」修改各選項">${App.priceText(p)}・總庫存 ${p.stock}</span>`
      : `<input class="input price-in" type="number" min="0" value="${p.price}" data-price="${esc(p.id)}" aria-label="價格" title="價格：改完按 Enter 或點別處即儲存">
    <input class="input stock-in" type="number" min="0" value="${p.stock}" data-stock="${esc(p.id)}" aria-label="庫存" title="庫存數量（0 = 已售出）">`}
    <select class="select" data-status="${esc(p.id)}" aria-label="狀態">
      ${Object.entries(App.STATUS).map(([k, v]) => `<option value="${k}" ${p.status === k ? "selected" : ""}>${v.icon} ${v.label}</option>`).join("")}
    </select>
    <a class="btn btn-ghost btn-sm" href="product.html?id=${encodeURIComponent(p.id)}" target="_blank" title="預覽">👁️</a>
    <button class="btn btn-soft btn-sm" data-edit="${esc(p.id)}" type="button">✏️ 編輯</button>
  </div>
</div>`;
        })
        .join("") || `<div class="empty">沒有商品，點「➕ 新增商品」開始吧！</div>`);
  }

  $("#a-q").addEventListener("input", App.debounce(renderList, 150));
  $("#a-status").addEventListener("change", renderList);
  $("#new-btn").addEventListener("click", () => openEditor(null));
  $("#reload-btn").addEventListener("click", reload);

  // 列表內快速修改價格 / 狀態
  $("#a-list").addEventListener("change", async (e) => {
    const el = e.target;
    const id = el.dataset.price || el.dataset.status || el.dataset.stock;
    if (!id) return;
    const p = A.list.find((x) => x.id === id);
    const row = el.closest(".a-row");
    let patch;
    if (el.dataset.price) patch = { price: Number(el.value) || 0 };
    else if (el.dataset.stock) {
      const stock = Math.max(0, parseInt(el.value, 10) || 0);
      // 庫存 0 → 已售出；從 0 補貨 → 改回可購買
      patch = { stock, status: stock === 0 ? "sold" : p.status === "sold" ? "available" : p.status };
    } else {
      patch = { status: el.value };
      if (el.value !== "sold" && p.stock === 0) {
        if (p.options.length) {
          el.value = p.status;
          return App.toast("所有選項庫存都是 0，請按「編輯」補上選項庫存", 4000);
        }
        patch.stock = 1; // 改回可購買時補 1 件庫存
      }
    }
    row.classList.add("saving");
    try {
      await bulkUpdate([Object.assign({ id }, patch)]);
      App.toast(`✅ ${id} 已更新`);
      if (patch.status) {
        row.className = `a-row status-${patch.status}`;
        row.querySelector("[data-status]").value = patch.status;
      }
    } catch (err) {
      App.toast("❌ " + err.message, 4000);
      el.value = el.dataset.price ? p.price : el.dataset.stock ? p.stock : p.status;
    } finally {
      row.classList.remove("saving");
    }
  });
  $("#a-list").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.target.dataset.price || e.target.dataset.stock)) e.target.blur();
  });
  $("#a-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-edit]");
    if (b) openEditor(b.dataset.edit);
    if (e.target.id === "migrate-btn") migrateGroups(e.target);
  });

  /**
   * 舊版「群組」（一集一列）→ 新版「規格」（一件商品＋多個選項）
   * 每個群組保留編號最小的那一列當主商品，其他列變成選項後刪除。
   */
  async function migrateGroups(btn) {
    if (backendOutdated()) return App.toast("⛔ 請先部署新版 Apps Script（見上方紅色說明）再轉換", 5000);
    const keys = [...new Set(A.list.filter((p) => p.group).map((p) => p.group))];
    if (!confirm(`要把 ${keys.length} 個舊群組轉換成規格商品嗎？\n每個群組會合併成一件商品（保留編號最小的），其他編號會刪除。\n建議先到「⚙️ 匯出」下載 CSV 備份。`)) return;
    btn.disabled = true;
    try {
      for (const key of keys) {
        const items = App.sortVolumes(A.list.filter((p) => p.group === key));
        const main = [...items].sort((a, b) => App.idNum(a.id) - App.idNum(b.id))[0];
        const parts = [];
        items.forEach((it, i) => {
          let g = parts.find((x) => x.name === it.part);
          if (!g) parts.push((g = { name: it.part, options: [] }));
          g.options.push({
            k: String(i + 1),
            name: it.volume || it.title,
            price: it.price,
            stock: it.status === "sold" ? 0 : it.stock,
            img: it.cover && it.cover !== main.cover ? it.cover : "",
            condition: it.condition,
            loc: it.location !== main.location ? it.location : "",
          });
        });
        const uniq = (a) => [...new Set(a.filter(Boolean))];
        const variants = { label: "集數", groups: parts };
        const total = items.reduce((s, it) => s + (it.status === "sold" ? 0 : it.stock), 0);
        await bulkUpdate([{
          id: main.id,
          title: key,
          group: "", part: "", volume: "",
          variants,
          cover: main.cover || (items.find((x) => x.cover) || {}).cover || "",
          images: uniq(items.flatMap((x) => x.images)).slice(0, cfg.maxGalleryImages || 30),
          description: (items.find((x) => x.description) || main).description,
          categories: uniq(items.flatMap((x) => x.categories)),
          tags: uniq(items.flatMap((x) => x.tags)),
          stock: total,
          status: total ? "available" : "sold",
        }]);
        for (const it of items) if (it.id !== main.id) await deleteProduct(it.id);
      }
      App.toast(`✅ 已轉換 ${keys.length} 個群組`, 4000);
    } catch (err) {
      App.toast("❌ 轉換失敗：" + err.message, 5000);
    }
    refreshAll();
  }

  function fillDatalists() {
    const uniq = (k) => [...new Set(A.list.map((p) => p[k]).filter(Boolean))].sort();
    ["author", "publisher", "series", "location"].forEach((k) => {
      $("#dl-" + k).innerHTML = uniq(k).map((v) => `<option value="${esc(v)}">`).join("");
    });
  }

  /* ===================================================================
   * 新增 / 編輯表單
   * ================================================================= */
  const form = $("#edit-form");

  function initForm() {
    $("#cond-select").innerHTML = [5, 4, 3, 2, 1]
      .map((n) => `<option value="${n}">${App.stars(n)} ${esc(cfg.conditions[n] || "")}</option>`)
      .join("");
  }

  function renderCatChecks(selected) {
    const cats = [...new Set([...App.categories(A.list), ...(A.customCats || []), ...selected])];
    $("#cat-checks").innerHTML = cats
      .map((c) => `<label><input type="checkbox" value="${esc(c)}" ${selected.includes(c) ? "checked" : ""}> ${esc(c)}</label>`)
      .join("");
  }

  // ＋ 新增分類：存到 Google Sheet（設定表），所有商品都能選
  async function addCategory() {
    const name = $("#new-cat").value.trim().replace(/[,，、|]/g, "");
    if (!name) return;
    const checked = $$("#cat-checks input:checked").map((c) => c.value);
    if (!App.categories(A.list).includes(name) && !(A.customCats || []).includes(name)) {
      try {
        await saveCategories([...(A.customCats || []), name]);
        App.toast(`✅ 已新增分類「${name}」`);
      } catch (err) {
        return App.toast("❌ " + err.message, 4000);
      }
    }
    renderCatChecks([...checked, name]);
    renderCustomCats();
    $("#new-cat").value = "";
  }
  $("#add-cat").addEventListener("click", addCategory);
  $("#new-cat").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); addCategory(); }
  });

  function renderCustomCats() {
    const cats = A.customCats || [];
    $("#custom-cats").innerHTML = cats.length
      ? cats.map((c) => `<label>${esc(c)}<button type="button" data-delcat="${esc(c)}" aria-label="刪除分類 ${esc(c)}">✕</button></label>`).join("")
      : `<span class="small muted">尚無自訂分類</span>`;
  }
  $("#custom-cats").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-delcat]");
    if (!b || !confirm(`刪除分類「${b.dataset.delcat}」？`)) return;
    try {
      await saveCategories(A.customCats.filter((c) => c !== b.dataset.delcat));
      renderCustomCats();
    } catch (err) {
      App.toast("❌ " + err.message, 4000);
    }
  });

  function openEditor(id) {
    const p = id ? A.list.find((x) => x.id === id) : null;
    A.editingId = p ? p.id : null;
    form.reset();
    $("#edit-title").textContent = p ? `編輯 ${p.id}` : "新增商品";
    $("#tab-edit").textContent = p ? "✏️ 編輯" : "➕ 新增";
    $("#delete-btn").hidden = !p;

    const v = p || { id: App.nextId(A.list), status: "available", condition: 4, stock: 1, categories: [], tags: [], images: [], cover: "", description: "" };
    ["id", "title", "author", "publisher", "series", "volume", "price", "stock", "status", "condition", "location", "cover", "description"].forEach((k) => {
      if (form.elements[k]) form.elements[k].value = v[k] == null ? "" : v[k];
    });
    form.elements.tags.value = (v.tags || []).join(",");
    if (!p) form.elements.price.value = "";
    // 規格：深拷貝一份來編輯（按取消不會影響原資料）
    A.var = p && p.variants ? JSON.parse(JSON.stringify(p.variants)) : null;
    $("#var-on").checked = !!A.var;
    $("#var-label").value = A.var ? A.var.label : "集數";
    renderVariantsEditor();
    renderCatChecks(v.categories || []);
    A.gallery = [...(v.images || [])];
    A.extras = [...(v.extras || [])];
    renderGallery();
    updateCoverPreview();
    updateMdPreview();
    showTab("edit");
    setTimeout(() => form.elements[p ? "price" : "title"].focus(), 50);
  }

  /* ===================================================================
   * 商品規格編輯器（像蝦皮）
   *   A.var = { label, groups: [ { name: "第一部", options: [ {k,name,price,stock,img,condition,loc} ] } ] }
   *   k 是選項的固定代號（購物車用 A013-k），新增時自動遞增，刪除後不會重複使用
   * ================================================================= */
  const condOptions = (sel) =>
    [5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${+sel === n ? "selected" : ""}>${App.stars(n)}</option>`).join("");

  function nextK() {
    let max = 0;
    (A.var ? A.var.groups : []).forEach((g) => g.options.forEach((o) => (max = Math.max(max, parseInt(o.k, 10) || 0))));
    return String(max + 1);
  }

  /** 依照「啟用規格」切換：開啟時隱藏商品層級的價格／庫存欄 */
  function syncVariantMode() {
    const on = $("#var-on").checked;
    $("#var-box").hidden = !on;
    $("#price-field").hidden = $("#stock-field").hidden = on;
  }

  function renderVariantsEditor() {
    syncVariantMode();
    if (!A.var) return ($("#var-groups").innerHTML = "");
    const cover = form.elements.cover.value.trim();
    $("#var-groups").innerHTML = A.var.groups
      .map(
        (g, gi) => `
<div class="var-group" data-gi="${gi}">
  <div class="var-group-head">
    <input class="input" data-gf="name" value="${esc(g.name)}" placeholder="分部名稱（例：第一部；不分部可留白）">
    ${A.var.groups.length > 1 ? `<button class="btn btn-ghost btn-sm" type="button" data-act="del-group">刪除分部</button>` : ""}
  </div>
  <div class="var-cols"><span>預覽圖</span><span>選項名稱</span><span>價格</span><span>庫存</span><span>書況</span><span>位置（選填）</span><span></span></div>
  ${g.options
    .map((o, oi) => {
      const src = o.img || cover;
      return `
  <div class="var-row ${+o.stock === 0 ? "zero" : ""}" data-oi="${oi}">
    <button class="vr-img ${o._up ? "uploading" : ""}" type="button" data-act="img" title="點擊上傳預覽圖">
      ${src ? `<img src="${esc(App.img(src, 160))}" alt="" referrerpolicy="no-referrer" onerror="__imgErr(this)">` : `<span class="small muted">＋圖</span>`}
      ${!o.img ? `<span class="tag-cover">${cover ? "封面" : "未上傳"}</span>` : ""}
    </button>
    <input class="input" data-f="name" value="${esc(o.name)}" placeholder="例：第1集">
    <label class="vr-f vr-price"><small>價格</small><input class="input" data-f="price" type="number" min="0" inputmode="numeric" value="${o.price}" placeholder="價格"></label>
    <label class="vr-f vr-stock"><small>庫存</small><input class="input" data-f="stock" type="number" min="0" inputmode="numeric" value="${o.stock}" placeholder="庫存"></label>
    <label class="vr-f vr-cond"><small>書況</small><select class="select" data-f="condition">${condOptions(o.condition)}</select></label>
    <span class="vr-loc">
      <input class="input" data-f="loc" value="${esc(o.loc || "")}" placeholder="位置">
      <button class="mini" type="button" data-act="img-url" title="貼上圖片網址">🔗</button>
      ${o.img ? `<button class="mini" type="button" data-act="img-clear" title="移除預覽圖（改用封面）">✕圖</button>` : ""}
    </span>
    <button class="vr-del" type="button" data-act="del-opt" aria-label="刪除選項">🗑</button>
  </div>`;
    })
    .join("")}
  <div class="var-add">
    <input class="input" data-gf="quick" placeholder="快速新增：輸入 1,3,4,5 → 第1集、第3集…">
    <button class="btn btn-soft btn-sm" type="button" data-act="quick">加入</button>
    <button class="btn btn-ghost btn-sm" type="button" data-act="add-opt">＋ 單一選項</button>
  </div>
</div>`
      )
      .join("");
  }

  const emptyGroup = () => ({ name: "", options: [] });
  const defaults = () => ({
    price: Number(form.elements.price.value) || (A.var && A.var.groups[0].options[0] ? A.var.groups[0].options[0].price : 0),
    stock: 1,
    condition: Number(form.elements.condition.value) || 4,
  });

  $("#var-on").addEventListener("change", () => {
    if ($("#var-on").checked && !A.var) {
      A.var = { label: $("#var-label").value.trim() || "集數", groups: [emptyGroup()] };
    }
    renderVariantsEditor();
  });
  $("#var-label").addEventListener("input", () => A.var && (A.var.label = $("#var-label").value.trim()));
  $("#var-add-group").addEventListener("click", () => {
    A.var.groups.push(emptyGroup());
    renderVariantsEditor();
    $$(".var-group").pop().querySelector("[data-gf=name]").focus();
  });
  $("#batch-apply").addEventListener("click", () => {
    const price = $("#batch-price").value, stock = $("#batch-stock").value;
    if (price === "" && stock === "") return App.toast("請輸入要套用的價格或庫存");
    A.var.groups.forEach((g) => g.options.forEach((o) => {
      if (price !== "") o.price = Number(price);
      if (stock !== "") o.stock = Math.max(0, parseInt(stock, 10) || 0);
    }));
    renderVariantsEditor();
  });

  // 輸入時直接更新資料（不重畫，避免輸入框失去焦點）
  $("#var-groups").addEventListener("input", (e) => {
    const gEl = e.target.closest("[data-gi]");
    if (!gEl) return;
    const g = A.var.groups[+gEl.dataset.gi];
    if (e.target.dataset.gf === "name") g.name = e.target.value;
    const row = e.target.closest("[data-oi]");
    const f = e.target.dataset.f;
    if (row && f) {
      const o = g.options[+row.dataset.oi];
      o[f] = f === "price" || f === "condition" ? Number(e.target.value) || 0 : f === "stock" ? Math.max(0, parseInt(e.target.value, 10) || 0) : e.target.value;
      if (f === "stock") row.classList.toggle("zero", o.stock === 0);
    }
  });
  $("#var-groups").addEventListener("change", (e) => {
    if (e.target.dataset.f === "condition") e.target.dispatchEvent(new Event("input", { bubbles: true }));
  });
  $("#var-groups").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset.gf === "quick") {
      e.preventDefault();
      e.target.closest(".var-group").querySelector("[data-act=quick]").click();
    }
  });

  $("#var-groups").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const gi = +b.closest("[data-gi]").dataset.gi;
    const g = A.var.groups[gi];
    const row = b.closest("[data-oi]");
    const o = row ? g.options[+row.dataset.oi] : null;
    switch (b.dataset.act) {
      case "add-opt":
        g.options.push(Object.assign({ k: nextK(), name: "", img: "", loc: "" }, defaults()));
        renderVariantsEditor();
        $$(`[data-gi="${gi}"] [data-f=name]`).pop().focus();
        return;
      case "quick": {
        const input = b.closest(".var-group").querySelector("[data-gf=quick]");
        const names = input.value.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
        if (!names.length) return App.toast("請輸入例如 1,3,4,5");
        names.forEach((n) => g.options.push(Object.assign({ k: nextK(), name: /^\d+$/.test(n) ? `第${n}集` : n, img: "", loc: "" }, defaults())));
        renderVariantsEditor();
        return App.toast(`已加入 ${names.length} 個選項`);
      }
      case "del-opt":
        if (!o.name || confirm(`刪除選項「${o.name}」？`)) g.options.splice(+row.dataset.oi, 1);
        return renderVariantsEditor();
      case "del-group":
        if (confirm(`刪除分部「${g.name || "（未命名）"}」與其中 ${g.options.length} 個選項？`)) A.var.groups.splice(gi, 1);
        return renderVariantsEditor();
      case "img":
        A.varTarget = o;
        return $("#var-file").click();
      case "img-url": {
        const url = prompt("貼上預覽圖網址（Google Drive 分享連結 / R2 / 其他）", o.img || "");
        if (url != null) { o.img = url.trim(); renderVariantsEditor(); }
        return;
      }
      case "img-clear":
        o.img = "";
        return renderVariantsEditor();
    }
  });

  // 上傳選項預覽圖
  $("#var-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    const o = A.varTarget;
    if (!file || !o) return;
    const id = form.elements.id.value.trim();
    if (!id) return App.toast("請先填商品編號");
    o._up = true;
    renderVariantsEditor();
    try {
      o.img = await uploadImage(file, id, "opt" + o.k);
      App.toast("✅ 預覽圖上傳完成（記得按儲存）");
    } catch (err) {
      App.toast("❌ " + err.message, 5000);
    }
    delete o._up;
    renderVariantsEditor();
  });

  /** 整理要儲存的規格；沒有啟用或沒有選項 → null */
  function collectVariants() {
    if (!$("#var-on").checked || !A.var) return null;
    const groups = A.var.groups
      .map((g) => ({
        name: g.name.trim(),
        options: g.options
          .filter((o) => String(o.name).trim())
          .map((o) => ({ k: o.k, name: String(o.name).trim(), price: Number(o.price) || 0, stock: Math.max(0, parseInt(o.stock, 10) || 0), img: o.img || "", condition: Number(o.condition) || 4, loc: (o.loc || "").trim() })),
      }))
      .filter((g) => g.options.length);
    return groups.length ? { label: ($("#var-label").value || "規格").trim(), groups } : null;
  }

  function updateCoverPreview() {
    renderVariantsEditor(); // 選項沒有預覽圖時顯示封面，封面改了要跟著更新
    const url = form.elements.cover.value.trim();
    $("#cover-preview").innerHTML = url
      ? `<img src="${esc(App.img(url, 300))}" alt="封面預覽" referrerpolicy="no-referrer" onerror="__imgErr(this)">`
      : `<div class="empty small" style="padding:30px 4px">無封面</div>`;
  }
  const updateMdPreview = () => ($("#md-preview").innerHTML = App.markdown(form.elements.description.value));

  /**
   * 圖片清單編輯器（細節圖、補充圖片共用）
   *  key   ：A 裡的陣列名稱（A.gallery = 細節圖、A.extras = 補充圖片）
   *  prefix：HTML 元素 id 前綴（#gallery-editor / #extras-editor …）
   *  tag   ：上傳時檔名標記
   */
  function imageList(key, prefix, tag) {
    const max = () => cfg.maxGalleryImages || 30;
    const render = () => {
      const list = A[key];
      $(`#${prefix}-count`).textContent = `${list.length} / ${max()}`;
      $(`#${prefix}-editor`).innerHTML = list
        .map(
          (u, i) => `
<div class="g-item ${u.startsWith("uploading:") ? "uploading" : ""}">
  <span class="g-idx">${i + 1}</span>
  ${u.startsWith("uploading:") ? "" : `<img src="${esc(App.img(u, 300))}" alt="" referrerpolicy="no-referrer" onerror="__imgErr(this)">`}
  <div class="g-ctrl">
    <button type="button" data-g="up" data-i="${i}" aria-label="往前">↑</button>
    <button type="button" data-g="down" data-i="${i}" aria-label="往後">↓</button>
    <button type="button" data-g="cover" data-i="${i}" title="設為封面">封</button>
    <button type="button" data-g="del" data-i="${i}" aria-label="刪除">✕</button>
  </div>
</div>`
        )
        .join("");
    };

    $(`#${prefix}-editor`).addEventListener("click", (e) => {
      const b = e.target.closest("[data-g]");
      if (!b) return;
      const i = +b.dataset.i;
      const g = A[key];
      if (b.dataset.g === "up" && i > 0) [g[i - 1], g[i]] = [g[i], g[i - 1]];
      if (b.dataset.g === "down" && i < g.length - 1) [g[i + 1], g[i]] = [g[i], g[i + 1]];
      if (b.dataset.g === "del") g.splice(i, 1);
      if (b.dataset.g === "cover") {
        const old = form.elements.cover.value.trim();
        form.elements.cover.value = g[i];
        if (old) g[i] = old; else g.splice(i, 1);
        updateCoverPreview();
      }
      render();
    });

    $(`#${prefix}-add`).addEventListener("click", () => {
      const url = $(`#${prefix}-url`).value.trim();
      if (!url) return;
      if (A[key].length >= max()) return App.toast("最多 " + max() + " 張");
      A[key].push(url);
      $(`#${prefix}-url`).value = "";
      render();
    });

    // 上傳多張：先放好佔位（保持順序），再同時上傳 3 張
    $(`#${prefix}-file`).addEventListener("change", async (e) => {
      const files = [...e.target.files];
      e.target.value = "";
      const id = form.elements.id.value.trim();
      if (!id) return App.toast("請先填商品編號");
      const room = max() - A[key].length;
      if (files.length > room) App.toast(`最多還能加 ${room} 張，多的會略過`);
      const jobs = files.slice(0, room).map((file) => {
        const token = "uploading:" + Math.random();
        A[key].push(token);
        return { file, token };
      });
      render();
      let failed = 0;
      const worker = async () => {
        let job;
        while ((job = jobs.shift())) {
          try {
            const url = await uploadImage(job.file, id, tag);
            A[key][A[key].indexOf(job.token)] = url;
          } catch (err) {
            A[key].splice(A[key].indexOf(job.token), 1);
            if (!failed++) App.toast("❌ " + err.message, 5000);
          }
          render();
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      if (!failed) App.toast("✅ 圖片上傳完成（記得按儲存）");
    });
    return render;
  }

  const renderDetails = imageList("gallery", "gallery", "img");  // 細節圖
  const renderExtras = imageList("extras", "extras", "extra");    // 補充圖片
  function renderGallery() {
    renderDetails();
    renderExtras();
  }

  form.elements.cover.addEventListener("input", App.debounce(updateCoverPreview, 300));
  form.elements.description.addEventListener("input", App.debounce(updateMdPreview, 200));
  $("#auto-id").addEventListener("click", () => (form.elements.id.value = App.nextId(A.list)));

  // 上傳封面
  $("#cover-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const id = form.elements.id.value.trim();
    if (!id) return App.toast("請先填商品編號");
    $("#cover-preview").innerHTML = `<div class="empty small" style="padding:30px 4px">上傳中…</div>`;
    try {
      form.elements.cover.value = await uploadImage(file, id, "cover");
      App.toast("✅ 封面上傳完成（記得按儲存）");
    } catch (err) {
      App.toast("❌ " + err.message, 5000);
    }
    updateCoverPreview();
  });

  // 儲存
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if ([...A.gallery, ...A.extras].some((u) => u.startsWith("uploading:"))) return App.toast("圖片還在上傳中，請稍候");
    const f = form.elements;
    const id = f.id.value.trim().toUpperCase();
    const isNew = !A.editingId;
    if ((isNew || id !== A.editingId) && A.list.some((p) => p.id === id)) {
      return App.toast(`❌ 編號 ${id} 已存在，請換一個`, 3500);
    }
    const p = {
      id,
      title: f.title.value.trim(),
      author: f.author.value.trim(),
      publisher: f.publisher.value.trim(),
      series: f.series.value.trim(),
      group: "", // 舊版欄位，存檔時清空
      part: "",
      volume: f.volume.value.trim(),
      categories: $$("#cat-checks input:checked").map((c) => c.value),
      price: Number(f.price.value) || 0,
      stock: Math.max(0, parseInt(f.stock.value, 10) || 0),
      status: f.status.value,
      condition: Number(f.condition.value),
      location: f.location.value.trim(),
      cover: f.cover.value.trim(),
      images: A.gallery.slice(0, cfg.maxGalleryImages || 30), // 細節圖
      extras: A.extras.slice(0, cfg.maxGalleryImages || 30),  // 補充圖片
      tags: f.tags.value.split(/[,，、]/).map((t) => t.trim()).filter(Boolean),
      description: f.description.value,
    };
    // 規格：價格欄存最低價、庫存欄存總庫存（方便在 Google Sheet 直接看）
    const variants = collectVariants();
    if ((variants && backendOutdated(3)) || (A.extras.length && backendOutdated(4))) {
      return App.toast("⛔ Apps Script 是舊版，儲存會遺失規格／補充圖片。請先依頁面上方紅色說明部署新版本", 6000);
    }
    if ($("#var-on").checked && !variants) return App.toast("已啟用規格，請至少新增一個有名稱的選項", 3500);
    if ($("#var-on").checked && A.var.groups.some((g) => g.options.some((o) => o._up))) return App.toast("預覽圖還在上傳中，請稍候");
    p.variants = variants || "";
    if (variants) {
      const opts = variants.groups.flatMap((g) => g.options);
      const live = opts.filter((o) => o.stock > 0);
      p.price = Math.min(...(live.length ? live : opts).map((o) => o.price));
      p.stock = opts.reduce((s, o) => s + o.stock, 0);
      // 原本因為庫存 0 而售出，這次補了選項庫存 → 自動改回可購買
      const orig = A.editingId && A.list.find((x) => x.id === A.editingId);
      if (p.stock > 0 && p.status === "sold" && orig && orig.stock === 0) p.status = "available";
    } else if (f.price.value === "") {
      return App.toast("請填售價", 3000);
    }
    if (p.stock === 0) p.status = "sold"; // 總庫存 0 = 已售出

    $("#save-btn").disabled = true;
    try {
      const saved = await saveProduct(p, isNew);
      App.toast(`✅ ${saved.id} 已儲存`);
      A.editingId = null;
      $("#tab-edit").textContent = "➕ 新增";
      refreshAll();
      showTab("list");
    } catch (err) {
      App.toast("❌ 儲存失敗：" + err.message, 5000);
    } finally {
      $("#save-btn").disabled = false;
    }
  });

  $("#cancel-edit").addEventListener("click", () => {
    A.editingId = null;
    $("#tab-edit").textContent = "➕ 新增";
    showTab("list");
  });

  $("#delete-btn").addEventListener("click", async () => {
    const id = A.editingId;
    if (!id || !confirm(`確定要刪除 ${id} 嗎？此動作無法復原。\n（如果只是賣掉了，建議改狀態為「已售出」即可）`)) return;
    try {
      await deleteProduct(id);
      App.toast(`🗑️ ${id} 已刪除`);
      A.editingId = null;
      refreshAll();
      showTab("list");
    } catch (err) {
      App.toast("❌ " + err.message, 4000);
    }
  });

  /* ===================================================================
   * 批量圖片上傳（依檔名對應商品）
   * ================================================================= */
  let bulkFiles = [];

  /** 解析檔名：A001.jpg → {id:A001, slot:'cover'}；A001-3.jpg → {id:A001, slot:3} */
  function parseName(name) {
    const base = name.replace(/\.[^.]+$/, "");
    const m = base.match(/^([A-Za-z]+\d+)(?:[-_ ]+(.+))?$/);
    if (!m) return null;
    const id = m[1].toUpperCase();
    const suffix = (m[2] || "").toLowerCase();
    if (!suffix || /^(cover|封面|0+)$/.test(suffix)) return { id, slot: "cover" };
    const n = parseInt(suffix, 10);
    return { id, slot: isNaN(n) ? 999 : n };
  }

  function setBulkFiles(files) {
    bulkFiles = [...files]
      .filter((f) => f.type.startsWith("image/"))
      .map((f) => {
        const r = parseName(f.name);
        const p = r && A.list.find((x) => x.id === r.id);
        return { file: f, ...(r || {}), ok: !!p, title: p ? p.title : "" };
      })
      .sort((a, b) => String(a.id).localeCompare(String(b.id)) || (a.slot === "cover" ? -1 : b.slot === "cover" ? 1 : a.slot - b.slot));
    const okCount = bulkFiles.filter((x) => x.ok).length;
    $("#bulk-preview").innerHTML = bulkFiles.length
      ? `<table class="bulk-table"><thead><tr><th>預覽</th><th>檔名</th><th>對應商品</th><th>用途</th><th>結果</th></tr></thead><tbody>
        ${bulkFiles
          .map(
            (x, i) => `<tr data-row="${i}">
          <td><img src="${URL.createObjectURL(x.file)}" alt=""></td>
          <td>${esc(x.file.name)}</td>
          <td>${x.ok ? `${esc(x.id)} ${esc(x.title)}` : `<span class="err-txt">找不到商品${x.id ? " " + esc(x.id) : "（檔名格式不符）"}</span>`}</td>
          <td>${x.ok ? (x.slot === "cover" ? "封面" : "詳細圖") : "略過"}</td>
          <td class="res"></td></tr>`
          )
          .join("")}</tbody></table><p class="small">可上傳 ${okCount} 張，略過 ${bulkFiles.length - okCount} 張。</p>`
      : "";
    $("#bulk-start").hidden = !okCount;
  }

  const dz = $("#dropzone");
  $("#bulk-file").addEventListener("change", (e) => setBulkFiles(e.target.files));
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("over"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("over"));
  dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("over"); setBulkFiles(e.dataTransfer.files); });

  $("#bulk-start").addEventListener("click", async () => {
    if (MODE !== "remote") return App.toast("批量上傳需要設定 Apps Script", 4000);
    const todo = bulkFiles.filter((x) => x.ok);
    const result = {}; // id → { cover, images: [] }
    const bar = $("#bulk-progress");
    bar.hidden = false;
    $("#bulk-start").disabled = true;
    let done = 0;
    for (const x of todo) {
      const td = $(`[data-row="${bulkFiles.indexOf(x)}"] .res`);
      td.textContent = "上傳中…";
      try {
        const url = await uploadImage(x.file, x.id, x.slot === "cover" ? "cover" : "img" + x.slot);
        const r = (result[x.id] = result[x.id] || { images: [] });
        if (x.slot === "cover") r.cover = url;
        else r.images.push(url);
        td.innerHTML = `<span class="ok-txt">✓</span>`;
      } catch (err) {
        td.innerHTML = `<span class="err-txt">✕ ${esc(err.message)}</span>`;
      }
      done++;
      bar.firstElementChild.style.width = (done / todo.length) * 100 + "%";
    }
    // 每件商品只寫入一次
    const replace = $("#bulk-replace").checked;
    const updates = Object.entries(result).map(([id, r]) => {
      const p = A.list.find((x) => x.id === id);
      const u = { id };
      if (r.cover) u.cover = r.cover;
      if (r.images.length) u.images = (replace ? r.images : [...p.images, ...r.images]).slice(0, cfg.maxGalleryImages || 10);
      return u;
    });
    try {
      if (updates.length) await bulkUpdate(updates);
      App.toast(`✅ 完成！已更新 ${updates.length} 件商品的圖片`, 4000);
      refreshAll();
    } catch (err) {
      App.toast("❌ 寫入商品失敗：" + err.message, 5000);
    }
    $("#bulk-start").disabled = false;
  });

  /* ===================================================================
   * 揀貨單：貼上買家訊息 → 抓出商品編號 → 依位置排序 → 一鍵改狀態
   * ================================================================= */
  let pickQty = {}; // 編號 → 買家要的數量（訊息中的 x2）
  function renderPick() {
    const text = $("#pick-input").value;
    pickQty = {};
    // 編號格式：A001（一般商品）或 A013-3（規格選項）
    (text.match(/[A-Za-z]{1,3}\d{2,6}(?:-\d+)?[^\n]*/g) || []).forEach((line) => {
      const id = line.match(/^[A-Za-z]{1,3}\d{2,6}(?:-\d+)?/)[0].toUpperCase();
      const q = line.match(/\s[x×X＊*]\s*(\d+)(?:\D|$)/);
      pickQty[id] = (pickQty[id] || 0) + (q ? parseInt(q[1], 10) : 1);
    });
    const ids = Object.keys(pickQty);
    const items = ids.map((id) => App.resolveKey(A.list, id)).filter(Boolean);
    const unknown = ids.filter((id) => !App.resolveKey(A.list, id));
    items.sort((a, b) => a.location.localeCompare(b.location, "zh-Hant", { numeric: true }));
    const total = items.reduce((s, p) => s + p.price * pickQty[p.id], 0);
    if (!ids.length) return ($("#pick-result").innerHTML = "");
    $("#pick-result").innerHTML = `
      <table class="pick-table"><thead><tr><th><input type="checkbox" id="pick-all" checked aria-label="全選"></th><th>位置</th><th>編號</th><th>書名</th><th>數量</th><th>庫存</th><th>狀態</th><th>小計</th></tr></thead>
      <tbody>${items
        .map(
          (p) => `<tr><td><input type="checkbox" class="pick-cb" value="${esc(p.id)}" checked></td>
          <td><span class="location">📍 ${esc(p.location || "—")}</span></td><td>${esc(p.id)}</td>
          <td>${esc(App.fullTitle(p))}</td><td>${pickQty[p.id]}</td>
          <td class="${pickQty[p.id] > p.stock ? "err-txt" : ""}">${p.stock}</td>
          <td>${App.statusBadge(p.status)}</td><td>${App.price(p.price * pickQty[p.id])}</td></tr>`
        )
        .join("")}</tbody></table>
      <p class="small">共 ${items.length} 項，合計 <b>${App.price(total)}</b>${unknown.length ? `　<span class="err-txt">找不到：${unknown.map(esc).join("、")}</span>` : ""}</p>
      <div class="inline" style="flex-wrap:wrap">
        <button class="btn btn-sm" type="button" data-pick="reserved" style="background:var(--warn)">🟡 標記保留中</button>
        <button class="btn btn-sm" type="button" id="pick-ship" title="庫存減去購買數量，庫存歸零自動變已售出">📦 出貨扣庫存</button>
        <button class="btn btn-sm" type="button" data-pick="sold" style="background:var(--sold)">⚪ 全部標記已售出</button>
        <button class="btn btn-sm btn-ghost" type="button" data-pick="available">🟢 改回可購買</button>
        <button class="btn btn-sm btn-soft" type="button" id="pick-copy">📋 複製給家人</button>
        <button class="btn btn-sm btn-soft" type="button" id="pick-print">🖨️ 列印揀貨單</button>
      </div>`;
  }
  const pickedIds = () => $$(".pick-cb:checked").map((c) => c.value);

  /**
   * 把對「編號／選項」的修改整理成每件商品一筆的更新資料。
   * apply(target, key, u)：target 是一般商品的 u 或規格選項 o（都有 stock 可改），u 可改 status
   * 最後統一：總庫存 0 → 已售出；原本已售出但又有庫存 → 可購買
   */
  function buildUpdates(keys, apply) {
    const byId = {};
    keys.forEach((key) => {
      const r = App.resolveKey(A.list, key);
      if (!r) return;
      const pid = r.parentId || r.id;
      const p = A.list.find((x) => x.id === pid);
      const u = byId[pid] || (byId[pid] = { id: pid, stock: p.stock, status: p.status, _v: p.variants ? JSON.parse(JSON.stringify(p.variants)) : null });
      if (r.opt) apply(u._v.groups.flatMap((g) => g.options).find((o) => o.k === r.opt.k), key, u);
      else apply(u, key, u);
    });
    return Object.values(byId).map((u) => {
      const out = { id: u.id, status: u.status };
      if (u._v) {
        const opts = u._v.groups.flatMap((g) => g.options);
        const live = opts.filter((o) => o.stock > 0);
        out.variants = u._v;
        out.stock = opts.reduce((s, o) => s + o.stock, 0);
        out.price = Math.min(...(live.length ? live : opts).map((o) => o.price));
      } else out.stock = u.stock;
      if (out.stock === 0) out.status = "sold";
      else if (out.status === "sold") out.status = "available";
      return out;
    });
  }

  $("#pick-input").addEventListener("input", App.debounce(renderPick, 200));
  $("#pick-result").addEventListener("change", (e) => {
    if (e.target.id === "pick-all") $$(".pick-cb").forEach((c) => (c.checked = e.target.checked));
  });
  $("#pick-result").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-pick]");
    const ids = pickedIds();
    if (b) {
      if (!ids.length) return App.toast("請先勾選商品");
      b.disabled = true;
      try {
        const act = b.dataset.pick;
        await bulkUpdate(
          buildUpdates(ids, (t, key, u) => {
            if (act === "sold") t.stock = 0;                       // 該本／該選項售出
            if (act === "available") { t.stock = Math.max(1, t.stock); u.status = "available"; }
            if (act === "reserved") u.status = "reserved";        // 保留整件商品
          })
        );
        App.toast(`✅ 已將 ${ids.length} 件改為「${App.STATUS[b.dataset.pick].label}」`);
        refreshAll();
        renderPick();
      } catch (err) {
        App.toast("❌ " + err.message, 4000);
        b.disabled = false;
      }
    }
    if (e.target.id === "pick-ship") {
      if (!ids.length) return App.toast("請先勾選商品");
      const lines = [];
      const updates = buildUpdates(ids, (t, key, u) => {
        const before = t.stock;
        t.stock = Math.max(0, t.stock - (pickQty[key] || 1));
        u.status = "available"; // 出貨後保留解除；總庫存 0 會自動變已售出
        lines.push(`${key}：庫存 ${before} → ${t.stock}${t.stock === 0 ? "（售完）" : ""}`);
      });
      const msg = lines.join("\n") + "\n\n" + updates.filter((u) => u.status === "sold").map((u) => `${u.id} 整件已售出`).join("\n");
      if (!confirm("確定出貨並扣庫存？\n\n" + msg)) return;
      e.target.disabled = true;
      try {
        await bulkUpdate(updates);
        App.toast(`✅ 已扣除 ${ids.length} 項庫存`);
        refreshAll();
        renderPick();
      } catch (err) {
        App.toast("❌ " + err.message, 4000);
        e.target.disabled = false;
      }
    }
    if (e.target.id === "pick-copy") {
      const items = ids.map((id) => App.resolveKey(A.list, id));
      const text = "📦 請幫我找這些書：\n" + items.map((p) => `□ ${p.location || "（無位置）"}　${p.id} ${App.fullTitle(p)}${pickQty[p.id] > 1 ? ` ×${pickQty[p.id]}` : ""}`).join("\n") + `\n共 ${items.length} 項`;
      App.toast((await App.copyText(text)) ? "✅ 已複製，可直接貼給家人" : "複製失敗");
    }
    if (e.target.id === "pick-print") {
      const items = ids.map((id) => App.resolveKey(A.list, id));
      App.printList("揀貨單", items, pickQty, true);
    }
  });

  /* ===================================================================
   * 儀表板
   * ================================================================= */
  async function renderDash() {
    const L = A.list;
    const by = (s) => L.filter((p) => p.status === s);
    const sum = (arr) => arr.reduce((s, p) => s + p.price, 0);
    const av = by("available"), rs = by("reserved"), sd = by("sold");

    const catCount = {};
    L.forEach((p) => (p.categories.length ? p.categories : ["未分類"]).forEach((c) => (catCount[c] = (catCount[c] || 0) + 1)));
    const maxCat = Math.max(1, ...Object.values(catCount));
    const condCount = [5, 4, 3, 2, 1].map((n) => [n, L.filter((p) => p.condition === n).length]);
    const noCover = L.filter((p) => !p.cover && p.status !== "sold");
    const noLoc = L.filter((p) => !p.location && p.status !== "sold");

    $("#dash").innerHTML = `
<div class="stat-grid">
  <div class="stat"><div class="k">商品總數</div><div class="v">${L.length} <small>系列 ${new Set(L.map((p) => p.group).filter(Boolean)).size}</small></div></div>
  <div class="stat"><div class="k">🟢 可購買（件數｜庫存總值）</div><div class="v">${av.reduce((s, p) => s + p.stock, 0)} <small>${App.price(av.reduce((s, p) => s + (p.options.length ? p.options.reduce((t, o) => t + o.price * o.stock, 0) : p.price * p.stock), 0))}</small></div></div>
  <div class="stat"><div class="k">🟡 保留中</div><div class="v">${rs.length} <small>${App.price(sum(rs))}</small></div></div>
  <div class="stat"><div class="k">⚪ 已售出</div><div class="v">${sd.length} <small>${App.price(sum(sd))}</small></div></div>
</div>
<div class="dash-grid">
  <div class="panel"><h2>分類統計</h2>
    ${Object.entries(catCount).sort((a, b) => b[1] - a[1]).map(([c, n]) => `<div class="bar-row"><span>${esc(c)}</span><div class="bar"><div style="width:${(n / maxCat) * 100}%"></div></div><b>${n}</b></div>`).join("")}
  </div>
  <div class="panel"><h2>書況分布</h2>
    ${condCount.map(([c, n]) => `<div class="bar-row"><span class="stars">${App.stars(c)}</span><div class="bar"><div style="width:${(n / Math.max(1, L.length)) * 100}%"></div></div><b>${n}</b></div>`).join("")}
  </div>
  <div class="panel"><h2>🔥 熱門收藏排行榜</h2><div id="fav-rank" class="muted small">載入中…</div></div>
  <div class="panel"><h2>🧹 待補資料</h2>
    <p class="small">缺封面（未售出）：${noCover.length ? noCover.map((p) => `<a href="#" data-goedit="${esc(p.id)}">${esc(p.id)}</a>`).join("、") : "無 👍"}</p>
    <p class="small">缺位置（未售出）：${noLoc.length ? noLoc.map((p) => `<a href="#" data-goedit="${esc(p.id)}">${esc(p.id)}</a>`).join("、") : "無 👍"}</p>
  </div>
</div>`;

    if (MODE !== "remote") {
      $("#fav-rank").textContent = "需要設定 Apps Script 才能統計所有買家的收藏數。";
      return;
    }
    localStorage.removeItem("bookstore.favstats");
    const stats = await App.loadFavStats();
    const top = L.filter((p) => stats[p.id] > 0).sort((a, b) => stats[b.id] - stats[a.id]).slice(0, 15);
    $("#fav-rank").innerHTML = top.length
      ? `<ol class="rank-list">${top.map((p) => `<li>${esc(p.id)} ${esc(App.fullTitle(p))} — ❤️ ${stats[p.id]} ${App.statusBadge(p.status)}</li>`).join("")}</ol>`
      : "還沒有人收藏。";
  }
  $("#dash").addEventListener("click", (e) => {
    const a = e.target.closest("[data-goedit]");
    if (a) { e.preventDefault(); openEditor(a.dataset.goedit); }
  });

  /* ===================================================================
   * 匯出 / 工具
   * ================================================================= */
  function download(filename, content, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const sorted = () => [...A.list].sort((a, b) => App.idNum(a.id) - App.idNum(b.id));

  $("#export-csv").addEventListener("click", () => download("products.csv", App.toCSV(sorted()), "text/csv;charset=utf-8"));
  $("#export-json").addEventListener("click", () => download("products.json", JSON.stringify(sorted(), null, 2), "application/json"));
  $("#print-all").addEventListener("click", () =>
    App.printList("完整庫存表", [...A.list].sort((a, b) => a.location.localeCompare(b.location, "zh-Hant", { numeric: true })), null, true)
  );
  $("#reset-demo").addEventListener("click", async () => {
    if (!confirm("確定要放棄本機修改，還原成 data/products.json 的內容嗎？")) return;
    App.demo.reset();
    await reload();
    App.toast("已還原");
  });
  $("#logout").addEventListener("click", logout);

  /* ---------- 自動登入（同一個分頁內） ---------- */
  const saved = sessionStorage.getItem(PW_KEY);
  if (saved) {
    A.pw = saved;
    enter();
  }
})();
