/**
 * =====================================================================
 *  網站設定檔 config.js
 *  ---------------------------------------------------------------
 *  👉 這是「唯一」需要你手動修改的前端檔案。
 *     改完存檔、推上 GitHub，網站就會更新。
 * =====================================================================
 */
window.SITE_CONFIG = {
  /* ---------- 基本資訊 ---------- */

  // 網站名稱（會顯示在頁首、瀏覽器分頁、分享預覽）
  siteName: "回血回血",

  // 一句話介紹（SEO description / 分享預覽的說明文字）
  siteDescription: "挑好後加入購物車，一鍵用 LINE 傳送購買清單。書有輕小說、BL、簡中原耽等。超級多坑囤積癖，所以還有一些3D耗材、美甲貓眼膠、滴膠、火漆之類的，沒意外的話會陸續整理出來。",

  // 網站正式網址（部署後填入，結尾不要加 /）
  // 例：GitHub Pages → "https://你的帳號.github.io/sell"
  //     Cloudflare  → "https://xxx-books.pages.dev"
  siteUrl: "https://kilahsu010230.github.io/sell",

  // 主題色（按鈕、重點色），可改成任何 CSS 顏色
  accentColor: "#0f766e",

  /* ---------- 資料來源（三選一，由上而下優先） ---------- */

  // 1) Google Apps Script 網址（推薦：可讀可寫，後台能直接改 Google Sheet、上傳圖片）
  //    部署 apps-script/Code.gs 後取得，長得像：
  //    "https://script.google.com/macros/s/AKfycb..../exec"
  appsScriptUrl: "https://script.google.com/macros/s/AKfycbxbdOV8xJs1l1oSitlmjH42_yx3lF-HEigIl-Wnf5q7Z6iwkh9b_sgtQXuEz6jZ-4KD/exec",

  // 2) Google Sheet「發佈到網路」的 CSV 網址（唯讀：只能在 Google Sheet 裡改資料）
  //    例："https://docs.google.com/spreadsheets/d/e/2PACX-..../pub?gid=0&single=true&output=csv"
  sheetCsvUrl: "",

  // 3) 都沒填 → 使用專案內的 data/products.json（示範資料 / 純手動維護）
  localDataUrl: "data/products.json",

  // 商品資料在瀏覽器快取幾分鐘（快取期間先顯示舊資料，背景再更新）
  cacheMinutes: 5,

  /* ---------- 購物車 / 詢問 ---------- */

  // LINE 官方帳號 ID（含 @，例："@123abcde"）。
  // 留空 → 使用 https://line.me/R/msg/text/?內容（讓買家自己選擇要傳給誰）
  // 填入 → 直接開啟與你官方帳號的對話並帶入文字
  lineOfficialId: "",

  // 你的 LINE 個人加好友連結（選填，顯示在購物車頁，方便買家先加你好友）
  // 例："https://line.me/ti/p/xxxxxxx"
  lineAddFriendUrl: "",

  // 購物車頁顯示的交易說明（支援換行）
  orderNotice:
    "・本站不提供線上付款，送出清單後會由賣家回覆確認。\n" +
    "・商品由家人協助出貨，確認後約 3～7 天內寄出。\n" +
    "・可選擇 7-11 / 全家賣貨便、郵局寄送，運費另計。",

  /* ---------- 後台 ---------- */

  // 「未設定 Apps Script 時」的示範後台密碼（SHA-256 雜湊值）
  // 預設密碼是 admin1234。⚠️ 這只是示範模式用的，正式使用請設定 Apps Script，
  // 真正的密碼存放在 Apps Script 的「指令碼屬性」中，不會出現在網站原始碼。
  demoAdminPasswordHash: "ac9689e2272427085e35b9d3e3e8bed88cb3434828b43b86fc0596cad4c6e270",

  // 商品編號前綴與位數：A + 3 位數 → A001、A002 ...
  idPrefix: "A",
  idDigits: 3,

  /* ---------- 分類 / 書況（一般不需要改） ---------- */

  // 預設分類。也可以在後台編輯商品時按「＋ 新增分類」，新分類會存在 Google Sheet，不用改這裡。
  categories: ["BL小說", "輕小說", "一般小說", "漫畫", "特裝版", "畫冊", "周邊商品"],

  conditions: {
    5: "近全新",
    4: "良好",
    3: "普通",
    2: "有明顯使用痕跡",
    1: "有瑕疵（詳見照片）",
  },

  // 每件商品最多幾張詳細圖（可自行調大，建議不超過 50）
  maxGalleryImages: 30,
};
