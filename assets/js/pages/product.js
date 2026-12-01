/**
 * product.js — 商品詳細頁（product.html?id=A001）
 * 功能：多圖輪播（可滑動）、點圖放大、書況星等、Markdown 介紹、
 *       存放位置（給家人找書）、分享連結、同系列／同作者推薦
 */
(function () {
  "use strict";
  const { $, $$, esc, cfg } = App;

  let images = []; // 這個商品的所有圖片網址（封面 + 詳細圖）
  let current = 0; // 目前顯示第幾張

  /** 分享用網址：有設定 siteUrl 時用 /p/ID/（含正確分享預覽的靜態頁） */
  function shareUrl(p) {
    const base = (cfg.siteUrl || "").replace(/\/$/, "");
    if (base && !/example\.github\.io/.test(base)) return `${base}/p/${encodeURIComponent(p.id)}/`;
    return location.href;
  }

  function render(p, all) {
    images = [p.cover, ...p.images].filter(Boolean).filter((u, i, arr) => arr.indexOf(u) === i);
    const desc = (p.description || "").replace(/[#*>`_\-\[\]()!]/g, "").replace(/\s+/g, " ").slice(0, 110);
    const title = `${App.fullTitle(p)}｜${App.price(p.price)}｜${cfg.siteName}`;
    App.setMeta({
      title,
      description: `${p.author ? p.author + "・" : ""}${App.STATUS[p.status].label}・書況${cfg.conditions[p.condition]}。${desc}`,
      image: images[0] ? App.img(images[0], 1200) : "",
      url: shareUrl(p),
    });

    const fav = App.fav.has(p.id);
    const cats = p.categories.map((c) => `<a class="tag" href="./?cat=${encodeURIComponent(c)}">${esc(c)}</a>`).join("");
    const tags = p.tags.map((t) => `<a class="tag" href="./?q=${encodeURIComponent(t)}">#${esc(t)}</a>`).join("");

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

    const cartBtn = (cls = "") =>
      `<button class="btn btn-cart ${cls} ${App.cart.has(p.id) ? "in" : ""}" data-cart="${esc(p.id)}" type="button" ${p.status === "sold" ? "disabled" : ""}>
        ${p.status === "sold" ? "已售出" : App.cart.has(p.id) ? "✓ 已在購物車" : "🛒 加入購物車"}</button>`;

    // 同系列 / 同作者推薦
    const related = all
      .filter((x) => x.id !== p.id && x.status !== "sold" && ((p.series && x.series === p.series) || (p.author && x.author === p.author)))
      .slice(0, 10);

    $("#main").innerHTML = `
<nav class="breadcrumb" aria-label="麵包屑">
  <a href="./">首頁</a> ›
  ${p.categories[0] ? `<a href="./?cat=${encodeURIComponent(p.categories[0])}">${esc(p.categories[0])}</a> ›` : ""}
  <span>${esc(p.id)}</span>
</nav>

<div class="product">
  <section class="gallery" aria-label="商品圖片">
    <div class="slides-wrap">
      <div class="slides" id="slides">${slides}</div>
      ${images.length > 1 ? `<button class="g-nav g-prev" id="g-prev" type="button" aria-label="上一張">‹</button><button class="g-nav g-next" id="g-next" type="button" aria-label="下一張">›</button>` : ""}
      ${images.length > 1 ? `<span class="g-counter" id="g-counter">1 / ${images.length}</span>` : ""}
    </div>
    ${thumbs}
  </section>

  <section class="info">
    <div>${cats}</div>
    <h1>${esc(App.fullTitle(p))}</h1>
    <div class="author">
      ${p.author ? `作者：<a href="./?q=${encodeURIComponent(p.author)}">${esc(p.author)}</a>` : ""}
      ${p.series ? `　系列：<a href="./?q=${encodeURIComponent(p.series)}">${esc(p.series)}</a>` : ""}
    </div>

    <div class="price-box">
      <span class="price">${App.price(p.price)}</span>
      ${App.statusBadge(p.status)}
    </div>

    <dl class="spec">
      <dt>商品編號</dt><dd><b>${esc(p.id)}</b></dd>
      ${p.publisher ? `<dt>出版社</dt><dd>${esc(p.publisher)}</dd>` : ""}
      ${p.volume ? `<dt>集數</dt><dd>${esc(p.volume)}</dd>` : ""}
      <dt>分類</dt><dd>${esc(p.categories.join("、") || "未分類")}</dd>
      <dt>書況</dt><dd><span class="stars" aria-label="${p.condition} 顆星">${App.stars(p.condition)}</span> ${esc(cfg.conditions[p.condition] || "")}</dd>
      ${p.location ? `<dt>存放位置</dt><dd><span class="location" title="給家人找書用">📍 ${esc(p.location)}</span></dd>` : ""}
      ${p.updatedAt ? `<dt>更新時間</dt><dd class="muted">${esc(p.updatedAt)}</dd>` : ""}
    </dl>

    <div class="buy-actions">
      ${cartBtn()}
      <button class="btn btn-ghost fav-toggle ${fav ? "on" : ""}" data-fav="${esc(p.id)}" type="button" aria-pressed="${fav}">${fav ? "❤️ 已收藏" : "🤍 收藏"}</button>
    </div>
    ${p.status === "reserved" ? `<p class="warn-box" style="margin-top:10px">🟡 此商品目前有人保留中，仍可加入購物車登記候補。</p>` : ""}
    ${p.status === "sold" ? `<p class="muted small" style="margin-top:10px">此商品已售出，可以收藏等待同款再上架，或看看下方的同系列商品。</p>` : ""}

    <div class="share-row">
      <button class="btn btn-soft btn-sm" id="copy-link" type="button">🔗 複製分享連結</button>
      <a class="btn btn-soft btn-sm" target="_blank" rel="noopener"
         href="https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(shareUrl(p))}">LINE 分享</a>
      <a class="btn btn-soft btn-sm" target="_blank" rel="noopener"
         href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl(p))}">Facebook</a>
    </div>

    ${p.description ? `<div class="panel" style="margin-top:18px"><h2>商品介紹</h2><div class="md">${App.markdown(p.description)}</div></div>` : ""}
    ${tags ? `<div style="margin-top:14px">${tags}</div>` : ""}
  </section>
</div>

${related.length ? `
<section>
  <div class="section-title"><h2>同系列・同作者</h2></div>
  <div class="h-scroll">${related.map((x) => App.card(x)).join("")}</div>
</section>` : ""}
`;

    // 手機版固定購買列
    const sb = $("#sticky-buy");
    sb.hidden = false;
    sb.innerHTML = `<span class="price">${App.price(p.price)}</span>${App.statusBadge(p.status)}${cartBtn("btn-sm")}`;
    const buyBox = $(".buy-actions");
    new IntersectionObserver(([e]) => sb.classList.toggle("show", !e.isIntersecting && e.boundingClientRect.top < 0)).observe(buyBox);

    $("#copy-link").addEventListener("click", async () => {
      const ok = await App.copyText(`${App.fullTitle(p)} ${App.price(p.price)}\n${shareUrl(p)}`);
      App.toast(ok ? "✅ 已複製連結" : "複製失敗，請手動複製網址");
    });

    bindGallery();
  }

  /* ---------- 輪播 ---------- */
  function bindGallery() {
    const slides = $("#slides");
    if (!slides) return;
    const go = (i) => {
      i = (i + images.length) % images.length;
      slides.scrollTo({ left: slides.clientWidth * i, behavior: "smooth" });
    };
    // 依捲動位置更新目前張數（支援手指滑動）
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
    if ($("#g-prev")) $("#g-prev").addEventListener("click", () => go(current - 1));
    if ($("#g-next")) $("#g-next").addEventListener("click", () => go(current + 1));
    if ($("#thumbs")) $("#thumbs").addEventListener("click", (e) => {
      const b = e.target.closest("[data-i]");
      if (b) go(+b.dataset.i);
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
    lbImg.src = App.img(images[lbIndex], 2000);
    lbImg.referrerPolicy = "no-referrer";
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
  lbImg.addEventListener("click", () => lbImg.classList.toggle("zoomed")); // 點一下放大 2 倍
  lb.addEventListener("click", (e) => { if (e.target === lb) closeLightbox(); });
  document.addEventListener("keydown", (e) => {
    if (!lb.classList.contains("open")) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") showLb(lbIndex - 1);
    if (e.key === "ArrowRight") showLb(lbIndex + 1);
  });
  // 手機左右滑動切換
  let touchX = null;
  lb.addEventListener("touchstart", (e) => { if (e.touches.length === 1) touchX = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener("touchend", (e) => {
    if (touchX == null || lbImg.classList.contains("zoomed")) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 50) showLb(lbIndex + (dx < 0 ? 1 : -1));
    touchX = null;
  });

  /* ---------- 啟動 ---------- */
  async function init() {
    const id = App.param("id");
    try {
      const all = await App.loadProducts({
        onUpdate: (list) => {
          const p = list.find((x) => x.id === id);
          if (p) render(p, list);
        },
      });
      const p = all.find((x) => x.id === id);
      if (!p) {
        $("#main").innerHTML = `<div class="empty"><div class="big">🔍</div><p>找不到商品「${esc(id || "")}」，可能已下架。</p><a class="btn" href="./">回首頁逛逛</a></div>`;
        document.title = "找不到商品｜" + cfg.siteName;
        return;
      }
      render(p, all);
    } catch (e) {
      console.error(e);
      $("#main").innerHTML = `<div class="empty"><div class="big">⚠️</div><p>資料載入失敗，請重新整理。</p></div>`;
    }
  }
  init();
})();
