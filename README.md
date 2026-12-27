# japan-snow-board（Phase 1：雪況）

手機優先、繁體中文（zh-TW）的日本 11 大滑雪場即時雪況看板，目標是一眼看出**今天和這週末哪裡雪最好**。

> 本專案 Phase 1 僅涵蓋**雪況**（官方積雪、新雪、纜車／雪道開放、未來 3–6 天降雪與氣溫預報、氣象廳 AMeDAS 交叉比對）。排隊人潮推估屬於 Phase 2，此版本不包含也不編造排隊數字。

---

## 快速指令

```bash
# 安裝依賴（含 Playwright）
npm ci
npx playwright install chromium

# 抓取最新雪況資料並輸出至 data/snow.json
npm run fetch

# 建置靜態網站至 dist/（複製 site/ 與 data/snow.json 快照）
npm run build

# 執行單元測試（node --test）
npm test

# 執行端對端驗證（build + 390px 手機版斷言 + 截圖 + 內建快照退回測試）
npm run verify-snow-board
# 也可直接執行：./scripts/verify-snow-board
```

- **Build 輸出資料夾**：`dist/`（包含 `index.html`、`styles.css`、`app.js` 與內建快照 `dist/data/snow.json`）
- **線上執行資料載入策略**：頁面載入時優先向 `https://raw.githubusercontent.com/swarchen/japan-snow-board/main/data/snow.json`（加 cache-busting query）抓取最新資料；若失敗或逾時，自動退回內建的 `dist/data/snow.json`，並在頂部明確標示「內建快照」與快照時間。

---

## 資料原則與過期門檻

- **過期門檻（`STALE_THRESHOLD_HOURS`）**：預設 **6 小時**（定義於 `config/resorts.mjs`，並寫入 `data/snow.json` 的 `staleThresholdHours` 欄位）。任何來源的 `fetchedAt` 距今超過 6 小時，頁面會保留顯示舊值但明確加上「過期」警告標示。
- **時間顯示**：所有抓取／觀測時間一律同時顯示日本時間（`UTC+9`）與台灣時間（`UTC+8`）並附時區標籤。
- **不編造缺值**：來源未公布或抓取失敗的欄位一律為 `null`，頁面顯示「無資料」；絕不以 AMeDAS 或預報數值冒充官方雪況。
- **失敗隔離與舊值保留**：每個來源各自獨立 `try/catch` 與逾時處理。單一來源失敗時不會影響其他雪場或來源；若上次有成功紀錄，會保留上次數值與**原本的 `fetchedAt`**（絕不把舊值的時間改寫成現在），以便前端正確判斷是否過期。
- **誠實推導（僅依雪況）**：卡片上的「去／再看看／避開」標示一律註明「僅依雪況」並附一句具體理由；若官方積雪資料缺漏或過期，則顯示「資料不足」。
- **robots.txt 與禮貌爬取**：每次請求前先檢查該網域的 `/robots.txt`；404 視為允許，5xx、網路錯誤或 WAF 驗證頁保守視為跳過並記為 `robots_disallowed`。對同一網域請求間隔至少 1 秒（若 `Crawl-delay` 更大則依 `Crawl-delay`），並使用誠實的 `User-Agent`。

---

## `data/snow.json` 資料格式

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-27T09:58:00.000Z",
  "staleThresholdHours": 6,
  "summary": {
    "totalResorts": 11,
    "officialOk": 11,
    "forecastOk": 11,
    "amedasOk": 11
  },
  "resorts": [
    {
      "id": "niseko",
      "nameZh": "二世谷（格蘭比羅夫）",
      "shortNameZh": "二世谷",
      "nameEn": "Niseko",
      "region": "hokkaido",
      "regionZh": "北海道",
      "official": {
        "sourceName": "二世谷格蘭比羅夫官方",
        "sourceUrl": "https://www.grand-hirafu.jp/snow/status/",
        "auxSourceUrl": null,
        "status": "ok",
        "error": null,
        "fetchedAt": "2026-12-27T09:58:00.000Z",
        "lastAttemptAt": "2026-12-27T09:58:00.000Z",
        "officialUpdatedAt": "2026-12-27T07:34:00+09:00",
        "snowDepthCm": 220,
        "snowDepthNote": "山頂 220 cm / 山麓 80 cm",
        "freshSnow24hCm": 10,
        "freshSnow72hCm": null,
        "liftsOpen": 7,
        "liftsTotal": 9,
        "coursesOpen": 8,
        "coursesTotal": 22,
        "retainedFromPrevious": false
      },
      "forecast": {
        "sourceName": "Snow-Forecast.com",
        "sourceUrl": "https://www.snow-forecast.com/resorts/Niseko/6day/mid",
        "status": "ok",
        "error": null,
        "fetchedAt": "2026-12-27T09:58:00.000Z",
        "lastAttemptAt": "2026-12-27T09:58:00.000Z",
        "elevationBand": "中腹 (mid)",
        "elevationM": 730,
        "snow3dTotalCm": 46,
        "snow6dTotalCm": 61,
        "days": [
          { "date": "2026-12-27", "snowCm": 12, "tempMinC": -13, "tempMaxC": -10, "weatherZh": "大雪" }
        ],
        "retainedFromPrevious": false
      },
      "amedas": {
        "sourceName": "氣象廳 AMeDAS（倶知安）",
        "sourceUrl": "https://www.jma.go.jp/bosai/amedas/#amdno=16217",
        "stationId": "16217",
        "stationNameJa": "倶知安",
        "stationNameZh": "俱知安",
        "altitudeM": 176,
        "distanceKm": 6.1,
        "status": "ok",
        "error": null,
        "fetchedAt": "2026-12-27T09:58:00.000Z",
        "observedAt": "2026-12-27T18:00:00+09:00",
        "snowDepthCm": 73,
        "snow24hCm": 11,
        "tempC": -8.4,
        "retainedFromPrevious": false
      }
    }
  ]
}
```

每個來源的 `status` 可能為：`ok`、`error`、`robots_disallowed`、`parse_failed`。

---

## 各資料來源狀態

### 1. 雪場官方網站（11 個）

| 地區 | 雪場 | 官方來源網址 | robots.txt 狀態 | 取得欄位與備註 |
|---|---|---|---|---|
| 北海道 | 二世谷（格蘭比羅夫） | `grand-hirafu.jp/snow/status/` | 404（允許） | 積雪（山頂／山麓）、24h 新雪、纜車、雪道（72h 新雪官網未公布） |
| 北海道 | 留壽都 | `rusutsu.com/snow-and-weather-report/` + 官方運行 JSON | 允許 | 積雪（三山）、24h 新雪、纜車、雪道（72h 新雪官網未公布） |
| 北海道 | 富良野 | `princehotels.co.jp/ski/furano/winter/coursemap/` | 允許（註） | 積雪（山頂／山麓）、纜車、雪道（24h／72h 官網未公布） |
| 長野 | 白馬（八方尾根） | `hakubavalley.com/weather/detail_happo/` | 允許 | 積雪、24h 新雪、纜車（雪道數／72h 官網未公布） |
| 長野 | 野澤溫泉 | `nozawaski.com/winter/course/` | 允許 | 積雪（各區域）、今日新雪（纜車／雪道總數與 72h 未結構化公布） |
| 長野 | 志賀高原 | `shigakogen-ski.or.jp/lift/index.php` | 404（允許） | 各區積雪、纜車（雪道數與 24h／72h 官網未公布） |
| 新潟 | 苗場 | `princehotels.co.jp/ski/naeba/winter/coursemap/` | 允許（註） | 積雪（山頂／山麓）、纜車、雪道（24h／72h 官網未公布） |
| 新潟 | 湯澤 GALA | `gala.co.jp/winter/` + `gala.co.jp/winter/gelande/` | 允許 | 積雪、纜車、雪道（24h／72h 官網未公布） |
| 新潟 | 妙高（赤倉溫泉） | `akakura-ski.com/gelande/` | 允許 | 積雪、纜車、雪道（24h／72h 官網未公布） |
| 東北 | 藏王溫泉 | `zaomountainresort.com/ski/` | 允許 | 積雪、新雪、纜車、雪道（72h 官網未公布） |
| 東北 | 安比高原 | `appi.co.jp/snow-mountain-resort/info/` | 允許 | 積雪、新雪、纜車（雪道數與 72h 官網未公布） |

> **註（王子大飯店 `princehotels.co.jp`）**：正常情況下 `robots.txt` 允許 `/ski/` 路徑，但該網域裝有 Incapsula WAF，偶爾會回傳反爬驗證頁。本工具絕不繞過 WAF，遇到驗證頁時會保守跳過並記為 `robots_disallowed` 或 `error`，保留上次成功值與原時間戳。

### 2. 預報來源（Snow-Forecast.com，11/11）

- 路徑：`https://www.snow-forecast.com/resorts/{slug}/6day/mid`
- `robots.txt` 明確允許 `/resorts/*/6day/*`（僅禁止 9day/12day/16-day/2day 等頁面）。
- 提供全部 11 個雪場的中腹（mid-mountain）6 日每日降雪量（cm）、最高／最低氣溫（°C）與天氣簡述。

### 3. 氣象廳 JMA AMeDAS 交叉比對（11/11）

- 來源：`https://www.jma.go.jp/bosai/amedas/data/latest_time.txt` 與整點 `map/{YYYYMMDDHH0000}.json`
- `robots.txt` 回傳 404（視為允許）。
- 對應最近且具積雪深觀測功能的測站：倶知安（二世谷）、喜茂別（留壽都）、富良野（富良野）、白馬（白馬）、野沢温泉（野澤溫泉）、草津（志賀高原）、湯沢（苗場／GALA）、関山（妙高）、山形（藏王）、岩手松尾（安比）。

---

## 自動更新與 CI（GitHub Actions）

所有 workflow 皆於 GitHub 託管的 `ubuntu-latest` 上執行：
- `.github/workflows/update-data.yml`：每小時第 15 分鐘（`15 * * * *`）加上手動 `workflow_dispatch` 執行 `npm run fetch`，若 `data/snow.json` 有變動即以 `github-actions[bot]` commit 並 `git pull --rebase` 後 push 回 `main`。
- `.github/workflows/ci.yml`：於 `push`（`main`）與 `pull_request` 時執行 `npm ci`、安裝 Playwright Chromium、`npm test`、`npm run verify-snow-board`，並上傳 `artifacts/verify-snow-board-390.png` 截圖 artifact。
