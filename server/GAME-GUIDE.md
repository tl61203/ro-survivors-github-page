# 圖書館員問答服務

註冊玩家在 Wiki 的「問圖書館員」一頁發問，AI 依遊戲 Wiki 與目前角色進度回答，每段附上可以直接翻到 Wiki 條目的按鈕。

| 部分 | 位置 |
| --- | --- |
| Wiki 裡的頁面 | MOD：`ro-survivors-frontend-2026-12-02/extensions/guide/` |
| 問答服務 | `server/guide-server.mjs`、`guide-rag.mjs`（檢索與拒答）、`guide-model.mjs`（呼叫模型與審核）、`guide-account.mjs`（確認登入） |
| 知識庫 | `server/guide-corpus.json`，由 `scripts/build-guide-corpus.mjs` 從 Wiki 產生 |

## Wiki 改版後更新知識庫

```sh
npm run guide:corpus -- --check
```

這個指令比對目前的 Wiki 與已提交的知識庫，內容不同時會失敗。更新方式：

1. 執行 `npm run guide:corpus`，提交 `server/guide-corpus.json`。
2. 依下方步驟部署新的問答服務。只更新遊戲網站不會改變 AI 的知識。

知識庫保留每個條目的章節、代號與名稱，回答才能連回原處。條目改名或移除而服務尚未更新時，按鈕會停在該章節開頭。英文名稱只用來搜尋。Wiki 的試算器帶有範例數字，不列入知識庫。

## 本機試跑

不需要模型金鑰與登入，此模式直接列出找到的條目：

```sh
GUIDE_REQUIRE_MODEL=0 GUIDE_REQUIRE_ACCOUNT=0 npm run guide:server
```

另開一個終端機：

```sh
python3 serve_local.py --guide-server http://127.0.0.1:8789/
```

要使用真正的模型，設定 `GUIDE_MODEL_ENDPOINT`、`GUIDE_MODEL` 與 `GUIDE_MODEL_API_KEY_FILE`，並拿掉 `GUIDE_REQUIRE_MODEL=0`。

`npm run test:guide` 執行檢索、API、模型流程與瀏覽器測試。模型回覆由測試提供，因此不能證明正式模型的回答品質。

## 回答流程

1. 拒絕程式碼、作弊、無關主題與提示詞注入。
2. 從知識庫找出最多 8 個條目。問到自己的角色時，加上進度摘要。
3. 模型依這些條目寫成最多 4 個區塊（小標、說明、重點列表），每個區塊都要引用條目原文。引用以編號指定，伺服器核對編號後才接受。
4. 第二次模型請求檢查每項事實。未通過時修正一次，仍未通過就回覆資料不足，並列出可能相關的條目。

一題通常呼叫模型 2 次，最多 4 次，共用 18 秒。每個 IP 每分鐘最多 30 個請求，同時最多處理 4 題。

## 誰可以問、可以問幾題

只有登入的註冊玩家可以發問，訪客與匿名帳號會被拒絕。瀏覽器把登入憑證放在請求內容的 `session`，服務每次都向 `GUIDE_ACCOUNT_URL` 查驗，不儲存也不交給模型。`GUIDE_ACCOUNT_KEY` 是遊戲公開的 `sb_publishable_` 金鑰。其他人架設的分站拿不到登入憑證，頁面會改為顯示正式站連結。

| 設定 | 預設 | 用途 |
| --- | --- | --- |
| `GUIDE_ACCOUNT_DAILY_LIMIT` | 10 | 每個帳號每日題數 |
| `GUIDE_DAILY_MODEL_LIMIT` | 500 | 全站每日題數，不能取代供應商帳號的預算上限 |

- 台灣時間午夜換日。
- 沒有用到模型就拒答或查無資料的問題不計算。
- 服務出錯沒有回答時，退回玩家的題數，全站題數照算。
- 題數只存在記憶體，重新部署或重啟後會重新計算。

瀏覽器只送出問題與 [progress.js](../ro-survivors-frontend-2026-12-02/extensions/guide/progress.js) 列出的進度欄位，另附登入憑證供查驗，不含角色名稱、角色 ID 與聊天。服務不儲存問題與存檔，反向代理也不要記錄請求內容。

## 部署

正式網址為 `https://supabase.xaidating.com/game-guide/`，由聊天主機的 Caddy 轉送到只在內部網路的容器。遊戲端的網址寫在 `extensions/guide/guide-config.json`，把 `enabled` 改為 `false` 可暫停問答。

主機上的設定在 `/opt/ro-game-guide/guide.env`，欄位見 [.env.example](.env.example)。模型金鑰放在 `/opt/ro-game-guide/secrets/model-api-key`，擁有者 UID 1000、權限 0400。每版的來源放在 `/opt/ro-game-guide/releases/<版本>/`。

1. 將要部署的提交放到新的版本目錄，並把 `guide.env` 的 `GUIDE_VERSION` 改成該版本。
2. 先以同一個映像檔啟動獨立的候選容器，設定 `GUIDE_REQUIRE_ACCOUNT=0` 並只綁定 127.0.0.1，用 `npm run test:guide:live -- <候選網址>` 問 21 題真實問題，並讀過每一則回答。
3. 切換正式容器：

   ```sh
   docker compose -p ro-game-guide --env-file /opt/ro-game-guide/guide.env -f server/guide.proxy.compose.yml up -d --build --wait
   ```

4. 確認 `/game-guide/health` 的 `release`、`version`（知識庫指紋）與 `passages` 是新版，再從遊戲網址發問一次。

先更新服務，再發布遊戲網站。需要回復時，用上一版的目錄與 `GUIDE_VERSION` 重新執行同一指令。

首次架設時，先建立 `GUIDE_PROXY_NETWORK` 指定的 Docker 網路並讓 Caddy 加入，再依 [Caddyfile.guide.example](Caddyfile.guide.example) 加入路徑並 reload。容器信任 Caddy 覆寫的 `X-Ro-Client-IP`，因此不可另外對外開放連接埠。
