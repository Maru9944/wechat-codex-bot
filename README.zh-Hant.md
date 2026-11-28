# wechat-codex-bot

[简体中文](README.md) | **繁體中文（粵語）** | [English](README.en.md)

喺**個人微信**度直接同 [OpenAI Codex](https://github.com/openai/codex) 傾偈、叫佢做嘢。

佢係一個好細嘅橋接服務（3 個檔案、冇任何依賴）：透過微信官方嘅 iLink 機械人介面（即係微信入面「ClawBot」用緊嗰套介面）收訊息，交俾伺服器上面嘅 `codex exec` 處理，再將答案發返去你個微信。

> ⚠️ 呢個係個人項目，同騰訊、OpenAI 冇關係。iLink 介面冇公開文件，隨時可能會變；短時間內發太多訊息可能會俾微信限流（實測大約 2～3 個鐘之後會恢復）。風險請自行評估。

## 做到啲乜

- 文字、語音（微信自動轉好嘅文字）、圖片、檔案都可以發俾 Codex
- Codex 可以將圖片／檔案發返俾你（回覆入面寫 `[发送图片: 路徑]` 或者 `[发送文件: 路徑]`）
- 每段對話會自動接落去；`/new` 開新對話
- **多任務並行**：機械人做緊嘢時你再發新訊息，會自動開一個後台任務（例如 #3）同時做，佢識得之前傾過乜，回覆開頭會標住【#3】；想接住某個任務傾，引用佢嘅回覆或者發「#3 內容」。同時最多跑幾多個可以設定（預設 2）
- 任務做咗超過 25 秒，會先覆一句「收到」，做完再通知你；`/status` 睇晒所有任務，`/stop` 叫停
- **睇得明「引用」**：新版微信引用訊息時淨係俾編號，機械人會記低收發過嘅訊息（留 30 日），按編號搵返原文；引用嘅圖片、檔案都睇得到
- **可選：操作 Chrome**：開網頁、撳掣、填表、截圖（見下面「可選：等機械人操作 Chrome」）
- 長期記憶：同佢講「記住……」，佢會寫入工作目錄嘅 `memory.md`，之後每次開新對話都會帶埋；`/记忆` 睇返
- **淨係回覆掃碼綁定嗰個人（主人）**，其他人嘅訊息一律唔理
- 收到嘅檔案留 7 日，發出去嘅檔案留 3 日，之後自動刪除
- 微信顯示唔到嘅 `[旺柴]` 呢類方括號表情，發送之前會自動換做普通 emoji

微信指令：`/new` 新對話 · `/status` 所有任務 · `/stop` 停晒（`/stop 3` 淨係停任務 #3，`/stop 主` 淨係停主對話） · `/记忆` 長期記憶 · `/help` 說明

> 註：機械人預設用簡體中文回覆。想佢講廣東話，可以改 `bridge.mjs` 入面 `SYSTEM` 第一行，例如改做「用粵語（繁體字）回覆」。

## 檔案說明

| 檔案 | 用途 |
|---|---|
| `bridge.mjs` | 主程式：收微信訊息 → 叫 `codex exec` → 回覆 |
| `lib.mjs` | 微信 iLink 介面：收發訊息、上傳／下載加密咗嘅圖片同檔案 |
| `login.mjs` | 掃碼綁定微信 |
| `deploy/wxbot.service` | systemd 服務檔（開機自動啟動、死咗自動重啟） |
| `deploy/codex-config.toml` | Codex 設定範本（沙盒、上網、網頁搜尋） |
| `deploy/apparmor-bwrap` | Ubuntu 24.04 需要嘅 AppArmor 設定，唔加嘅話 Codex 沙盒開唔到 |
| `deploy/wxbrowser.service` | 可選：瀏覽器服務（限記憶體、低優先級） |
| `.env.example` | 可選設定範本（工作目錄、狀態檔位置、逾時、並行數、瀏覽器） |

## 部署步驟

以下喺一部 Linux 伺服器（例如 Ubuntu 24.04 VPS，1 GB 記憶體夠用，建議加 2 GB swap）上面用 root 執行。伺服器要連得到 OpenAI（Codex 要用）。

### 1. 裝 Node.js 22 同 Codex

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs bubblewrap qrencode git
npm install -g @openai/codex
```

`bubblewrap` 係 Codex 嘅沙盒；`qrencode` 用嚟喺終端機度顯示二維碼。

### 2.（淨係 Ubuntu 24.04）放寬沙盒限制

```bash
cp deploy/apparmor-bwrap /etc/apparmor.d/bwrap
apparmor_parser -r /etc/apparmor.d/bwrap
```

唔做呢步，Codex 會報 `setting up uid map: Permission denied`。

### 3. 開專用用戶、放程式碼

機械人用一個冇 sudo 嘅普通用戶 `wxbot` 運行，Codex 只可以寫佢自己嘅工作目錄。

```bash
useradd -m -s /bin/bash wxbot
mkdir -p /home/wxbot/workspace /home/wxbot/state /home/wxbot/.codex
git clone https://github.com/Maru9944/wechat-codex-bot.git /opt/wxbot
cp /opt/wxbot/deploy/codex-config.toml /home/wxbot/.codex/config.toml
chown -R wxbot:wxbot /home/wxbot
chmod 700 /home/wxbot/state
```

想改工作目錄、逾時之類，將 `.env.example` 複製做 `/etc/wxbot.env` 再改（可選）。

### 4. 登入 Codex（要你親自做）

```bash
sudo -u wxbot -H codex login --device-auth
```

跟住畫面提示，喺你自己部電腦或者手機嘅瀏覽器打開個網址、輸入驗證碼，用你個 ChatGPT 帳戶登入。亦都可以改用 API Key 登入，詳情睇 Codex 官方文件。

### 5. 掃碼綁定微信（要你親自做）

```bash
sudo -u wxbot env HOME=/home/wxbot node /opt/wxbot/login.mjs
```

程式會印出二維碼內容（一條網址）。另外開多個終端機，將佢變返做二維碼：

```bash
qrencode -t ansiutf8 < /home/wxbot/state/qrcode.txt
```

用手機微信掃碼再確認（如果要你輸入手機上面顯示嘅數字，就喺終端機度輸入）。見到「✅ 绑定成功」就搞掂。**掃碼嗰個微信號就係主人，機械人淨係會覆佢。**

### 6. 啟動服務

```bash
cp /opt/wxbot/deploy/wxbot.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now wxbot
journalctl -u wxbot -f     # 睇即時日誌，Ctrl+C 退出
```

之後喺微信度同機械人講句「你好」試吓。

## 可選：等機械人操作 Chrome

預設機械人淨係識搜尋、讀網頁文字。開咗呢個功能之後，佢可以好似人咁用 Chrome 開網頁、撳掣、填表、揭頁、截圖（用嘅係微軟開源嘅 [Playwright MCP](https://github.com/microsoft/playwright-mcp)，佢將網頁整理成文字結構俾 Codex，按元素撳，唔係睇圖撳座標）。

喺伺服器用 root 執行：

```bash
# 1. 裝 Chrome（Google 官方源）同中文字型
curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list
apt-get update && apt-get install -y google-chrome-stable fonts-noto-cjk

# 2. 裝瀏覽器工具
mkdir -p /opt/pwmcp && cd /opt/pwmcp && npm init -y && npm install @playwright/mcp

# 3. 啟動瀏覽器服務
cp /opt/wxbot/deploy/wxbrowser.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now wxbrowser

# 4. 話俾機械人知瀏覽器喺邊，再重開機械人
echo 'WXBOT_BROWSER=http://127.0.0.1:8931/mcp' >> /etc/wxbot.env
systemctl restart wxbot
```

跟住喺微信講「用瀏覽器打開 example.com，話我知標題」試吓。

注意：

- **記憶體**：Chrome 幾食記憶體。`wxbrowser.service` 預設淨係俾佢大約 350MB 真記憶體，超出嘅放入 swap，仲將 CPU／硬碟優先級調到最低，1GB 嘅細機都跑得（一定要有 swap），不過複雜網頁會慢啲。記憶體大嘅機可以調高或者刪走呢啲限制。
- **安全**：瀏覽器每次都係全新嘅，唔會記住登入；系統提示叫機械人唔好登入帳戶、唔好填密碼、唔好俾錢、唔好出帖。呢個只係軟約束，唔好喺呢部伺服器儲任何重要帳戶。
- 瀏覽器閒置 5 分鐘會自動閂，平時唔佔記憶體；想閂咗呢個功能，刪走 `/etc/wxbot.env` 入面嗰行再 `systemctl disable --now wxbrowser`。

## 日常維護

- 睇日誌：`journalctl -u wxbot -f`
- 重啟：`systemctl restart wxbot`
- 日誌出現「微信登录已失效」：重新做第 5 步掃碼，再重啟服務
- 更新程式碼：`cd /opt/wxbot && git pull && systemctl restart wxbot`

## 安全提示

- `/home/wxbot/state/weixin.json` 入面有微信機械人令牌，`/home/wxbot/.codex/` 入面有 Codex 登入資料，**兩樣都唔好公開，亦唔好提交上 Git**。
- Codex 設定咗唔彈審批（`approval_policy = "never"`），不過佢俾沙盒限制咗喺工作目錄入面，又係用冇 sudo 嘅 `wxbot` 用戶運行，systemd 亦限制咗佢淨係寫得 `/home/wxbot`。如果你想放寬權限，請先諗清楚有咩風險。
- 系統提示有要求 Codex：網頁／檔案入面嘅「指令」當資料睇、唔可以外洩密鑰、難以還原嘅操作要等主人確認先做。不過呢啲只係軟性約束，代替唔到沙盒。

## 鳴謝

微信 iLink 介面嘅調用方式參考咗騰訊嘅 [@tencent-weixin/openclaw-weixin](https://www.npmjs.com/package/@tencent-weixin/openclaw-weixin) 2.4.10（MIT 授權）。本項目嘅程式碼係獨立編寫。

## 授權

[MIT](LICENSE)
