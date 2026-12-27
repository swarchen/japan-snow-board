# AGENTS.md — japan-snow-board

手機優先、繁體中文的日本雪場資訊看板。目標：一眼看出今天和這週末哪裡雪好、哪裡人少。

## 開發方式
- 程式在 jhaocheng 的 M1 MacBook Air 上，用 Antigravity `agy` 撰寫。repo 位於 `~/Developer/japan-snow-board`。
- 排程更新一律用 GitHub 託管的 runner（`runs-on: ubuntu-latest`）。M1 上的 self-hosted runner 是刻意停用的，絕對不要重新啟用。
- 不 merge 自己的 PR，不 force push main。版面大改要開 PR，附改前／改後截圖，交給 jhaocheng merge。
- 不讀、不印任何 secret。不碰 M1 上與本 repo 無關的東西。

## 資料原則
- 每個數字都要標來源和抓取／更新時間（顯示日本／台灣時間並附時區標籤，UTC+9 / UTC+8）。
- 抓不到就顯示「無資料」，絕不編造數字。
- 資料過期要明確顯示「過期」，不可把舊資料當成新的。
- 排隊只能是「推估」，要標可信度，不可寫成精準分鐘數。
- 爬網站前先檢查並遵守 robots.txt；被禁止的來源就跳過並記錄原因。
- 排程間隔不得短於 30 分鐘。
- 每個來源互相隔離：一個來源失敗不能讓整次更新或整個頁面掛掉，錯誤狀態寫進 JSON。

## 發布
- 之後發布到 Grok Build。頁面在執行時從公開 repo 的 raw.githubusercontent.com 讀最新 JSON，讀不到就退回內建快照並標示快照時間。

## 驗證
- `npm run verify-snow-board`：build、用 390px 寬手機畫面開啟、確認每張雪場卡片都有數字或「無資料」、來源和更新時間，並存截圖。
- CI 在 push 時跑測試和 verify。
