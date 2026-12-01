/**
 * favorites.js — 收藏清單頁
 * 收藏存在 LocalStorage（不需登入、永久保存、換頁不消失）
 */
(function () {
  "use strict";
  const { $ } = App;
  let all = [];

  /** 依收藏順序（最新收藏在前）取得商品 */
  const favProducts = () => App.fav.list().map((id) => all.find((p) => p.id === id)).filter(Boolean);

  function render() {
    const list = favProducts();
    $("#grid").innerHTML = list.map((p) => App.card(p)).join("");
    $("#empty").hidden = list.length > 0;
    $("#fav-count").textContent = list.length ? `${list.length} 件` : "";
    const buyable = list.filter((p) => p.status !== "sold" && !App.cart.has(p.id));
    $("#all-cart-btn").hidden = !buyable.length;
    $("#print-btn").hidden = $("#clear-btn").hidden = !list.length;
  }

  $("#all-cart-btn").addEventListener("click", () => {
    const buyable = favProducts().filter((p) => p.status !== "sold" && !App.cart.has(p.id));
    buyable.forEach((p) => App.cart.add(p.id, 1));
    App.toast(`🛒 已加入 ${buyable.length} 件商品`);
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
