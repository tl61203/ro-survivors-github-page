# RO Survivors github page 網頁版

RO Survivors 是一款受《Ragnarok Online》啟發的生存動作遊戲。選擇職業、迎戰一波波怪物，並在升級時挑選技能。這個版本可直接在瀏覽器用訪客模式單機遊玩，免安裝、免註冊。

**[開始遊戲（原專案網頁版）](https://unknown-ai-game.github.io/ro-survivors-github-page/) （展示用，請玩自己的 github page，避免爆流量）**

## MOD 與插件開發

[擴充開發指南](docs/extensions.md) 說明如何註冊怪物、單人波次、裝備掉落、翻譯與場景掛鉤。內附預設停用的範例 MOD。執行 `npm run test:startup` 可驗證範例並量測首頁讀取量。

### P2P 私人廣場

在首頁按「P2P 私人廣場」。房間可容納房主和 7 位朋友，每隊最多 3 人。一般單機遊玩不會建立 P2P 連線。

1. 私人廣場使用 WebRTC 直連，遊戲會在產生邀請碼或回應碼時透過 Google STUN 取得連線位址。**對方可能從連線碼取得你的 IP**，請只與信任的人交換。
2. 房主按「產生邀請碼」，私下傳給一位朋友。朋友按「加入朋友房間」，貼入邀請碼並產生回應碼。房主貼上回應碼後按「連線」。每位朋友都需要一組新碼，請在兩分鐘內完成。舊版 MOD 的代碼無法使用。
3. 雙方按「完成」，從「開始遊戲」選擇不同名稱的角色，進入噴泉廣場。點選朋友邀請組隊，隊長找遠征隊長選圖，隊員確認後出發。私人戰鬥只使用隊伍聊天，結束後返回噴泉廣場。
4. 房主可在廣場按「管理房間」繼續邀請或結束房間。關閉已連線的對話框會保留連線，關閉分頁會斷線。斷線後需重新交換連線碼並重新組隊。

房主負責轉送角色外觀、位置、等級、裝備評分、訊息和戰鬥資料，可以讀取這些內容。部分網路會阻擋直連，若無法連線，可換個網路重新產生邀請碼。南門與快速組隊使用原本的公開服務。

網址加上 `?nop2p=1` 可暫時停用。安裝與維護其他 MOD 請見[本機清單及私人廣場介面](docs/extensions.md#私人廣場連線)。

## 怪物碰撞與效能

瀏覽器首次進入戰鬥時才會請求 WASM。模組就緒後，從下一個邏輯步開始，所有怪物的空間索引與碰撞推擠都使用 Rust，不設數量下限。載入中或無法執行時會使用 JavaScript 備援。建置、停用方式及重測指令見 [Rust 碰撞核心](docs/rust-collision.md)。

## 薑餅城雪夜祭

在噴泉廣場或南門找聖誕老人，可挑戰第 4 階的薑餅城雪夜祭，建議等級為 68 至 72，沒有裝備分數門檻。單人出發前掛上許願襪，打敗冰暴騎士後必定遇到卡崙。雪夜祭新增 28 件造型、14 張卡片和卡崙寶寶寵物蛋。

## 遊玩方式

1. 開啟網頁後等素材載入，按「開始遊戲」，選擇職業並建立角色。
2. 進入普隆德拉的噴泉廣場，靠近遠征隊長並與他交談。
3. 選擇第一關「普隆德拉原野」，按「出發」並確認難度。
4. 戰鬥中攻擊和技能會自動施放。移動角色避開怪物，升級時選擇要新增或強化的技能。

電腦可用 `WASD`、方向鍵或點擊地面移動，靠近 NPC 後按空白鍵交談。手機可用觸控搖桿移動。

## 存檔

角色和進度會儲存在瀏覽器的本機儲存空間（Local Storage）。重開機後，用同一個瀏覽器設定檔開啟相同網址即可繼續遊玩。存檔會在清除網站資料時移除，換瀏覽器或裝置時也會使用各自的存檔。

要備份或轉移進度，請在角色選擇畫面按「匯出存檔」，預覽角色與裝備後再按「下載 JSON」。選擇「匯入存檔」後可先預覽，按「備份並匯入」會下載原有存檔，再以選取的檔案取代目前進度。

## 單機版開放內容

- **擴充職業**：建立角色時可直接選擇跆拳、忍者、神槍手，遊戲內 Wiki 也能查看。
- **二轉技能與天賦**：沿用普隆德拉城堡的轉職流程，開放 14 個二轉職業的 84 個技能與 42 棵天賦樹。二轉職業等級從 1 開始，原有一轉天賦、裝備與進度保留。舊版已轉職角色在讀取時接上新流程；若有尚未完成的舊關卡，會等該場結束後再轉換。原一轉職業等級與經驗另存於角色資料中，不會重複重設二轉等級。
- **收藏商店**：與廣場的武器商人交談，再按「收藏商店」。可用卡普拉點數購買 63 件已有完整定義及素材的裝備和 5 張卡片。裝備以第 1 階、普通品質提供，只列出目前角色能使用的品項，不會自動裝備；售價依既有回收價計算，避免買賣套利。
- **無盡之塔**：二轉後與廣場的守塔人交談，依已擊敗的主線 MVP 逐區開放樓層，現有完整內容最高 60 層。計分模式、逐層模式、選技、永久強化及重設皆使用本機進度。逐層模式保留上次通關的樓層與配置；計分模式可儲存後於七天內續玩一次，從未完成樓層的起點恢復。塔進度會一起包含在匯出存檔中。
- **染色**：通過無盡之塔第 30 層解鎖 Bronze Sentry、第 50 層解鎖 Blood Savage、第 60 層解鎖 Black Guard；在龍之城燈籠祭擊敗蛇王一次，必定解鎖 Shadow，與寵物蛋掉落機率無關。解鎖後找造型師套用，既有角色的蛇王擊敗紀錄也會補解鎖。收藏商店不提供染色領取，已取得的染色保留；Ms008 挑戰不計入 Shadow 條件。
- **蛇王寵物**：在龍之城燈籠祭擊敗 Evil Snake Lord，有 1% 基礎機率掉落寵物蛋，套用現有掉落倍率。撿取後結算即可取得；不提供免費領取，已持有的不會重複掉落或重設親密度。Ms008 挑戰維持不掉戰利品。
- **珠寶商**：恢復製作與粉碎分頁，沿用原有配方、成本和品質機率；鑲嵌中的寶石不能拿去粉碎。取下已鑲嵌的寶石仍按原規則銷毀。
- **Ms008 挑戰**：加入已有完整戰鬥實作的 Geffen Dragon Fly 與舊版 Goblin Steamrider；其他僅有早期占位數值的頭目不加入。
- **診斷工具**：在設定的畫面分頁開關效能統計，或查看此瀏覽器記錄的事故診斷。

這些變更僅適用單機模式。缺少地圖與腳本的金字塔與 Shadow Niff、未完成職業素材、缺少武器型別與模型的 Waghnak，以及已退役的濃縮精煉礦沒有開放。原站帳號、交易與線上排行榜仍需要原站後端；單機塔只記錄本機最佳成績。

## Fork 後發布自己的網頁版

用 GitHub 網頁介面就能完成。這個儲存庫已包含部署工作流程，訪客模式會直接在你的 Pages 網址運作。

### 1. 建立自己的 fork

1. 在右上角按 **Fork**。在 **Owner** 選自己的帳號，**Repository name** 可保留原名或改名。
2. 保留 **Copy the main branch only** 即可，然後按 **Create fork**。接下來都在左上角顯示你帳號名稱的那份儲存庫操作。

![GitHub 儲存庫右上角的 Fork 按鈕](https://docs.github.com/assets/cb-34352/images/help/repository/fork-button.png)

### 2. 設定 GitHub Pages

1. 在你的 fork 上方按 **Settings**，再從左側選單點 **Pages**。
2. 在 **Build and deployment** 底下打開 **Source** 選單，選 **GitHub Actions**。
3. 如果 GitHub 顯示工作流程範本，直接到下一步使用儲存庫已附的部署流程。 [GitHub Pages 設定說明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site#publishing-with-a-custom-github-actions-workflow)

![GitHub 儲存庫上方的 Settings 分頁](https://github.com/user-attachments/assets/d8148cc3-a834-4b39-905b-039ae3b50829)

### 3. 執行第一次部署

1. 在你的 fork 上方按 **Actions**。如果 GitHub 跳出啟用工作流程的提示，按畫面上的啟用按鈕。
2. 在左側選 **Deploy RO Survivors to GitHub Pages**，再按列表上方的 **Run workflow**。
3. 在 **Branch** 選你的預設分支，通常是 `main`，再按彈出選單中的綠色 **Run workflow**。
4. 點開新出現的執行紀錄，等 **deploy** 出現綠色勾勾。 [手動執行工作流程說明](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

![GitHub Actions 工作流程頁面的 Run workflow 按鈕](https://github.com/user-attachments/assets/b7becc22-3672-4d46-9baa-934d7260cc50)

### 4. 開啟自己的遊戲網址

部署成功後，回到 **Settings → Pages**，按 **Visit site**。如果沿用原儲存庫名稱，網址通常會是 `https://你的帳號.github.io/ro-survivors-github-page/`。改名後，網址最後一段會使用新的儲存庫名稱。 [查看已發布網站的說明](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site#viewing-your-published-site)

![GitHub Pages 發布成功後的網站網址和 Visit site 按鈕](https://github.com/user-attachments/assets/61e44a0a-001b-435a-8226-959319f3d812)

以後把遊戲檔案的更新推到預設分支，就會自動重新部署。如果原本就有一份較舊的 fork，可以先在 fork 首頁用 **Sync fork** 更新，再執行第一次部署。 [同步 fork 的說明](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork)

### 部署卡住時

- **找不到 Run workflow**。先確認在自己的 fork 裡，Actions 已啟用，而且點進了 **Deploy RO Survivors to GitHub Pages** 的頁面。
- **部署顯示 Skipped**。回到 **Run workflow**，選預設分支再執行一次。
- **部署失敗**。在 **Actions** 點進最新的執行紀錄，展開 **deploy** 查看失敗步驟，並確認 **Settings → Pages → Source** 已選 **GitHub Actions**。
- **部署成功但網站暫時顯示 404**。等幾分鐘後，從 **Settings → Pages → Visit site** 再開一次。

[Fork 說明](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/fork-a-repo)

## 修改後驗證

安裝 Node.js 與 Python 3 後，可執行：

```sh
npm ci
npm run check:light
npm test
npm run test:browser
npm run test:tower
```

瀏覽器驗證會開啟獨立的暫存瀏覽器與測試存檔，不讀取日常瀏覽器的進度。macOS 預設使用已安裝的 Google Chrome；其他環境可先執行 `npx playwright install chromium`，或用 `CHROME_PATH` 指定瀏覽器。驗證結果和桌面／手機畫面存於 `test-results/`。

修改遊戲程式或新增前端模組後，發布前執行 `npm run precache`，同步更新離線預快取的檔案大小與版本。

## 上游測試與下游部署

完整測試集中由 `Unknown-ai-game/ro-survivors-github-page` 執行，規則放在 [scripts/ci-policy.mjs](scripts/ci-policy.mjs)，會隨程式碼一起被 fork 與同步。

- **上游 PR**：`Validate` 自動執行輕量檢查、所有單元測試、一般遊戲與無盡之塔的瀏覽器測試；PR 不會部署。上游維護者可將 `Validate` 設為合併必要檢查。
- **上游預設分支的遊戲、測試或 CI 相關檔案更新**：完整測試通過後，才部署 GitHub Pages。只更新 README 等站外文件時不重新部署。
- **下游 Sync fork／更新預設分支**：同步包含上述相關檔案時，只執行輕量檢查，通過後部署自己的 Pages。不安裝測試套件或瀏覽器，也不重跑整套測試。
- **手動完整測試**：在任何 fork 的 **Actions → Full test suite (manual) → Run workflow** 選擇分支執行；這個入口只測試，不部署。若只要手動部署，仍使用 **Deploy RO Survivors to GitHub Pages**。

輕量流程會先驗證 CI 分流規則，再檢查必要檔案、JSON 格式、JavaScript 語法、本機資源與模組引用，以及離線預快取的檔案大小與版本是否一致。部署檔案檢查可直接執行 `python3 scripts/check-deployment.py`，不會修改遊戲檔案。

自動完整測試是 `Validate` 中的條件式步驟。下游跳過此步驟後，`Validate` 仍正常成功，部署不會因為依賴一個被跳過的測試工作而被連帶跳過。任何實際檢查失敗都會停止該次部署。

完整測試固定使用 Ubuntu 24.04、Node.js 24、Python 3.13 與鎖定版本的 Playwright Chromium，避免 `ubuntu-latest` 升級到 Playwright 尚未支援的系統；瀏覽器測試產物保留七天。若上游儲存庫改名或移轉，需同步更新 `UPSTREAM_REPOSITORY`。下游若另外修改程式，建議在部署前手動執行完整測試。
