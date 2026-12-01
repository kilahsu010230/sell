# 📚 XX二手小說書庫

個人二手小說與收藏品出售網站：純靜態、免費部署、手機優先。
買家可以逛書、收藏、加入購物車，再一鍵把「購買清單」用 LINE 傳給你；**不需要金流，也不會自動扣庫存**，只有你在後台改狀態時庫存才會變。

> 日常操作（上架、改狀態、出貨）請看 👉 [docs/使用教學.md](docs/使用教學.md)

---

## ✨ 功能一覽

| 區塊 | 功能 |
|---|---|
| 首頁 | 即時搜尋（書名／作者／系列／標籤）、分類複選、狀態複選、排序（最新／價格／作者／書名）、無限捲動、熱門收藏排行榜、匯出書單 PDF |
| 商品卡片 | 封面、書名、作者、集數、售價、狀態標籤、❤️ 收藏、🛒 加入購物車；已售出自動淡化並排到最後 |
| 商品頁 | 多圖輪播（可滑動）、點圖放大（燈箱、左右滑、點擊放大 2 倍）、★ 書況、Markdown 介紹、分享連結、同系列／同作者推薦 |
| 商品規格 | 像蝦皮：一件商品內可分「分部」（第一部／第二部）＋選項（各集），每個選項有**獨立價格、庫存、書況、預覽圖**（沒預覽圖顯示封面）；庫存 0 的選項變灰不能選，全部選項賣完整件自動變已售出 |
| 庫存 | 每件商品／每個選項可設庫存數量，購物車最多只能加到庫存數；揀貨單「出貨扣庫存」，歸零自動變已售出 |
| 收藏 | LocalStorage、免登入、永久保存、全部加入購物車、匯出 PDF |
| 購物車 | LocalStorage、不扣庫存、增減數量、小計／總金額、備註、**複製文字**、**開啟 LINE** |
| 後台 | 密碼登入、新增／編輯／刪除、快速改價格與狀態、上傳封面、補充圖片（大圖區）與細節圖（下方細節區）各最多 30 張（自動壓縮、同時上傳 3 張）、自訂分類、系列多集一次建立、**批量圖片上傳（依檔名對應）**、**揀貨單**、儀表板、匯出 CSV／JSON、自動商品編號 |
| 其他 | 深色模式（跟隨系統／手動）、PWA 安裝到手機桌面、SEO 與 Open Graph 分享預覽、sitemap |

---

## 🗂️ 資料夾結構

```
sell/
├── index.html               首頁（搜尋、篩選、商品列表）
├── product.html             商品詳細頁（product.html?id=A001）
├── cart.html                購物車
├── favorites.html           收藏清單
├── admin.html               後台管理
├── 404.html                 找不到頁面
├── manifest.webmanifest     PWA 設定（安裝到手機桌面）
├── sw.js                    PWA Service Worker（離線快取）
│
├── assets/
│   ├── css/
│   │   ├── style.css        全站樣式（含深色模式、響應式、列印）
│   │   └── admin.css        後台樣式
│   ├── js/
│   │   ├── config.js        ⭐ 網站設定（名稱、資料來源、LINE…）唯一需要改的檔案
│   │   ├── core.js          共用：資料讀取、收藏、購物車、Markdown、卡片、深色模式
│   │   └── pages/           各頁面程式 home / product / cart / favorites / admin
│   ├── img/                 icon、預設分享圖 og-default.png、無圖片替代圖
│   └── sample/              示範用圖片（正式上線後可刪）
│
├── data/
│   ├── products.json        示範資料（未接 Google Sheet 時使用）
│   └── products-template.csv  Google Sheet 匯入範本
│
├── apps-script/
│   └── Code.gs              ⭐ Google Apps Script 後端（貼到 Google Sheet 裡）
│
├── tools/
│   ├── build.mjs            部署建置：產生商品分享頁 p/ID/、sitemap → dist/
│   └── serve.ps1            Windows 本機預覽伺服器
│
├── .github/workflows/
│   └── deploy.yml           GitHub Actions 自動部署（推送時 + 每小時）
└── docs/
    └── 使用教學.md           日常操作教學
```

---

## 🧭 運作架構

```
           ┌─────────────── 買家手機 / 電腦 ───────────────┐
           │  網站（GitHub Pages / Cloudflare Pages，免費）  │
           │  收藏、購物車 → 存在買家自己的瀏覽器             │
           └──────────────┬───────────────────────────────┘
                 讀取商品  │  後台寫入（需密碼）
                          ▼
              Google Apps Script（免費）
                 │                 │
                 ▼                 ▼
          Google Sheet         Google Drive
         （商品資料庫）          （商品照片）
```

資料來源有三種，在 `assets/js/config.js` 設定，**由上而下優先**：

| 模式 | 設定 | 讀取 | 後台寫入 | 上傳圖片 | 建議 |
|---|---|---|---|---|---|
| Apps Script | `appsScriptUrl` | ✅ | ✅ | ✅ Google Drive | ⭐ 正式使用 |
| Sheet CSV | `sheetCsvUrl` | ✅ | ❌（到 Sheet 改） | ❌（貼網址） | 不想寫程式時 |
| 本地 JSON | 都不填 | ✅ | 只存在本機，需匯出 | ❌ | 示範／測試 |

---

## 🚀 部署步驟

### 步驟 0：本機預覽（可略過）

在專案資料夾開 PowerShell：

```powershell
powershell -ExecutionPolicy Bypass -File tools\serve.ps1
```

用瀏覽器打開 <http://localhost:8080>。後台：<http://localhost:8080/admin.html>（示範密碼 `admin1234`）。

> 不能直接雙擊 index.html 開啟（瀏覽器會擋住讀取資料），一定要透過伺服器。

---

### 步驟 1：建立 Google Sheet + Apps Script（資料庫與後台，免費）

1. 到 [Google Sheets](https://sheets.google.com) 建立新的空白試算表，命名例如「二手書庫存」。
2. （選用）匯入範本：**檔案 → 匯入 → 上傳** `data/products-template.csv` → 「取代目前的工作表」。
3. **擴充功能 → Apps Script**，把編輯器裡原本的內容全部刪掉，貼上 `apps-script/Code.gs` 的全部內容，按 💾 儲存。
4. 上方函式選單選 **`setup`** → 按 **執行** → 跳出授權視窗：
   選你的帳號 →「進階」→「前往（不安全）」→「允許」。
   （這是你自己的程式，Google 對所有未審核的個人腳本都會這樣提示）
5. 左側 ⚙️ **專案設定** → 最下方 **指令碼屬性** → 把 `ADMIN_PASSWORD` 的值改成你自己的後台密碼 → 儲存。
6. 右上角 **部署 → 新增部署作業**：
   - 類型：⚙️ → **網頁應用程式**
   - 執行身分：**我**
   - 誰可以存取：**所有人**
   - 按「部署」，複製「網頁應用程式網址」（`https://script.google.com/macros/s/.../exec`）
7. 打開 `assets/js/config.js`，貼到 `appsScriptUrl: "這裡"`。

> ⚠️ 之後若修改 Code.gs，要到 **部署 → 管理部署作業 → ✏️ 編輯 → 版本選「新版本」→ 部署**，網址才會維持不變。

#### 🔄 從舊版升級（v3：商品規格、庫存、隱藏位置、自訂分類）
1. Apps Script 編輯器：把 Code.gs 內容**全部換成**新版 `apps-script/Code.gs` → 儲存
2. 函式選單選 `setup` → 執行（會在表格最右邊自動補上缺少的欄位，例如「庫存」「規格」，舊資料不受影響）
3. **部署 → 管理部署作業 → ✏️ → 版本：新版本 → 部署**（網址不變，config.js 不用改）
   ⚠️ 這步最常漏掉：只在編輯器「儲存」或「執行 setup」，網站用的仍是舊版。
   後台若出現紅色「Apps Script 部署的是舊版」提示，就是這步沒做。
4. 推送新版網站到 GitHub（v4 新增「補充圖片」欄，同樣要重新部署新版本）
5. 如果之前用 v2 的「群組」建立過系列，後台商品列表最上方會出現黃色提示 → 按「一鍵轉換」

---

### 步驟 2：修改網站設定

編輯 `assets/js/config.js`：

```js
siteName: "小明的二手書庫",          // 網站名稱
siteUrl: "https://帳號.github.io/sell", // 部署完成後的網址（步驟 3 拿到後再回來填）
appsScriptUrl: "https://script.google.com/macros/s/.../exec",
lineOfficialId: "",                  // 有 LINE 官方帳號可填 "@xxxx"
lineAddFriendUrl: "",                // 你的 LINE 加好友連結（選填）
```

另外 `manifest.webmanifest` 的 `name` / `short_name` 可改成你的名稱（手機桌面顯示用）。

---

### 步驟 3A：部署到 GitHub Pages（免費）

1. 註冊 / 登入 [GitHub](https://github.com)，右上角 **＋ → New repository**，名稱例如 `sell`，選 **Public**，建立。
2. 上傳檔案（二選一）：
   - **網頁上傳**：repo 頁面 → **Add file → Upload files** → 把專案資料夾內**所有檔案與資料夾**拖進去 → Commit。
     （`.github` 是隱藏資料夾，Windows 請先在檔案總管「檢視 → 顯示 → 隱藏的項目」打勾）
   - **Git 指令**：
     ```powershell
     git init; git add .; git commit -m "first commit"; git branch -M main
     ```
     ```powershell
     git remote add origin https://github.com/你的帳號/sell.git; git push -u origin main
     ```
3. repo → **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**。
4. 到 **Actions** 分頁，看到「Deploy to GitHub Pages」跑完變綠色 ✅，網址是 `https://你的帳號.github.io/sell/`。
5. 把網址填回 `config.js` 的 `siteUrl`，再推送一次（或在網頁上直接編輯 config.js 並 Commit）。

之後：
- 每次推送程式碼會自動重新部署。
- **每小時自動重新建置一次**，讓 Google Sheet 改過的商品同步到 FB/LINE 分享預覽。
  （網站本身的商品資料是即時讀 Google Sheet 的，不受影響）
- 如果 repo 60 天都沒有任何更新，GitHub 會暫停排程，到 Actions 頁面按「Enable」即可。

> 💡 不想用 Actions 也可以：Settings → Pages → Source 選「Deploy from a branch」→ `main` / `root`。網站一樣能用，只是個別商品的 FB/LINE 分享預覽會顯示首頁資訊。

---

### 步驟 3B：部署到 Cloudflare Pages（免費，二選一）

1. 先完成上面 GitHub repo 的建立與上傳（步驟 3A 的 1～2）。
2. 登入 [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages → 建立 → Pages → 連線到 Git** → 選你的 repo。
3. 建置設定：
   - 架構預設：**None**
   - 建置命令：`node tools/build.mjs`
   - 建置輸出目錄：`dist`
   - 環境變數（選填）：`NODE_VERSION` = `20`
4. 儲存並部署，網址是 `https://專案名稱.pages.dev`，填回 `config.js` 的 `siteUrl`。
5. （選用）讓 Google Sheet 修改後自動更新分享預覽：
   Cloudflare 專案 → **設定 → 建置 → 部署勾點（Deploy hooks）** → 建立並複製網址 →
   到 Apps Script「指令碼屬性」新增 `DEPLOY_HOOK_URL` = 該網址 → 函式選單選 `installDeployTrigger` 執行一次。
   之後每 30 分鐘檢查，有改資料才重新部署。

---

## 🖼️ 圖片儲存

### Google Drive（預設，最簡單）
後台上傳的圖片會：
1. 在瀏覽器先壓縮（長邊 1600px、約 200～400KB）
2. 存到你 Google Drive 的「二手書庫商品圖片」資料夾
3. 自動設為「知道連結的人可檢視」，回傳圖片網址寫入 Sheet

也可以自己把照片放到 Drive → 共用「知道連結的任何人」→ 複製連結貼到 Sheet，網站會自動轉成可顯示的圖片網址。
Google Drive 免費 15GB，500 本 × 11 張 × 300KB ≈ 1.6GB，綽綽有餘。

### Cloudflare R2（選用）
1. Cloudflare → R2 → 建立 bucket → 設定 → 開啟 **公開存取（r2.dev 子網域）**
2. 在 R2 網頁上傳圖片，複製公開網址（`https://pub-xxxx.r2.dev/A001.jpg`）
3. 貼到 Sheet 的「封面圖」或「圖片集」欄位即可（免費 10GB／月）

---

## 📋 Google Sheet 欄位說明

第一列標題必須是以下名稱（順序可以不同）：

| 欄位 | 說明 | 範例 |
|---|---|---|
| ID | 商品編號（唯一） | `A001` |
| 書名 | | `天官賜福` |
| 作者 | | `墨香銅臭` |
| 出版社 | | `平心出版` |
| 系列 | 系列名稱，搜尋用 | `天官賜福` |
| 集數 | 單行本／整套用 | `1-10`、`全一冊` |
| 庫存 | 數量，留白 = 1；0 = 已售出（有規格時自動存總庫存） | `3` |
| 規格 | 商品選項（JSON），**請用後台編輯**，不要手動改 | 後台自動產生 |
| 群組、分部 | 舊版欄位（v2），後台會提示一鍵轉換成「規格」，轉換後留空即可 | |
| 分類 | 多個用逗號分隔 | `BL小說,特裝版` |
| 價格 | 數字 | `700` |
| 狀態 | `available` / `reserved` / `sold`（也接受「可購買／保留中／已售出」） | `available` |
| 書況 | 1～5 | `5` |
| 位置 | 存放位置（🔒只有後台看得到，公開資料不含此欄） | `A櫃-第5層-A032` |
| 封面圖 | 圖片網址 | Drive 連結 / R2 網址 |
| 圖片集 | **細節圖**（商品頁下方細節區），多張用 `\|` 分隔，預設最多 30 張 | `網址1\|網址2` |
| 補充圖片 | **補充圖片**（商品頁大圖輪播，接在封面後），多張用 `\|` 分隔 | `網址1\|網址2` |
| 標籤 | 多個用逗號分隔 | `古風,全套` |
| 更新時間 | 後台儲存時自動填 | `2026-12-01 20:30` |
| 介紹 | 支援 Markdown | `## 書況\n- 近全新` |

> 「系列」「集數」兩欄是為了「搜尋系列名稱」與「卡片顯示集數」而加的。

---

## 🔐 安全性說明

- 後台密碼存在 Apps Script「指令碼屬性」，**不在網站原始碼裡**；所有寫入動作都由 Apps Script 驗證密碼。
- 任何人都能打開 admin.html 的畫面，但沒有密碼無法修改任何資料。
- `config.js` 的 `demoAdminPasswordHash` 只用在示範模式（沒有後端時），正式使用不影響安全。
- 請使用不容易猜到的密碼，並且不要把密碼寫進任何會上傳到 GitHub 的檔案。

---

## 💰 成本

| 項目 | 費用 |
|---|---|
| GitHub Pages / Cloudflare Pages 網站託管 | 0 元 |
| GitHub Actions 自動部署（公開 repo） | 0 元 |
| Google Sheet + Apps Script | 0 元（每日 2 萬次請求額度，個人使用遠遠用不完） |
| Google Drive 圖片 15GB / Cloudflare R2 10GB | 0 元 |
| 網域 | 使用 `github.io` / `pages.dev` 免費子網域；自訂網域才需付費（選用） |

---

## 🛠️ 常見問題

**Q：改了 Google Sheet，網站多久會更新？**
買家端有 5 分鐘快取（`config.js` 的 `cacheMinutes`），重新整理後最多 5 分鐘就會看到。FB/LINE 分享預覽則跟著每小時的自動建置更新。

**Q：圖片顯示「圖片無法載入」？**
確認 Drive 檔案的共用設定是「知道連結的任何人」。後台上傳的圖片會自動設定好。

**Q：FB 分享預覽沒更新？**
FB 會快取預覽，到 [Facebook 分享偵錯工具](https://developers.facebook.com/tools/debug/) 貼上 `https://你的網址/p/A001/` 按「再次抓取」。分享商品時請用商品頁的「🔗 複製分享連結」按鈕，它產生的就是 `/p/A001/` 這種網址。

**Q：要改主題色？**
`config.js` 的 `accentColor`；更多顏色在 `assets/css/style.css` 最上方的 `:root`。

**Q：要新增分類？**
`config.js` 的 `categories` 陣列。Sheet 裡出現新分類也會自動顯示在篩選列。
