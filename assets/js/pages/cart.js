/**
 * cart.js — 購物車頁
 *  - 購物車只存在買家瀏覽器（LocalStorage），不扣庫存、不改商品狀態
 *  - 可自由增減數量，顯示小計與總金額
 *  - 「送出」= 產生購買清單文字 → 複製 或 開啟 LINE 傳給賣家
 */
(function () {
  "use strict";
  const { $, esc, cfg } = App;
  let all = [];
  const NOTE_KEY = "bookstore.cart.note";

  /** 依購物車內容取得商品清單（找不到的商品標記為已下架） */
  function items() {
    const cart = App.cart.get();
    return Object.entries(cart).map(([id, qty]) => ({
      id,
      qty,
      p: App.resolveKey(all, id), // "A013-3" 這種是規格選項，會換成選項的價格／庫存／圖片
    }));
  }

  /** 產生要傳給賣家的文字 */
  function buildMessage(list) {
    const valid = list.filter((x) => x.p);
    const total = valid.reduce((s, x) => s + x.p.price * x.qty, 0);
    const lines = valid.map((x) => {
      let line = `${x.p.id} ${App.fullTitle(x.p)}`;
      if (x.qty > 1) line += ` x${x.qty}`;
      if (x.p.status === "reserved") line += "（候補）";
      if (x.p.status === "sold") line += "（已售出）";
      return line;
    });
    let msg = `我想購買以下商品：\n${lines.join("\n")}\n總金額：\nNT$${total}`;
    const note = ($("#note") && $("#note").value.trim()) || "";
    if (note) msg += `\n\n備註：\n${note}`;
    return msg;
  }

  /** 開啟 LINE：有官方帳號 ID 就直接傳給官方帳號，否則讓買家選擇聊天對象 */
  function lineUrl(text) {
    if (cfg.lineOfficialId) {
      return `https://line.me/R/oaMessage/${encodeURIComponent(cfg.lineOfficialId)}/?${encodeURIComponent(text)}`;
    }
    return `https://line.me/R/msg/text/?${encodeURIComponent(text)}`;
  }

  function render() {
    const list = items();
    const root = $("#cart-root");
    $("#clear-btn").hidden = $("#print-btn").hidden = !list.length;

    if (!list.length) {
      root.innerHTML = `<div class="empty panel">
        <div class="big">🛒</div>
        <p>購物車是空的</p>
        <a class="btn" href="./">去逛逛</a>
        ${App.fav.list().length ? `<a class="btn btn-ghost" href="favorites.html" style="margin-left:6px">從收藏挑選</a>` : ""}
      </div>`;
      return;
    }

    // 庫存變少時，自動把數量降到庫存上限
    const over = list.filter((x) => x.p && x.p.stock > 0 && x.qty > x.p.stock);
    if (over.length) {
      over.forEach((x) => App.cart.set(x.id, x.p.stock, x.p.stock)); // 會觸發 store:change 重畫
      App.toast(`部分商品庫存不足，已調整為最多可購買數量`, 3000);
      return;
    }

    const valid = list.filter((x) => x.p);
    const total = valid.reduce((s, x) => s + x.p.price * x.qty, 0);
    const count = valid.reduce((s, x) => s + x.qty, 0);
    const reserved = valid.filter((x) => x.p.status === "reserved");
    const sold = valid.filter((x) => x.p.status === "sold");
    const missing = list.filter((x) => !x.p);

    const rows = list
      .map(({ id, qty, p }) => {
        if (!p) {
          return `<div class="cart-item"><div class="thumb"></div><div>
            <div class="name">${esc(id)}（商品已下架）</div>
            <button class="remove-btn" data-remove="${esc(id)}" type="button">移除</button></div></div>`;
        }
        return `<div class="cart-item" data-id="${esc(id)}">
          <a class="thumb" href="product.html?id=${encodeURIComponent(id)}">${App.coverHTML(p, 200)}</a>
          <div>
            <a class="name" href="product.html?id=${encodeURIComponent(id)}">${esc(App.fullTitle(p))}</a>
            <div class="sub">${esc(p.id)}・${esc(p.author)}　${App.statusBadge(p.status)}</div>
            <div class="sub">單價 ${App.price(p.price)}　${p.stock > 1 ? `庫存 ${p.stock}` : "僅此一件"}</div>
            <div class="row">
              <div class="qty" aria-label="數量">
                <button type="button" data-step="-1" data-id="${esc(id)}" aria-label="減少">−</button>
                <input type="number" inputmode="numeric" min="1" max="${Math.max(1, p.stock)}" value="${qty}" data-qty="${esc(id)}" aria-label="數量">
                <button type="button" data-step="1" data-id="${esc(id)}" aria-label="增加" ${qty >= p.stock ? "disabled" : ""}>＋</button>
              </div>
              <span>小計 <b class="line-total">${App.price(p.price * qty)}</b></span>
            </div>
            <button class="remove-btn" data-remove="${esc(id)}" type="button">移除</button>
          </div>
        </div>`;
      })
      .join("");

    const notice = cfg.orderNotice ? `<div class="notice">${esc(cfg.orderNotice)}</div>` : "";
    const savedNote = App.ls.get(NOTE_KEY, "");

    root.innerHTML = `
<div class="cart-layout">
  <section class="panel">
    ${reserved.length ? `<div class="warn-box">🟡 有 ${reserved.length} 件商品目前保留中，送出後會列為「候補」。</div>` : ""}
    ${sold.length ? `<div class="warn-box">⚪ 有 ${sold.length} 件商品已售出，建議移除。</div>` : ""}
    ${missing.length ? `<div class="warn-box">有 ${missing.length} 件商品已下架。</div>` : ""}
    ${rows}
  </section>

  <aside class="panel summary stack">
    <div class="total"><span>共 ${count} 件</span><span>總金額 <b>${App.price(total)}</b></span></div>
    <p class="muted small" style="margin:0">※ 加入購物車不會保留商品，以賣家回覆確認為準。</p>

    <label class="field"><span>備註（選填：取貨方式、門市、其他需求）</span>
      <textarea class="input" id="note" rows="3" placeholder="例：7-11 賣貨便、台北取貨…" style="min-height:76px">${esc(savedNote)}</textarea>
    </label>

    <label class="field"><span>購買清單預覽</span>
      <textarea class="message-preview" id="msg" readonly></textarea>
    </label>

    <button class="btn btn-block" id="copy-btn" type="button">📋 複製文字</button>
    <a class="btn btn-line btn-block" id="line-btn" href="#" target="_blank" rel="noopener">💬 開啟 LINE 傳送</a>
    ${cfg.lineAddFriendUrl ? `<a class="btn btn-ghost btn-block" href="${esc(cfg.lineAddFriendUrl)}" target="_blank" rel="noopener">➕ 先加賣家 LINE 好友</a>` : ""}
    ${notice}
  </aside>
</div>`;

    refreshMessage();
    $("#note").addEventListener("input", () => { App.ls.set(NOTE_KEY, $("#note").value); refreshMessage(); });
    $("#copy-btn").addEventListener("click", async () => {
      const ok = await App.copyText(buildMessage(items()));
      App.toast(ok ? "✅ 已複製，貼到 LINE / IG / Dcard 私訊給賣家即可" : "複製失敗，請長按預覽文字手動複製", 3000);
    });
  }

  function refreshMessage() {
    const msg = buildMessage(items());
    $("#msg").value = msg;
    $("#line-btn").href = lineUrl(msg);
  }

  /* ---------- 事件（事件代理，重畫後依然有效） ---------- */
  document.addEventListener("click", (e) => {
    const step = e.target.closest("[data-step]");
    if (step) {
      const id = step.dataset.id;
      const cur = App.cart.get()[id] || 0;
      const next = cur + Number(step.dataset.step);
      const max = stockOf(id);
      if (next < 1) {
        if (confirm("要把這件商品從購物車移除嗎？")) App.cart.remove(id);
      } else if (next > max) {
        App.toast(`庫存只有 ${max} 件`);
      } else App.cart.set(id, next, max);
      return;
    }
    const rm = e.target.closest("[data-remove]");
    if (rm) App.cart.remove(rm.dataset.remove);
  });
  document.addEventListener("change", (e) => {
    const input = e.target.closest("[data-qty]");
    if (input) {
      const max = stockOf(input.dataset.qty);
      const want = Math.max(1, parseInt(input.value, 10) || 1);
      if (want > max) App.toast(`庫存只有 ${max} 件`);
      App.cart.set(input.dataset.qty, Math.min(want, max), max);
    }
  });

  /** 商品庫存（找不到商品時不限制） */
  function stockOf(id) {
    const p = App.resolveKey(all, id);
    return p ? Math.max(1, p.stock) : 99;
  }
  document.addEventListener("store:change", render);

  $("#clear-btn").addEventListener("click", () => {
    if (confirm("確定要清空購物車嗎？")) App.cart.clear();
  });
  $("#print-btn").addEventListener("click", () => {
    const list = items().filter((x) => x.p);
    App.printList("購物清單", list.map((x) => x.p), Object.fromEntries(list.map((x) => [x.id, x.qty])));
  });

  async function init() {
    try {
      all = await App.loadProducts({ onUpdate: (l) => { all = l; render(); } });
    } catch (e) {
      console.error(e);
    }
    render();
  }
  init();
})();
