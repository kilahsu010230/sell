/**
 * =====================================================================
 *  tools/build.mjs — 部署前建置（Node.js 18 以上，不需要安裝任何套件）
 *  ---------------------------------------------------------------
 *  為什麼需要？
 *    Facebook / LINE / Dcard 抓「分享預覽」時不會執行 JavaScript，
 *    所以 product.html?id=A001 這種動態頁面無法顯示正確的書名與封面。
 *    這支程式會在部署時：
 *      1. 讀取 Google Sheet（或 data/products.json）的所有商品
 *      2. 為每件商品產生靜態頁 p/A001/index.html（含 title / description / Open Graph）
 *         買家點進去會自動轉到真正的商品頁
 *      3. 依 config.js 替換首頁的網站名稱、說明、分享圖片
 *      4. 產生 sitemap.xml、robots.txt
 *    全部輸出到 dist/ 資料夾，GitHub Actions / Cloudflare Pages 會部署 dist/。
 *
 *  使用：node tools/build.mjs
 *  （可用環境變數 SITE_URL 覆蓋 config.js 的 siteUrl）
 * =====================================================================
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

/* ---------- 1. 讀取 config.js ---------- */
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "assets/js/config.js"), "utf8"), sandbox);
const cfg = sandbox.window.SITE_CONFIG;
const SITE = (process.env.SITE_URL || cfg.siteUrl || "").replace(/\/$/, "");
console.log(`📚 ${cfg.siteName}  →  ${SITE || "(未設定 siteUrl)"}`);

/* ---------- 2. 讀取商品 ---------- */
const FIELDS = {
  ID: "id", 書名: "title", 作者: "author", 出版社: "publisher", 系列: "series", 集數: "volume",
  群組: "group", 分部: "part", 庫存: "stock", 規格: "variants",
  分類: "categories", 價格: "price", 狀態: "status", 書況: "condition", 位置: "location",
  封面圖: "cover", 圖片集: "images", 標籤: "tags", 更新時間: "updatedAt", 介紹: "description",
};

function parseCSV(text) {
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
  const head = rows.shift().map((h) => h.trim());
  return rows.filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] || ""])));
}

/** 規格（JSON）→ 選項陣列 */
function parseOptions(v) {
  try {
    const o = typeof v === "string" ? (v ? JSON.parse(v) : null) : v;
    return o && Array.isArray(o.groups) ? o.groups.flatMap((g) => g.options || []) : [];
  } catch (e) {
    return [];
  }
}

function normalize(row) {
  const p = {};
  for (const [k, v] of Object.entries(row)) p[FIELDS[k] || k] = v;
  const str = (v) => (v == null ? "" : String(v).trim());
  const status = str(p.status).toLowerCase();
  return {
    id: str(p.id),
    title: str(p.title),
    author: str(p.author),
    volume: str(p.volume),
    part: str(p.part),
    options: parseOptions(p.variants),
    price: Number(String(p.price).replace(/[^\d.]/g, "")) || 0,
    status: /reserv|保留/.test(status) ? "reserved" : /sold|售出/.test(status) ? "sold" : "available",
    condition: parseInt(p.condition, 10) || 4,
    cover: str(p.cover),
    categories: Array.isArray(p.categories) ? p.categories : str(p.categories).split(/[,，、|]/).filter(Boolean),
    description: str(p.description),
    updatedAt: str(p.updatedAt),
  };
}

async function loadProducts() {
  try {
    if (cfg.appsScriptUrl) {
      const j = await (await fetch(cfg.appsScriptUrl + "?action=list")).json();
      if (!j.ok) throw new Error(j.error);
      return j.products.map(normalize);
    }
    if (cfg.sheetCsvUrl) return parseCSV(await (await fetch(cfg.sheetCsvUrl)).text()).map(normalize);
  } catch (e) {
    console.warn("⚠️ 讀取遠端資料失敗，改用 data/products.json：", e.message);
  }
  return JSON.parse(fs.readFileSync(path.join(ROOT, cfg.localDataUrl || "data/products.json"), "utf8")).map(normalize);
}

/* ---------- 3. 複製網站檔案到 dist/ ---------- */
const EXCLUDE = new Set(["dist", "tools", "apps-script", "docs", "node_modules", ".git", ".github", ".claude", "README.md", "package.json", ".gitignore"]);
function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (EXCLUDE.has(name) && src === ROOT) continue;
    const s = path.join(src, name), d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

/* ---------- 小工具 ---------- */
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const abs = (u) => {
  if (!u) return SITE + "/assets/img/og-default.png";
  const m = u.match(/drive\.google\.com\/file\/d\/([\w-]{10,})/) || u.match(/[?&]id=([\w-]{10,})/) || u.match(/googleusercontent\.com\/d\/([\w-]{10,})/);
  if (m) return `https://lh3.googleusercontent.com/d/${m[1]}=w1200`;
  if (/^https?:\/\//.test(u)) return u;
  return SITE + "/" + u.replace(/^\.?\//, "");
};
const plain = (md) => md.replace(/[#*>`_~\[\]()!|-]/g, " ").replace(/\s+/g, " ").trim();
const STATUS = { available: "可購買", reserved: "保留中", sold: "已售出" };
const COND = cfg.conditions || {};

/* ---------- 4. 主程式 ---------- */
const products = (await loadProducts()).filter((p) => p.id && p.title);
fs.rmSync(DIST, { recursive: true, force: true });
copyDir(ROOT, DIST);

// 4-1 首頁：替換網站名稱、說明、分享圖
const indexPath = path.join(DIST, "index.html");
let index = fs.readFileSync(indexPath, "utf8");
const homeTitle = `${cfg.siteName}｜二手小說・輕小說・收藏品`;
index = index
  .replace(/<title>[^<]*<\/title>/, `<title>${esc(homeTitle)}</title>`)
  .replace(/(<meta name="description" content=")[^"]*/, `$1${esc(cfg.siteDescription)}`)
  .replace(/(<meta property="og:title" content=")[^"]*/, `$1${esc(cfg.siteName)}`)
  .replace(/(<meta property="og:description" content=")[^"]*/, `$1${esc(cfg.siteDescription)}`)
  .replace(/(<meta property="og:image" content=")[^"]*/, `$1${esc(abs(""))}`)
  .replace(/<h1 id="hero-title">[^<]*<\/h1>/, `<h1 id="hero-title">${esc(cfg.siteName)}</h1>`)
  .replace("</head>", `  <meta property="og:url" content="${esc(SITE + "/")}">\n  <link rel="canonical" href="${esc(SITE + "/")}">\n</head>`);
fs.writeFileSync(indexPath, index);

// 4-2 manifest 名稱
const mPath = path.join(DIST, "manifest.webmanifest");
const manifest = JSON.parse(fs.readFileSync(mPath, "utf8"));
manifest.name = cfg.siteName;
manifest.theme_color = cfg.accentColor || manifest.theme_color;
fs.writeFileSync(mPath, JSON.stringify(manifest, null, 2));

// 4-3 每件商品的分享頁 p/ID/index.html
for (const p of products) {
  let full = p.title;
  if (p.part && !full.includes(p.part)) full += " " + p.part;
  if (p.volume && !full.includes(p.volume)) full += " " + p.volume;
  let title = `${full}｜NT$${p.price}｜${cfg.siteName}`;
  let desc = `${p.author ? p.author + "・" : ""}${STATUS[p.status]}・書況${COND[p.condition] || ""}。${plain(p.description).slice(0, 100)}`;
  if (p.options.length) {
    // 有規格：顯示可選數量與最低價
    const live = p.options.filter((o) => Number(o.stock) > 0);
    const min = Math.min(...(live.length ? live : p.options).map((o) => Number(o.price) || 0));
    title = `${full}（${live.length} 個可選）｜NT$${min} 起｜${cfg.siteName}`;
    desc = `${p.author ? p.author + "・" : ""}共 ${p.options.length} 個選項，可單買。${plain(p.description).slice(0, 90)}`;
  }
  const url = `${SITE}/p/${encodeURIComponent(p.id)}/`;
  const target = `../../product.html?id=${encodeURIComponent(p.id)}`;
  const html = `<!DOCTYPE html>
<html lang="zh-Hant-TW">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(SITE)}/product.html?id=${encodeURIComponent(p.id)}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="${esc(cfg.siteName)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(abs(p.cover))}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:locale" content="zh_TW">
<meta property="product:price:amount" content="${p.price}">
<meta property="product:price:currency" content="TWD">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace(${JSON.stringify(target)});</script>
</head>
<body style="font-family:sans-serif;text-align:center;padding:40px">
<p>正在前往商品頁…</p>
<p><a href="${esc(target)}">${esc(full)}</a></p>
</body>
</html>`;
  const dir = path.join(DIST, "p", p.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.html"), html);
}

// 4-4 sitemap.xml / robots.txt
if (SITE) {
  const urls = [`${SITE}/`, ...products.map((p) => `${SITE}/product.html?id=${encodeURIComponent(p.id)}`)];
  fs.writeFileSync(
    path.join(DIST, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${esc(u)}</loc></url>`)
      .join("\n")}\n</urlset>\n`
  );
  fs.writeFileSync(path.join(DIST, "robots.txt"), `User-agent: *\nDisallow: /admin.html\nSitemap: ${SITE}/sitemap.xml\n`);
}

// GitHub Pages：不要用 Jekyll 處理（避免底線開頭檔案被忽略）
fs.writeFileSync(path.join(DIST, ".nojekyll"), "");

console.log(`✅ 完成：${products.length} 件商品分享頁 → dist/`);
