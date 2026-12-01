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
    gallery: [],     // 編輯中的詳細圖網址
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
      App.clearCache();
      A.list = await App.loadProducts({ force: true });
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
      const j = await App.api("save", { password: A.pw, product: p, isNew, oldId: A.editingId });
      p = App.normalize(j.product);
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
        const p = A.list.find((x) => x.id === u.id);
        if (p) Object.assign(p, u, { updatedAt: now() });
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
    renderList();
    fillDatalists();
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
    $("#a-list").innerHTML =
      rows
        .map(
          (p) => `
<div class="a-row status-${p.status}" data-id="${esc(p.id)}">
  <div class="thumb">${App.coverHTML(p, 120)}</div>
  <div>
    <div class="t">${esc(p.id)}｜${esc(App.fullTitle(p))}</div>
    <div class="s">${esc(p.author)} ・ 📍${esc(p.location || "未設定位置")} ・ ${esc(p.updatedAt)}</div>
  </div>
  <div class="ctrl">
    <input class="input price-in" type="number" min="0" value="${p.price}" data-price="${esc(p.id)}" aria-label="價格" title="改完按 Enter 或點別處即儲存">
    <select class="select" data-status="${esc(p.id)}" aria-label="狀態">
      ${Object.entries(App.STATUS).map(([k, v]) => `<option value="${k}" ${p.status === k ? "selected" : ""}>${v.icon} ${v.label}</option>`).join("")}
    </select>
    <a class="btn btn-ghost btn-sm" href="product.html?id=${encodeURIComponent(p.id)}" target="_blank" title="預覽">👁️</a>
    <button class="btn btn-soft btn-sm" data-edit="${esc(p.id)}" type="button">✏️ 編輯</button>
  </div>
</div>`
        )
        .join("") || `<div class="empty">沒有商品，點「➕ 新增商品」開始吧！</div>`;
  }

  $("#a-q").addEventListener("input", App.debounce(renderList, 150));
  $("#a-status").addEventListener("change", renderList);
  $("#new-btn").addEventListener("click", () => openEditor(null));
  $("#reload-btn").addEventListener("click", reload);

  // 列表內快速修改價格 / 狀態
  $("#a-list").addEventListener("change", async (e) => {
    const el = e.target;
    const id = el.dataset.price || el.dataset.status;
    if (!id) return;
    const p = A.list.find((x) => x.id === id);
    const row = el.closest(".a-row");
    const patch = el.dataset.price ? { price: Number(el.value) || 0 } : { status: el.value };
    row.classList.add("saving");
    try {
      await bulkUpdate([Object.assign({ id }, patch)]);
      App.toast(`✅ ${id} 已更新`);
      if (patch.status) row.className = `a-row status-${patch.status}`;
    } catch (err) {
      App.toast("❌ " + err.message, 4000);
      el.value = el.dataset.price ? p.price : p.status;
    } finally {
      row.classList.remove("saving");
    }
  });
  $("#a-list").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset.price) e.target.blur();
  });
  $("#a-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-edit]");
    if (b) openEditor(b.dataset.edit);
  });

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
    const extra = A.list.flatMap((p) => p.categories);
    const cats = [...new Set([...(cfg.categories || []), ...extra, ...selected])];
    $("#cat-checks").innerHTML = cats
      .map((c) => `<label><input type="checkbox" value="${esc(c)}" ${selected.includes(c) ? "checked" : ""}> ${esc(c)}</label>`)
      .join("");
  }

  function openEditor(id) {
    const p = id ? A.list.find((x) => x.id === id) : null;
    A.editingId = p ? p.id : null;
    form.reset();
    $("#edit-title").textContent = p ? `編輯 ${p.id}` : "新增商品";
    $("#tab-edit").textContent = p ? "✏️ 編輯" : "➕ 新增";
    $("#delete-btn").hidden = !p;

    const v = p || { id: App.nextId(A.list), status: "available", condition: 4, categories: [], tags: [], images: [], cover: "", description: "" };
    ["id", "title", "author", "publisher", "series", "volume", "price", "status", "condition", "location", "cover", "description"].forEach((k) => {
      if (form.elements[k]) form.elements[k].value = v[k] == null ? "" : v[k];
    });
    form.elements.tags.value = (v.tags || []).join(",");
    if (!p) form.elements.price.value = "";
    renderCatChecks(v.categories || []);
    A.gallery = [...(v.images || [])];
    renderGallery();
    updateCoverPreview();
    updateMdPreview();
    showTab("edit");
    setTimeout(() => form.elements[p ? "price" : "title"].focus(), 50);
  }

  function updateCoverPreview() {
    const url = form.elements.cover.value.trim();
    $("#cover-preview").innerHTML = url
      ? `<img src="${esc(App.img(url, 300))}" alt="封面預覽" referrerpolicy="no-referrer" onerror="__imgErr(this)">`
      : `<div class="empty small" style="padding:30px 4px">無封面</div>`;
  }
  const updateMdPreview = () => ($("#md-preview").innerHTML = App.markdown(form.elements.description.value));

  function renderGallery() {
    const max = cfg.maxGalleryImages || 10;
    $("#gallery-count").textContent = `${A.gallery.length} / ${max}`;
    $("#gallery-editor").innerHTML = A.gallery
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
  }

  $("#gallery-editor").addEventListener("click", (e) => {
    const b = e.target.closest("[data-g]");
    if (!b) return;
    const i = +b.dataset.i;
    const g = A.gallery;
    if (b.dataset.g === "up" && i > 0) [g[i - 1], g[i]] = [g[i], g[i - 1]];
    if (b.dataset.g === "down" && i < g.length - 1) [g[i + 1], g[i]] = [g[i], g[i + 1]];
    if (b.dataset.g === "del") g.splice(i, 1);
    if (b.dataset.g === "cover") {
      const old = form.elements.cover.value.trim();
      form.elements.cover.value = g[i];
      if (old) g[i] = old; else g.splice(i, 1);
      updateCoverPreview();
    }
    renderGallery();
  });

  $("#gallery-add").addEventListener("click", () => {
    const url = $("#gallery-url").value.trim();
    if (!url) return;
    if (A.gallery.length >= (cfg.maxGalleryImages || 10)) return App.toast("最多 " + cfg.maxGalleryImages + " 張");
    A.gallery.push(url);
    $("#gallery-url").value = "";
    renderGallery();
  });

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

  // 上傳多張詳細圖
  $("#gallery-file").addEventListener("change", async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    const id = form.elements.id.value.trim();
    if (!id) return App.toast("請先填商品編號");
    const room = (cfg.maxGalleryImages || 10) - A.gallery.length;
    if (files.length > room) App.toast(`最多還能加 ${room} 張，多的會略過`);
    for (const file of files.slice(0, room)) {
      const token = "uploading:" + Math.random();
      A.gallery.push(token);
      renderGallery();
      try {
        const url = await uploadImage(file, id, "img");
        A.gallery[A.gallery.indexOf(token)] = url;
      } catch (err) {
        A.gallery.splice(A.gallery.indexOf(token), 1);
        App.toast("❌ " + err.message, 5000);
        renderGallery();
        break;
      }
      renderGallery();
    }
  });

  // 儲存
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (A.gallery.some((u) => u.startsWith("uploading:"))) return App.toast("圖片還在上傳中，請稍候");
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
      volume: f.volume.value.trim(),
      categories: $$("#cat-checks input:checked").map((c) => c.value),
      price: Number(f.price.value) || 0,
      status: f.status.value,
      condition: Number(f.condition.value),
      location: f.location.value.trim(),
      cover: f.cover.value.trim(),
      images: A.gallery.slice(0, cfg.maxGalleryImages || 10),
      tags: f.tags.value.split(/[,，、]/).map((t) => t.trim()).filter(Boolean),
      description: f.description.value,
    };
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
  function renderPick() {
    const text = $("#pick-input").value;
    const ids = [...new Set((text.match(/[A-Za-z]{1,3}\d{2,6}/g) || []).map((s) => s.toUpperCase()))];
    const items = ids.map((id) => A.list.find((p) => p.id === id)).filter(Boolean);
    const unknown = ids.filter((id) => !A.list.some((p) => p.id === id));
    items.sort((a, b) => a.location.localeCompare(b.location, "zh-Hant", { numeric: true }));
    const total = items.reduce((s, p) => s + p.price, 0);
    if (!ids.length) return ($("#pick-result").innerHTML = "");
    $("#pick-result").innerHTML = `
      <table class="pick-table"><thead><tr><th><input type="checkbox" id="pick-all" checked aria-label="全選"></th><th>位置</th><th>編號</th><th>書名</th><th>狀態</th><th>價格</th></tr></thead>
      <tbody>${items
        .map(
          (p) => `<tr><td><input type="checkbox" class="pick-cb" value="${esc(p.id)}" checked></td>
          <td><span class="location">📍 ${esc(p.location || "—")}</span></td><td>${esc(p.id)}</td>
          <td>${esc(App.fullTitle(p))}</td><td>${App.statusBadge(p.status)}</td><td>${App.price(p.price)}</td></tr>`
        )
        .join("")}</tbody></table>
      <p class="small">共 ${items.length} 件，合計 <b>${App.price(total)}</b>${unknown.length ? `　<span class="err-txt">找不到：${unknown.map(esc).join("、")}</span>` : ""}</p>
      <div class="inline" style="flex-wrap:wrap">
        <button class="btn btn-sm" type="button" data-pick="reserved" style="background:var(--warn)">🟡 標記保留中</button>
        <button class="btn btn-sm" type="button" data-pick="sold" style="background:var(--sold)">⚪ 標記已售出</button>
        <button class="btn btn-sm btn-ghost" type="button" data-pick="available">🟢 改回可購買</button>
        <button class="btn btn-sm btn-soft" type="button" id="pick-copy">📋 複製給家人</button>
        <button class="btn btn-sm btn-soft" type="button" id="pick-print">🖨️ 列印揀貨單</button>
      </div>`;
  }
  const pickedIds = () => $$(".pick-cb:checked").map((c) => c.value);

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
        await bulkUpdate(ids.map((id) => ({ id, status: b.dataset.pick })));
        App.toast(`✅ 已將 ${ids.length} 件改為「${App.STATUS[b.dataset.pick].label}」`);
        refreshAll();
        renderPick();
      } catch (err) {
        App.toast("❌ " + err.message, 4000);
        b.disabled = false;
      }
    }
    if (e.target.id === "pick-copy") {
      const items = ids.map((id) => A.list.find((p) => p.id === id));
      const text = "📦 請幫我找這些書：\n" + items.map((p) => `□ ${p.location || "（無位置）"}　${p.id} ${App.fullTitle(p)}`).join("\n") + `\n共 ${items.length} 件`;
      App.toast((await App.copyText(text)) ? "✅ 已複製，可直接貼給家人" : "複製失敗");
    }
    if (e.target.id === "pick-print") {
      const items = ids.map((id) => A.list.find((p) => p.id === id));
      App.printList("揀貨單", items, null, true);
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
  <div class="stat"><div class="k">商品總數</div><div class="v">${L.length}</div></div>
  <div class="stat"><div class="k">🟢 可購買</div><div class="v">${av.length} <small>${App.price(sum(av))}</small></div></div>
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
