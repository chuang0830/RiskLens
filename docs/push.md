# RiskLens 手機推播

## 啟用前

首次啟用會讓背景排程開始檢查所有帳號已開啟的停損、停利。觸價時會寫入通知中心並關閉該邊的提醒，即使使用者沒有訂閱裝置、推播失敗或手機離線也一樣。部署前請確認既有提醒設定。

本機使用 `npm run db:local` 和 `npm run dev`。在 .env.local 加入測試用 VAPID_PUBLIC_KEY 才能註冊裝置。本機 Vite 不執行背景排程。用 `npm run test:db` 測試隔離資料庫與模擬發送。

## 正式部署

在 GitHub Actions 設定以下值。VAPID 金鑰使用同一組 P-256 金鑰對。請保留私鑰備份，換公鑰會讓現有裝置需要重新訂閱。

| 名稱              | 位置      | 內容                                              |
| ----------------- | --------- | ------------------------------------------------- |
| VAPID_SUBJECT     | Variables | 維護者的 mailto 聯絡地址或 HTTPS 網址             |
| VAPID_PRIVATE_KEY | Secrets   | 32 位元組私鑰，採無填充 base64url                 |
| VAPID_PUBLIC_KEY  | Variables | 最後加入，65 位元組未壓縮公鑰，採無填充 base64url |

Cloudflare 部署 token 需要能管理此帳號的 Pages、Workers Scripts 和 D1。推送 main 時 CI 驗證金鑰，套用尚未執行的 D1 migrations，部署 risklens-monitor 再部署 Pages。私鑰只供排程 Worker 使用。未提供公鑰時 CI 跳過監控部署。移除 GitHub 變數不會停止已部署的排程，停用時需移除 Worker 的 Cron Trigger。

## 裝置驗證

1. 在 iPhone 上從 Safari 加入主畫面，由主畫面開啟並登入。在首次設定或設定頁選「允許推播」並同意，確認顯示「此裝置已開啟推播」。
2. 使用測試帳號開啟有有效點位的提醒。檢查 Worker 的排程記錄及通知中心，確認裝置收到通知、點入後開啟通知中心、觸發的那一邊自動關閉。
3. 從設定頁關閉該裝置推播。其他裝置不受影響。推播服務接受請求不代表裝置已顯示通知。

## 監控範圍

台股、美股按當地週一至週五一般盤中每 5 分鐘檢查，加密貨幣全天每 15 分鐘檢查。每輪依市場和代號共用一次區間讀取，備援來源和分頁可能產生多個 HTTP 請求。

預設採用 Yahoo Finance 的完整一分鐘 K 線和區間內最近成交，停損看最低價，停利看最高價。若同一區間同時穿越兩個點位，兩邊會各自通知一次。美股若設定 ALPACA_KEY_ID 和 ALPACA_SECRET_KEY，則改用 v1 交易日曆和 Alpaca IEX 逐筆成交。

每一邊只檢查該次開啟或變更點位之後的資料。分鐘內開啟時，略過跨越設定時間的那根 K 線，仍可採用有確切時間的後續成交。分鐘資料的時間代表該分鐘起點。若收盤成交時間比來源標示的收盤時間晚 5 秒以內，歸入收盤時刻。行情延遲、缺漏及分頁限制仍可能造成漏報。此功能只提醒，不下單。推播顯示標的代號、觸發價與設定價，不含持有數量或持倉總額。觸發價為檢查區間觀測到的價格，不代表實際成交價。

背景排程在查詢行情前套用 server/market-window.ts 的靜態日曆，涵蓋台股 2026–2027 年、美股 2026–2028 年。美股提早收盤日保留紐約時間 13:00 最後一次檢查。每年請依證交所與 NYSE 公告補齊下一年度並重新部署。未涵蓋的年份仍依平日一般時段執行，臨時休市不會自動更新。美股有設定 Alpaca 時另核對其日曆。手動更新報價不受此限制。

## 測試手機推播

登入後從設定開啟手機推播，再按「發送測試推播」。Pages 驗證登入和來源，透過 MONITOR 服務繫結交由 risklens-monitor 核對訂閱並簽署，只送到當前裝置。請保持 Worker 無公開路由。每個帳號每 30 秒可測試一次，通知中心保留最近一次推播服務接受的測試，不代表裝置已顯示。預覽帳號只產生本機訊息。

本機測試實際發送時，在 .env.local 設定獨立測試用 VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY 及 VAPID_SUBJECT，執行 npm run db:local 後重啟 Vite。正式環境由 CI 加入服務繫結，私鑰只放在排程 Worker。

## 持倉與已讀同步

登入後在 App 回到前景、網路恢復、收到推播或前景每五分鐘查詢一次。沿用儲存持倉時的 revision，沒有異動只傳回 revision 及未讀狀態。背景不輪詢，離開編輯視窗或設定後會再檢查。手動更新報價仍會重新取得行情。

鈴鐺反映最近 100 筆觸價通知和最後一次測試通知。開啟通知中心並成功取得清單後，僅將該次傳回的紀錄標為已讀。其他裝置下次同步時會更新紅點。首次套用 0012_inbox.sql 時，既有紀錄保留並視為已讀。點擊新推播後會開啟對應詳情，若紀錄不在清單中則顯示通知中心。

## 新聞推播設定

`wrangler.monitor.json` 的 `NEWS_ENABLED` 已設定為字串 `"true"`。推送 main 後，CI 先套用 D1 遷移再部署 Worker。排程依各帳號的訂閱和通知設定執行。暫停時改回 `"false"` 再部署，不影響價格通知及手動取得新聞。正式環境需配置 VAPID、D1、AI、NEWS_SEC_CONTACT 及 NEWS_UNZOI_KEY。

- 首次新增持倉會自動訂閱。既有持倉不回填。使用者可以從個股訂閱調整，或在通知設定關閉個股訊息。
- 排程先執行價格監控。台股在台北時間 08:30、美股在紐約時間 09:00 執行，沿用交易日曆。加密貨幣跟隨選定市場的交易日，或按帳號最近儲存的時區每日執行。每日時間以接下來第一個五分鐘刻度為準，例如 08:28 會在 08:30 執行。
- 可在 Worker 設定已授權的 RSS 2.0 來源，優先於下列官方資料。美股、台股和加密貨幣分別使用 `NEWS_RSS_US`、`NEWS_RSS_TW`、`NEWS_RSS_CRYPTO`，每個值是包含 `{symbol}` 的固定 HTTPS 網址，例如 `https://publisher.example/rss/us/{symbol}`。含金鑰的網址只放在 Worker Secret。沒有 RSS 或可用官方來源的市場會跳過，不發空白推播。
- 每筆需有標題、HTTPS 原文連結及發布時間。以訂閱代號或名稱比對標題，取近 24 小時最多三篇，依標題和網址去重。同批相同標的共用查詢與報價，相同語言共用摘要。標題未提到標的的報導可能被略過。
- 啟用前確認供應商授權涵蓋自動查詢、標題摘要、推播與快照保存。[Google 新聞爬取規則](https://news.google.com/robots.txt) 沒有開放一般自動用戶端抓取 RSS，依 [Google 服務條款](https://policies.google.com/terms?hl=zh-TW) 不預設使用該來源。
- Workers AI 使用 [Llama 3.3 70B](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/)，只傳新聞標題，不傳帳號、持倉或成本。AI 失敗仍保留新聞及連結，行情查詢失敗則不顯示現價與價差。部署前以正式來源確認相關性、帳號配額與每批成本。
- 使用 `sh scripts/with-node.sh node_modules/.bin/tsx scripts/check-news-ai.js` 重測 [Cloudflare 結構化輸出](https://developers.cloudflare.com/workers-ai/features/json-mode/)。這會消耗真實 AI 額度，僅傳三則虛構標題，各測一次中英文，不使用正式 D1。首輪成功測試中文約 16.39 Neurons，英文約 15.95 Neurons。實際用量隨輸出長度變動，請核對 [計費說明](https://developers.cloudflare.com/workers-ai/platform/pricing/) 與帳號儀表板。
- 自動排程每個帳號、每個市場、每個排程日期只建立一則紀錄。推播只帶市場標題與紀錄 ID。通知中心列出最近 30 則新聞，點開時依帳號讀取歷史快照。資料庫尚未設定清除期限。
- 上線驗收時確認兩個測試帳號只看到自己的訂閱，在手機點開推播後以同一筆推播紀錄核對。檢查 `news_digests.delivery`，其中 `sent` 只代表推播服務接受請求。

### 立即取得新聞

登入並開啟「設定 → 通知設定 → 個股訊息」，在「推播紀錄 → 個股訂閱」選擇標的。按「立即取得新聞」只查詢本帳號，依市場寫入推播紀錄並通知此帳號已訂閱推播的裝置。手動結果依批次分頁，不占用當天的自動排程。

- 每帳號五分鐘一次，所有市場都未設定來源或沒有訂閱時不占用次數。沒有相關新聞的市場不建立手動紀錄。
- 只有推播服務接受請求時才會顯示接受筆數，實際收件仍須在手機確認。即使沒有裝置，仍可查看已儲存的新聞。
- 正式站需要 Pages 的 MONITOR 服務綁定、Worker 端的授權來源、AI 和既有推播設定。未設定來源時不會自動改用示範內容。
- 本機 Vite 可從 `.env.local` 讀取各市場的 `NEWS_RSS_*` 來源，需重新啟動開發伺服器。本機亦可設定 `NEWS_SEC_CONTACT`。本機手動取得預設不呼叫 AI。登入 Wrangler 並設定 NEWS_LOCAL_AI=true 後重啟 Vite，可用遠端 Workers AI。本機每日上限 30 批，與正式站分開計次，共用帳號額度。體驗模式僅顯示操作提示。

### 新聞快取與用量

手動取得和自動排程共用 D1。使用者的持倉、訂閱清單及推播紀錄不寫入共用快取。

| 資料                 | 共用條件                 | 有效時間                               |
| -------------------- | ------------------------ | -------------------------------------- |
| 新聞清單（含空結果） | 同一市場、代號和來源設定 | 1 小時，顯示時仍排除超過 24 小時的新聞 |
| AI 摘要與情緒        | 相同標題及語言           | 24 小時，原文連結沿用各自報導          |

每天 UTC 00:00（台北 08:00）起算。所有帳號及市場合計，預設每天最多查詢新聞來源 25 次（`NEWS_FEED_LIMIT`）、呼叫 AI 30 批（`NEWS_AI_LIMIT`）。這是應用程式自行設定的上限。正式環境由 `wrangler.monitor.json` 設定，本機由 `.env.local` 設定。設為 0 可停止該類新請求，已快取內容仍可使用。

呼叫前會原子扣額，失敗也計次。新聞額度耗盡時，沒有可用資料的市場會跳過，歷史訊息不變。AI 額度耗盡時，保留標題、來源、原文連結和已快取的摘要。價格監控不使用上述兩項額度。

在 D1 執行下列查詢可查看最近的每日用量。

```sql
SELECT utc_day, kind, calls FROM news_usage ORDER BY utc_day DESC, kind LIMIT 14;
```

AI 呼叫次數與實際 Neurons 不等價。此上限不涵蓋獨立測試腳本、其他服務或同帳號的其他 Worker。啟用前需確認帳號方案及供應商的限額與重設時間，避免超額費用。

## 官方公告來源

- 台股按市場共用 [臺灣證券交易所上市公司每日重大訊息](https://data.gov.tw/dataset/18415) 與 [證券櫃檯買賣中心上櫃公司每日重大訊息](https://data.gov.tw/dataset/18418)，依[政府資料開放授權條款第 1 版](https://data.gov.tw/licenses)提供。每市場快取一小時。公告依台北發言時間篩選，批次更新可能延遲。連結指向資料集。
- 美股使用 [SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)。依 [SEC 存取規範](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)，在本機 .env.local 設定 `NEWS_SEC_CONTACT` 為可公開聯絡的信箱。正式站執行 `npx wrangler secret put NEWS_SEC_CONTACT --config wrangler.monitor.json` 後依提示輸入。信箱只用於 SEC 的 User-Agent。未設定信箱時停用 SEC。
- SEC 代號表共用一天，申報搜尋每檔快取一小時。每次外部查詢都計入新聞額度。僅收錄 8-K、6-K、10-Q、10-K、20-F、40-F、N-CSR、N-CSRS 及其修訂，以受理時間為準。部分 ETF 無對應代號。摘要只使用申報標題資訊。
- 每檔限最近 24 小時最多三筆，不補舊資料。預設模式下 BTC 使用 [Bitcoin Optech](https://bitcoinops.org/feed.xml) 技術週報，其他加密貨幣需提供經授權的 RSS。只保留英文週報標題、簡介和原文連結，排除 Podcast。只查到舊週報時不發空白推播。[授權](https://github.com/bitcoinops/bitcoinops.github.io/blob/master/LICENSE.txt) 隨網站提供。GDELT 曾出現 HTTP 429，正式環境預設關閉。

## 新聞查詢狀態與備援

- 若同時設定 Unzoi 和 `NEWS_GDELT=true`，當 Unzoi 連線失敗、回傳 408、429、5xx 或索引結果不完整且無可用資料，嘗試 GDELT。若主來源正常回傳零篇、授權失敗或應用程式額度已用完，不會因此啟動備援。
- 依標的區分「近 24 小時查無相關新聞」與「無法取得新聞」。前者代表已成功查詢但篩選後沒有合適內容。主來源故障且備援沒有可用文章時，不推斷為查無新聞。若仍有官方公告則保留內容並標示部分來源無法取得。
- 手動查詢另行顯示備援、額度、摘要、儲存與推播服務狀態。歷史推播內容呈現整理當下的查詢結果。

## GDELT 媒體索引（實驗功能）

本機可在 `.env.local` 設 `NEWS_GDELT=true` 後重啟 Vite，透過「立即取得新聞」測試。預設關閉。正式啟用前需確認實際資料品質、延遲、發布方授權與限流。參考 [DOC API](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) 和 [GDELT 署名要求](https://gdeltproject.org/about.html)。

- 指定 RSS 的市場沿用 RSS。其他市場以 GDELT 補充官方公告，加密貨幣可以單獨使用 GDELT。查詢只傳入公開代號與名稱，不傳帳號和持倉數量。每批最多 10 檔，從最多 100 筆結果按標題比對，熱門標的可能排擠其他標的。每檔至多保留 3 則。
- 畫面標示 GDELT 收錄時間。這是索引時間，可能晚於發布時間。僅使用標題和連結，不下載新聞內文。
- 每檔分開快取一小時，跨帳號共用。所有帳號合計每 15 秒最多送出一批，HTTP 429 後至少暫停 15 分鐘。冷卻期間跳過未快取的新查詢，不排隊重試，仍可讀取已快取結果和官方公告。大量同時到期的訂閱可能僅有首批取得媒體結果。

## Unzoi 媒體搜尋（選用）

1. 在 [Unzoi 控制台](https://console.unzoi.com/) 取得金鑰，寫入本機 `.env.local` 的 `NEWS_UNZOI_KEY`，不要加 VITE 前綴或提交金鑰。重新啟動 Vite。
2. 執行 `sh scripts/with-node.sh node --import tsx scripts/check-unzoi.js`。這會直接查台積電、Tesla、Bitcoin，最多送六次關鍵字查詢，使用服務額度，不經 D1、不呼叫 AI、不送推播。每檔只輸出近 24 小時符合標題的篇數與媒體，不代表每天都能取得三篇。
3. 確認實際相關性及[使用條款](https://www.unzoi.com/legal/terms/)後，正式環境可使用 `npx wrangler secret put NEWS_UNZOI_KEY --config wrangler.monitor.json`。移除金鑰即停止新的 Unzoi 查詢。自動排程仍由 NEWS_ENABLED 控制。

指定市場 RSS 優先。其他市場以 Unzoi 補足公告或週報，優先於 GDELT。以 [API 規格](https://api.unzoi.com/openapi.json)的 keyword 模式取得一頁，台股優先使用中文名稱，台積電不足三篇時再查 TSMC。美股 ETF（如 VOO）先查代號，再視需要補查基金名稱。SEC 代號表成功回傳但未收錄該基金時，依媒體查詢結果判斷是否有新聞。每個關鍵字查詢一次、最多 10 筆候選，傳 q、limit、from，英文另傳 language=eng。後端再排除超過 24 小時或未來的報導，沿用共用快取和每日 25 次來源總上限。應用本身的查詢每月最多 775 次（31 天），手動執行檢查腳本或其他環境另計。請核對[方案額度](https://www.unzoi.com/free-news-api/)。

保留出版來源與原文連結，推播紀錄預覽以標的代號代替媒體標題。Unzoi 僅送公開標題至 Workers AI，摘要按語言快取。收到撤稿要求時須同步清理相關快取和歷史快照。

新聞先依標題判斷投資相關性，同級再依時間排序。優先保留官方公告、財報、產能及 ETF 資金動向。以事件識別碼、標題、原文網址及地方設廠議題去重。略過可辨識的贊助網址、教學及無關比較，最多三篇。標題規則無法保證識別所有事件，也不代表新聞已經查證。

Unzoi 依關鍵字及語言共用候選清單。僅顯示符合介面語言的報導，不以其他語言補足。缺少語言標記時以標題推測，可能誤判。切換語言後請重新取得新聞，舊紀錄不回填摘要。
