/**
 * product.js — 商品詳細頁（product.html?id=A001）
 *
 * 兩種顯示方式：
 *  1. 一般商品：單一價格、單一庫存
 *  2. 有「規格」的商品（像蝦皮）：例如「沉月之鑰」分第一部／第二部，每一集是一個選項，
 *     各自有價格、庫存、預覽圖；庫存 0 的選項會變灰無法選。
 *     買家勾選想要的選項 → 一次加入購物車。
 *     網址 product.html?id=A013-3 會打開 A013 並預先勾選第 3 個選項。
 *
 * ※ 存放位置只在後台顯示，買家看不到。
 */
(function () {
  "use strict";
  const { $, $$, esc, cfg } = App;

  let images = [];         // 輪播圖片網址
  let current = 0;         // 目前顯示第幾張
  let galleryGo = () => {}; // 切換輪播到第 i 張

  /** 分享用網址：有設定 siteUrl 時用 /p/ID/（含正確分享預覽的靜態頁） */
  function shareUrl(id) {
    const base = (cfg.siteUrl || "").replace(/\/$/, "");
    if (base && !/example\.github\.io/.test(base)) return `${base}/p/${encodeURIComponent(id)}/`;
    return location.href;
  }

  const uniq = (arr) => arr.filter(Boolean).filter((u, i, a) => a.indexOf(u) === i);

  /* ---------- 共用片段 ---------- */
  function galleryHTML(p) {
    const slides = images.length
      ? images
          .map(
            (u, i) =>
              `<div class="slide" data-i="${i}"><img src="${esc(App.img(u, 1000))}" alt="${esc(p.title)} 圖片 ${i + 1}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} referrerpolicy="no-referrer" onerror="__imgErr(this)"></div>`
          )
          .join("")
      : `<div class="slide">${App.coverPlaceholder(p)}</div>`;
    const thumbs =
      images.length > 1
        ? `<div class="thumbs" id="thumbs">${images
            .map((u, i) => `<button type="button" data-i="${i}" class="${i ? "" : "on"}" aria-label="第 ${i + 1} 張"><img src="${esc(App.img(u, 160))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="__imgErr(this)"></button>`)
            .join("")}</div>`
        : "";
    return `
  <section class="gallery" aria-label="商品圖片">
    <div class="slides-wrap">
      <div class="slides" id="slides">${slides}</div>
      ${images.length > 1 ? `<button class="g-nav g-prev" id="g-prev" type="button" aria-label="上一張">‹</button><button class="g-nav g-next" id="g-next" type="button" aria-label="下一張">›</button><span class="g-counter" id="g-counter">1 / ${images.length}</span>` : ""}
    </div>
    ${thumbs}
  </section>`;
  }

  const shareRow = (id) => `
    <div class="share-row">
      <button class="btn btn-soft btn-sm" id="copy-link" type="button">🔗 複製分享連結</button>
      <a class="btn btn-soft btn-sm" target="_blank" rel="noopener" href="https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(shareUrl(id))}">LINE 分享</a>
      <a class="btn btn-soft btn-sm" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl(id))}">Facebook</a>
    </div>`;

  function relatedHTML(all, p) {
    const related = all
      .filter((x) => x.id !== p.id && x.status !== "sold" && ((p.series && x.series === p.series) || (p.author && x.author === p.author)))
      .slice(0, 10);
    return related.length
      ? `<section><div class="section-title"><h2>同系列・同作者</h2></div><div class="h-scroll">${related.map((x) => App.card(x)).join("")}</div></section>`
      : "";
  }

  /** 頁面上半部（麵包屑、圖片、標題、價格、規格表）— 兩種商品共用 */
  function headHTML(p, specExtra) {
    const cats = p.categories.map((c) => `<a class="tag" href="./?cat=${encodeURIComponent(c)}">${esc(c)}</a>`).join("");
    return `
<nav class="breadcrumb" aria-label="麵包屑">
  <a href="./">首頁</a> ›
  ${p.categories[0] ? `<a href="./?cat=${encodeURIComponent(p.categories[0])}">${esc(p.categories[0])}</a> ›` : ""}
  <span>${esc(p.id)}</span>
</nav>
<div class="product">
  ${galleryHTML(p)}
  <section class="info">
    <div>${cats}</div>
    <h1>${esc(App.fullTitle(p))}</h1>
    <div class="author">
      ${p.author ? `作者：<a href="./?q=${encodeURIComponent(p.author)}">${esc(p.author)}</a>` : ""}
      ${p.series ? `　系列：<a href="./?q=${encodeURIComponent(p.series)}">${esc(p.series)}</a>` : ""}
    </div>
    <div class="price-box">
      <span class="price" id="price-main">${p.priceMax > p.price ? `${App.price(p.price)} ～ ${App.price(p.priceMax)}` : App.price(p.price)}</span>
      ${App.statusBadge(p.status)}
      <span class="stock-txt" id="stock-main">${p.status !== "sold" && (p.stock > 1 || p.options.length) ? `庫存 ${p.stock}` : ""}</span>
    </div>
    <dl class="spec">
      <dt>商品編號</dt><dd><b>${esc(p.id)}</b></dd>
      ${p.publisher ? `<dt>出版社</dt><dd>${esc(p.publisher)}</dd>` : ""}
      ${p.volume ? `<dt>集數</dt><dd>${esc(p.volume)}</dd>` : ""}
      <dt>分類</dt><dd>${esc(p.categories.join("、") || "未分類")}</dd>
      ${specExtra}
      ${p.updatedAt ? `<dt>更新時間</dt><dd class="muted">${esc(p.updatedAt)}</dd>` : ""}
    </dl>`;
  }

  function tailHTML(p, all) {
    const tags = p.tags.map((t) => `<a class="tag" href="./?q=${encodeURIComponent(t)}">#${esc(t)}</a>`).join("");
    return `
    ${shareRow(p.id)}
    ${p.description ? `<div class="panel" style="margin-top:18px"><h2>商品介紹</h2><div class="md">${App.markdown(p.description)}</div></div>` : ""}
    ${tags ? `<div style="margin-top:14px">${tags}</div>` : ""}
  </section>
</div>
${relatedHTML(all, p)}`;
  }

  function setMeta(p) {
    const desc = (p.description || "").replace(/[#*>`_\-\[\]()!]/g, "").replace(/\s+/g, " ").slice(0, 100);
    App.setMeta({
      title: `${App.fullTitle(p)}｜${App.priceText(p)}｜${cfg.siteName}`,
      description: `${p.author ? p.author + "・" : ""}${App.STATUS[p.status].label}${p.options.length ? `・${p.options.length} 個選項可單買` : `・書況${cfg.conditions[p.condition]}`}。${desc}`,
      image: images[0] ? App.img(images[0], 1200) : "",
      url: shareUrl(p.id),
    });
  }

  const conditionRow = (n) =>
    `<dt>書況</dt><dd><span class="stars" aria-label="${n} 顆星">${App.stars(n)}</span> ${esc(cfg.conditions[n] || "")}</dd>`;

  /* ===================================================================
   * 一般商品
   * ================================================================= */
  function renderSingle(p, all) {
    images = uniq([p.cover, ...p.images]);
    setMeta(p);
    const fav = App.fav.has(p.id);
    const cartBtn = (cls = "") =>
      `<button class="btn btn-cart ${cls} ${App.cart.has(p.id) ? "in" : ""}" data-cart="${esc(p.id)}" type="button" ${p.status === "sold" ? "disabled" : ""}>
        ${p.status === "sold" ? "已售出" : App.cart.has(p.id) ? "✓ 已在購物車" : "🛒 加入購物車"}</button>`;

    $("#main").innerHTML =
      headHTML(p, conditionRow(p.condition)) +
      `
    <div class="buy-actions">
      ${cartBtn()}
      <button class="btn btn-ghost fav-toggle ${fav ? "on" : ""}" data-fav="${esc(p.id)}" type="button" aria-pressed="${fav}">${fav ? "❤️ 已收藏" : "🤍 收藏"}</button>
    </div>
    ${p.status === "reserved" ? `<p class="warn-box" style="margin-top:10px">🟡 此商品目前有人保留中，仍可加入購物車登記候補。</p>` : ""}
    ${p.status === "sold" ? `<p class="muted small" style="margin-top:10px">此商品已售出，可以收藏等待同款再上架，或看看下方的同系列商品。</p>` : ""}` +
      tailHTML(p, all);

    const sb = $("#sticky-buy");
    sb.hidden = false;
    sb.innerHTML = `<span class="price">${App.price(p.price)}</span>${App.statusBadge(p.status)}${cartBtn("btn-sm")}`;
    watchSticky($(".buy-actions"));
    bindCopy(`${App.fullTitle(p)} ${App.price(p.price)}`, p.id);
    bindGallery();
  }

  /* ===================================================================
   * 有規格的商品（選項：獨立價格／庫存／預覽圖）
   * ================================================================= */
  function renderVariants(p, all, preKey) {
    // 輪播：封面 → 詳細圖 → 各選項的預覽圖
    images = uniq([p.cover, ...p.images, ...p.options.map((o) => o.img)]);
    setMeta(p);
    const fav = App.fav.has(p.id);
    const label = p.variants.label || "規格";
    const groups = p.variants.groups.map((g) => ({ name: g.name, options: p.options.filter((o) => o.part === g.name) }));

    const chip = (o) => {
      const soldOut = o.stock <= 0;
      const inCart = App.cart.has(o.key);
      const thumb = o.img || p.cover; // 沒有預覽圖 → 顯示封面
      const note = soldOut ? "已售完" : inCart ? "✓ 已在購物車" : o.stock > 1 ? `庫存 ${o.stock}` : "剩 1 件";
      return `<label class="vol-chip ${soldOut ? "sold" : ""} ${inCart ? "incart" : ""}" data-key="${esc(o.key)}">
        <input type="checkbox" value="${esc(o.key)}" ${soldOut || inCart ? "disabled" : ""} ${preKey === o.key && !soldOut && !inCart ? "checked" : ""}>
        <span class="vthumb">${thumb ? `<img src="${esc(App.img(thumb, 200))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="__imgErr(this)">` : App.coverPlaceholder(p)}</span>
        <span class="v">${esc(o.name)}</span>
        <span class="p">${App.price(o.price)}</span>
        <span class="c">${App.stars(o.condition)}</span>
        <small>${note}</small>
      </label>`;
    };

    $("#main").innerHTML =
      headHTML(p, "") +
      `
    <div class="vol-picker" id="volumes">
      <div class="vol-head">
        <b>📖 選擇${esc(label)}（可複選）</b>
        <button class="btn btn-soft btn-sm" type="button" id="vol-all">全選有庫存</button>
        <button class="btn btn-ghost btn-sm" type="button" id="vol-clear">清除</button>
      </div>
      ${groups
        .map((g) => `<div class="vol-part">${g.name ? `<h4>${esc(g.name)}</h4>` : ""}<div class="vol-grid">${g.options.map(chip).join("")}</div></div>`)
        .join("")}
      <div class="vol-preview" id="vol-preview"></div>
      <div class="vol-summary">
        <span class="sel" id="vol-sel">尚未選擇</span>
        <button class="btn" type="button" id="vol-add" disabled>🛒 加入購物車</button>
      </div>
    </div>
    ${p.status === "reserved" ? `<p class="warn-box">🟡 此商品目前有人保留中，仍可加入購物車登記候補。</p>` : ""}
    ${p.status === "sold" ? `<p class="muted small">此商品已全部售出，可以收藏等待再上架。</p>` : ""}
    <div class="buy-actions">
      <button class="btn btn-ghost fav-toggle ${fav ? "on" : ""}" data-fav="${esc(p.id)}" type="button" aria-pressed="${fav}">${fav ? "❤️ 已收藏" : "🤍 收藏"}</button>
    </div>` +
      tailHTML(p, all);

    const picker = $("#volumes");
    const optOf = (key) => p.options.find((o) => o.key === key);
    const checked = () => $$("input:checked", picker).map((c) => optOf(c.value));

    /** 顯示選項預覽：主圖切到該選項的預覽圖（沒有就顯示封面），下方顯示選項資訊 */
    const preview = (o) => {
      const idx = images.indexOf(o.img || p.cover);
      galleryGo(idx < 0 ? 0 : idx);
      $("#vol-preview").innerHTML = `
        <span class="vthumb">${o.img || p.cover ? `<img src="${esc(App.img(o.img || p.cover, 300))}" alt="" referrerpolicy="no-referrer" onerror="__imgErr(this)">` : App.coverPlaceholder(p)}</span>
        <div><b>${esc([o.part, o.name].filter(Boolean).join(" "))}</b>
          <div class="p">${App.price(o.price)}</div>
          <div class="small"><span class="stars">${App.stars(o.condition)}</span> ${esc(cfg.conditions[o.condition] || "")}</div>
          <div class="small muted">${o.stock > 0 ? `庫存 ${o.stock}` : "已售完"}${o.img ? "" : "・此選項使用封面圖"}</div>
        </div>`;
    };

    const updateSel = () => {
      const sel = checked();
      const sum = sel.reduce((s, o) => s + o.price, 0);
      $("#vol-sel").innerHTML = sel.length ? `已選 ${sel.length} 個，合計 <b>${App.price(sum)}</b>` : "尚未選擇";
      $("#vol-add").disabled = !sel.length;
      const sbBtn = $("#sb-add");
      if (sbBtn) sbBtn.textContent = sel.length ? `🛒 加入 ${sel.length} 個` : `📖 選擇${label}`;
    };

    picker.addEventListener("change", (e) => {
      const o = e.target.value && optOf(e.target.value);
      if (o) preview(o);
      updateSel();
    });
    // 桌機：滑鼠移到選項上就預覽（包含已售完的選項）
    picker.addEventListener("mouseover", (e) => {
      const chipEl = e.target.closest(".vol-chip");
      if (chipEl && chipEl.dataset.key !== picker._hover) {
        picker._hover = chipEl.dataset.key;
        preview(optOf(chipEl.dataset.key));
      }
    });
    // 手機：點已售完／已在購物車的選項也能看預覽
    picker.addEventListener("click", (e) => {
      const chipEl = e.target.closest(".vol-chip.sold, .vol-chip.incart");
      if (chipEl) preview(optOf(chipEl.dataset.key));
    });

    $("#vol-all").addEventListener("click", () => {
      $$("input", picker).forEach((c) => { if (!c.disabled) c.checked = true; });
      updateSel();
    });
    $("#vol-clear").addEventListener("click", () => {
      $$("input", picker).forEach((c) => (c.checked = false));
      updateSel();
    });

    const addSelected = () => {
      const sel = checked();
      if (!sel.length) return picker.scrollIntoView({ behavior: "smooth" });
      sel.forEach((o) => App.cart.add(o.key, 1, o.stock));
      App.toast(`🛒 已加入 ${sel.length} 個${p.status === "reserved" ? "（候補）" : ""}`);
      renderVariants(p, all, null); // 重畫：已加入的選項標示「已在購物車」
    };
    $("#vol-add").addEventListener("click", addSelected);

    const sb = $("#sticky-buy");
    sb.hidden = false;
    sb.innerHTML = `<span class="price">${App.priceText(p)}</span><button class="btn btn-sm" id="sb-add" type="button" ${p.status === "sold" ? "disabled" : ""}>📖 選擇${esc(label)}</button>`;
    $("#sb-add").addEventListener("click", addSelected);
    watchSticky(picker);

    bindCopy(`${p.title}（${p.options.filter((o) => o.stock > 0).length} 個可選）`, p.id);
    bindGallery();
    updateSel();
    const pre = preKey && optOf(preKey);
    if (pre) preview(pre);
    if (location.hash === "#volumes" || pre) setTimeout(() => picker.scrollIntoView({ behavior: "smooth" }), 200);
  }

  /* ---------- 小工具 ---------- */
  let stickyObs;
  function watchSticky(target) {
    if (stickyObs) stickyObs.disconnect();
    const sb = $("#sticky-buy");
    stickyObs = new IntersectionObserver(([e]) => sb.classList.toggle("show", !e.isIntersecting && e.boundingClientRect.top < 0));
    stickyObs.observe(target);
  }

  function bindCopy(text, id) {
    $("#copy-link").addEventListener("click", async () => {
      const ok = await App.copyText(`${text}\n${shareUrl(id)}`);
      App.toast(ok ? "✅ 已複製連結" : "複製失敗，請手動複製網址");
    });
  }

  /* ---------- 輪播 ---------- */
  function bindGallery() {
    current = 0;
    const slides = $("#slides");
    if (!slides) return;
    galleryGo = (i) => {
      if (!images.length) return;
      i = (i + images.length) % images.length;
      slides.scrollTo({ left: slides.clientWidth * i, behavior: "smooth" });
    };
    slides.addEventListener(
      "scroll",
      App.debounce(() => {
        current = Math.round(slides.scrollLeft / slides.clientWidth);
        if ($("#g-counter")) $("#g-counter").textContent = `${current + 1} / ${images.length}`;
        $$("#thumbs button").forEach((b, i) => b.classList.toggle("on", i === current));
        const on = $("#thumbs button.on");
        if (on) on.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      }, 60),
      { passive: true }
    );
    if ($("#g-prev")) $("#g-prev").addEventListener("click", () => galleryGo(current - 1));
    if ($("#g-next")) $("#g-next").addEventListener("click", () => galleryGo(current + 1));
    if ($("#thumbs"))
      $("#thumbs").addEventListener("click", (e) => {
        const b = e.target.closest("[data-i]");
        if (b) galleryGo(+b.dataset.i);
      });
    slides.addEventListener("click", (e) => {
      const s = e.target.closest(".slide[data-i]");
      if (s) openLightbox(+s.dataset.i);
    });
  }

  /* ---------- 燈箱（點圖放大） ---------- */
  const lb = $("#lightbox");
  const lbImg = $("#lb-img");
  let lbIndex = 0;
  function showLb(i) {
    lbIndex = (i + images.length) % images.length;
    lbImg.classList.remove("zoomed");
    lbImg.referrerPolicy = "no-referrer";
    lbImg.src = App.img(images[lbIndex], 2000);
    $("#lb-count").textContent = `${lbIndex + 1} / ${images.length}`;
    $("#lb-prev").hidden = $("#lb-next").hidden = images.length < 2;
  }
  function openLightbox(i) {
    showLb(i);
    lb.classList.add("open");
    document.body.style.overflow = "hidden";
  }
  function closeLightbox() {
    lb.classList.remove("open");
    document.body.style.overflow = "";
  }
  $("#lb-close").addEventListener("click", closeLightbox);
  $("#lb-prev").addEventListener("click", () => showLb(lbIndex - 1));
  $("#lb-next").addEventListener("click", () => showLb(lbIndex + 1));
  lbImg.addEventListener("click", () => lbImg.classList.toggle("zoomed"));
  lb.addEventListener("click", (e) => { if (e.target === lb) closeLightbox(); });
  document.addEventListener("keydown", (e) => {
    if (!lb.classList.contains("open")) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") showLb(lbIndex - 1);
    if (e.key === "ArrowRight") showLb(lbIndex + 1);
  });
  let touchX = null;
  lb.addEventListener("touchstart", (e) => { if (e.touches.length === 1) touchX = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener("touchend", (e) => {
    if (touchX == null || lbImg.classList.contains("zoomed")) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 50) showLb(lbIndex + (dx < 0 ? 1 : -1));
    touchX = null;
  });

  /* ---------- 啟動 ---------- */
  function show(all, id) {
    let p = all.find((x) => x.id === id);
    let preKey = null;
    if (!p && id && id.includes("-")) {
      // A013-3 → 打開 A013 並預選第 3 個選項
      p = all.find((x) => x.id === id.slice(0, id.lastIndexOf("-")));
      preKey = id;
    }
    if (!p) return false;
    if (p.options.length) renderVariants(p, all, preKey);
    else renderSingle(p, all);
    return true;
  }

  async function init() {
    const id = App.param("id");
    try {
      const all = await App.loadProducts({ onUpdate: (list) => show(list, id) });
      if (!show(all, id)) {
        $("#main").innerHTML = `<div class="empty"><div class="big">🔍</div><p>找不到商品「${esc(id || "")}」，可能已下架。</p><a class="btn" href="./">回首頁逛逛</a></div>`;
        document.title = "找不到商品｜" + cfg.siteName;
      }
    } catch (e) {
      console.error(e);
      $("#main").innerHTML = `<div class="empty"><div class="big">⚠️</div><p>資料載入失敗，請重新整理。</p></div>`;
    }
  }
  init();
})();
