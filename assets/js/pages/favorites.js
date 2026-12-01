/**
 * favorites.js — 收藏清單頁
 * 收藏存在 LocalStorage（不需登入、永久保存、換頁不消失）
 */
(function () {
  "use strict";
  const { $ } = App;
  let all = [];

  /** 依收藏順序（最新收藏在前）取得商品 */
  //（收藏的是系列就顯示系列卡片；單集若後來被併入系列，也會顯示該系列）
  const favProducts = () => {
    const ents = App.entries(all);
    const found = App.fav
      .list()
      .map((id) => ents.find((e) => e.id === id))
      .filter(Boolean);
    return [...new Set(found)];
  };

  function render() {
    const list = favProducts();
    $("#grid").innerHTML = list.map((p) => App.card(p)).join("");
    $("#empty").hidden = list.length > 0;
    $("#fav-count").textContent = list.length ? `${list.length} 件` : "";
    const buyable = list.filter((p) => !p.options.length && p.status !== "sold" && !App.cart.has(p.id));
    $("#all-cart-btn").hidden = !buyable.length;
    $("#print-btn").hidden = $("#clear-btn").hidden = !list.length;
  }

  $("#all-cart-btn").addEventListener("click", () => {
    // 系列需要到商品頁選集數，這裡只加入單一商品
    // 有規格的商品需要到商品頁選選項，這裡只加入一般商品
    const buyable = favProducts().filter((p) => !p.options.length && p.status !== "sold" && !App.cart.has(p.id));
    buyable.forEach((p) => App.cart.add(p.id, 1, p.stock));
    const withOpts = favProducts().filter((p) => p.options.length).length;
    App.toast(`🛒 已加入 ${buyable.length} 件商品` + (withOpts ? `（有規格的商品請進商品頁選擇）` : ""), 3000);
  });
  $("#print-btn").addEventListener("click", () => App.printList("我的收藏", favProducts()));
  $("#clear-btn").addEventListener("click", () => {
    if (confirm("確定要清空所有收藏嗎？")) App.fav.clear();
  });
  document.addEventListener("store:change", render);

  (async () => {
    try {
      all = await App.loadProducts({ onUpdate: (l) => { all = l; render(); } });
    } catch (e) {
      console.error(e);
    }
    render();
  })();
})();
