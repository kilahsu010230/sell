/**
 * =====================================================================
 *  Google Apps Script 後端（免費）
 *  ---------------------------------------------------------------
 *  把這整份程式貼到「Google Sheet → 擴充功能 → Apps Script」中。
 *  功能：
 *    GET  ?action=list       讀取全部商品（前台、後台都用）
 *    GET  ?action=favstats   熱門收藏統計
 *    POST {action:"login"}   後台登入驗證
 *    POST {action:"save"}    新增 / 編輯商品
 *    POST {action:"delete"}  刪除商品
 *    POST {action:"bulk"}    批量修改（狀態、價格、圖片…）
 *    POST {action:"upload"}  上傳圖片到 Google Drive
 *    POST {action:"fav"}     匿名收藏數 +1 / -1（排行榜用，不需密碼）
 *
 *  🔐 密碼存放在「專案設定 → 指令碼屬性」的 ADMIN_PASSWORD，
 *     不會出現在網站原始碼中。
 *
 *  第一次使用：
 *    1. 上方函式選單選 setup → 按「執行」→ 授權
 *    2. 到「專案設定 → 指令碼屬性」把 ADMIN_PASSWORD 改成你自己的密碼
 *    3. 部署 → 新增部署作業 → 類型「網頁應用程式」
 *       執行身分：我　／　誰可以存取：所有人
 *    4. 複製網址貼到網站的 assets/js/config.js → appsScriptUrl
 * =====================================================================
 */

/** 工作表名稱 */
const SHEET_NAME = "Products";
const STATS_SHEET = "FavStats";
/** 圖片存放的 Google Drive 資料夾名稱（會自動建立） */
const FOLDER_NAME = "二手書庫商品圖片";

/** 欄位對照：Sheet 標題（中文） ↔ 網站欄位（英文）。順序即 Sheet 欄位順序 */
const FIELDS = [
  ["ID", "id"],
  ["書名", "title"],
  ["作者", "author"],
  ["出版社", "publisher"],
  ["系列", "series"],
  ["集數", "volume"],
  ["分類", "categories"],
  ["價格", "price"],
  ["狀態", "status"],
  ["書況", "condition"],
  ["位置", "location"],
  ["封面圖", "cover"],
  ["圖片集", "images"],
  ["標籤", "tags"],
  ["更新時間", "updatedAt"],
  ["介紹", "description"],
];
const NUMERIC = ["price", "condition"];

/* =====================================================================
 * 初始化（只需手動執行一次）
 * =================================================================== */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.getSheets()[0];
    sh.setName(SHEET_NAME);
  }
  if (sh.getLastRow() === 0) {
    sh.appendRow(FIELDS.map((f) => f[0]));
  }
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, FIELDS.length).setFontWeight("bold").setBackground("#e6f4f1");
  // 文字欄位設為「純文字」，避免 1-3 被 Google 自動轉成日期
  FIELDS.forEach((f, i) => {
    if (NUMERIC.indexOf(f[1]) < 0) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat("@");
  });
  // 狀態欄下拉選單
  const statusCol = FIELDS.findIndex((f) => f[1] === "status") + 1;
  sh.getRange(2, statusCol, sh.getMaxRows() - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(["available", "reserved", "sold"], true).setAllowInvalid(true).build()
  );

  if (!ss.getSheetByName(STATS_SHEET)) {
    ss.insertSheet(STATS_SHEET).appendRow(["ID", "收藏數"]);
  }
  getFolder_();

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("ADMIN_PASSWORD")) {
    props.setProperty("ADMIN_PASSWORD", "change-me-" + Math.floor(Math.random() * 100000));
  }
  Logger.log("✅ 初始化完成！目前密碼：" + props.getProperty("ADMIN_PASSWORD"));
  Logger.log("👉 請到「專案設定 → 指令碼屬性」把 ADMIN_PASSWORD 改成你自己的密碼。");
}

/* =====================================================================
 * HTTP 入口
 * =================================================================== */
function doGet(e) {
  const action = (e.parameter && e.parameter.action) || "list";
  try {
    if (action === "list") return json_({ ok: true, products: readAll_(), time: new Date().toISOString() });
    if (action === "favstats") return json_({ ok: true, stats: readFavStats_() });
    if (action === "ping") return json_({ ok: true });
    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: "bad request" });
  }
  try {
    // 不需密碼的動作
    if (body.action === "fav") return json_(fav_(body));

    // 以下都需要密碼
    checkPassword_(body.password);
    switch (body.action) {
      case "login":
        return json_({ ok: true });
      case "save":
        return withLock_(() => save_(body));
      case "delete":
        return withLock_(() => remove_(body));
      case "bulk":
        return withLock_(() => bulk_(body));
      case "upload":
        return json_(upload_(body));
      default:
        return json_({ ok: false, error: "unknown action" });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  }
}

/* =====================================================================
 * 動作實作
 * =================================================================== */

/** 新增 / 編輯 */
function save_(body) {
  const p = body.product || {};
  const sh = sheet_();
  const data = sh.getDataRange().getValues();
  const ids = data.map((r) => String(r[0]).trim());
  let id = String(p.id || "").trim().toUpperCase();
  if (!id) id = nextId_(ids);
  if (!p.title) throw new Error("書名不可空白");

  const oldId = String(body.oldId || "").trim();
  let rowIndex = -1;
  if (!body.isNew) rowIndex = ids.indexOf(oldId || id);
  const dup = ids.indexOf(id);
  if (dup > 0 && dup !== rowIndex) throw new Error("編號 " + id + " 已存在");
  if (!body.isNew && rowIndex < 1) throw new Error("找不到商品 " + (oldId || id));

  p.id = id;
  const row = toRow_(p);
  if (rowIndex > 0) {
    sh.getRange(rowIndex + 1, 1, 1, row.length).setValues([row]);
  } else {
    sh.appendRow(row);
  }
  markDirty_();
  return { ok: true, product: rowToObj_(row) };
}

/** 刪除 */
function remove_(body) {
  const sh = sheet_();
  const ids = sh.getRange(1, 1, sh.getLastRow(), 1).getValues().map((r) => String(r[0]).trim());
  const i = ids.indexOf(String(body.id).trim());
  if (i < 1) throw new Error("找不到商品 " + body.id);
  sh.deleteRow(i + 1);
  markDirty_();
  return { ok: true };
}

/** 批量修改：updates = [{id, status?, price?, cover?, images? ...}] */
function bulk_(body) {
  const sh = sheet_();
  const data = sh.getDataRange().getValues();
  const ids = data.map((r) => String(r[0]).trim());
  const changed = [];
  (body.updates || []).forEach((u) => {
    const i = ids.indexOf(String(u.id).trim());
    if (i < 1) return;
    const obj = rowToObj_(data[i]);
    const p = {};
    FIELDS.forEach((f) => (p[f[1]] = obj[f[0]]));
    Object.keys(u).forEach((k) => (p[k] = u[k]));
    const row = toRow_(p);
    data[i] = row;
    sh.getRange(i + 1, 1, 1, row.length).setValues([row]);
    changed.push(rowToObj_(row));
  });
  markDirty_();
  return { ok: true, products: changed };
}

/** 上傳圖片到 Google Drive，設定「知道連結的人可檢視」，回傳圖片網址 */
function upload_(body) {
  if (!body.data) throw new Error("沒有圖片資料");
  const bytes = Utilities.base64Decode(body.data);
  if (bytes.length > 8 * 1024 * 1024) throw new Error("圖片太大（上限 8MB）");
  const name = String(body.filename || "image.jpg").replace(/[\\/:*?"<>|]/g, "_");
  const blob = Utilities.newBlob(bytes, body.mimeType || "image/jpeg", name);
  const file = getFolder_().createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { ok: true, id: file.getId(), url: "https://lh3.googleusercontent.com/d/" + file.getId() };
}

/** 收藏數 +1 / -1（匿名，排行榜用） */
function fav_(body) {
  const id = String(body.id || "").trim().slice(0, 20);
  const delta = body.delta > 0 ? 1 : -1;
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return { ok: false };
  return withLockRaw_(() => {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(STATS_SHEET) || ss.insertSheet(STATS_SHEET);
    if (sh.getLastRow() === 0) sh.appendRow(["ID", "收藏數"]);
    const data = sh.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === id) {
        sh.getRange(i + 1, 2).setValue(Math.max(0, Number(data[i][1] || 0) + delta));
        return { ok: true };
      }
    }
    if (delta > 0) sh.appendRow([id, 1]);
    return { ok: true };
  });
}

function readFavStats_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(STATS_SHEET);
  const stats = {};
  if (!sh || sh.getLastRow() < 2) return stats;
  sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach((r) => {
    if (r[0]) stats[String(r[0])] = Number(r[1]) || 0;
  });
  return stats;
}

/* =====================================================================
 * 工具函式
 * =================================================================== */
function sheet_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sh) throw new Error("找不到工作表 " + SHEET_NAME + "，請先執行 setup()");
  return sh;
}

/** 讀取全部商品，回傳以中文欄名為 key 的物件陣列 */
function readAll_() {
  const sh = sheet_();
  const values = sh.getDataRange().getValues();
  const head = values.shift().map((h) => String(h).trim());
  const tz = Session.getScriptTimeZone();
  return values
    .filter((r) => String(r[0]).trim())
    .map((r) => {
      const o = {};
      head.forEach((h, i) => {
        let v = r[i];
        if (v instanceof Date) v = Utilities.formatDate(v, tz, "yyyy-MM-dd HH:mm");
        o[h] = v;
      });
      return o;
    });
}

/** 網站格式的商品 → Sheet 一列 */
function toRow_(p) {
  const tz = Session.getScriptTimeZone();
  p.updatedAt = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm");
  return FIELDS.map((f) => {
    let v = p[f[1]];
    if (v == null) v = "";
    if (Array.isArray(v)) v = v.join(f[1] === "images" ? "|" : ",");
    if (NUMERIC.indexOf(f[1]) >= 0) v = Number(v) || 0;
    if (f[1] === "status") v = ["available", "reserved", "sold"].indexOf(v) >= 0 ? v : "available";
    return v;
  });
}

function rowToObj_(row) {
  const o = {};
  FIELDS.forEach((f, i) => (o[f[0]] = row[i] instanceof Date ? Utilities.formatDate(row[i], Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm") : row[i]));
  return o;
}

/** 自動產生下一個編號，例 A012 → A013 */
function nextId_(ids) {
  let max = 0;
  ids.forEach((id) => {
    const m = /^A(\d+)$/.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return "A" + String(max + 1).padStart(3, "0");
}

function checkPassword_(pw) {
  const real = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSWORD");
  if (!real || String(pw) !== real) {
    Utilities.sleep(800); // 減緩暴力猜密碼
    throw new Error("unauthorized");
  }
}

function getFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty("FOLDER_ID");
  if (id) {
    try {
      return DriveApp.getFolderById(id);
    } catch (e) {}
  }
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDER_NAME);
  props.setProperty("FOLDER_ID", folder.getId());
  return folder;
}

/** 同時只允許一個寫入動作，避免兩個人同時改造成資料錯亂 */
function withLock_(fn) {
  return json_(withLockRaw_(fn));
}
function withLockRaw_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* =====================================================================
 * （選用）資料變更後自動重新部署，讓分享預覽（FB / LINE）保持最新
 * ---------------------------------------------------------------
 *  Cloudflare Pages：到專案「設定 → 建置 → 部署勾點」建立一個 Deploy Hook，
 *  把網址存到指令碼屬性 DEPLOY_HOOK_URL，再執行一次 installDeployTrigger。
 *  之後每 30 分鐘檢查一次，有改過資料才觸發重新部署。
 *  （GitHub Pages 已用 GitHub Actions 每小時自動更新，不需要這個）
 * =================================================================== */
function markDirty_() {
  PropertiesService.getScriptProperties().setProperty("DIRTY", "1");
}

function triggerDeployIfDirty() {
  const props = PropertiesService.getScriptProperties();
  const hook = props.getProperty("DEPLOY_HOOK_URL");
  if (!hook || props.getProperty("DIRTY") !== "1") return;
  UrlFetchApp.fetch(hook, { method: "post", muteHttpExceptions: true });
  props.setProperty("DIRTY", "0");
}

function installDeployTrigger() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === "triggerDeployIfDirty")
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("triggerDeployIfDirty").timeBased().everyMinutes(30).create();
  Logger.log("✅ 已設定：每 30 分鐘檢查一次是否需要重新部署");
}
