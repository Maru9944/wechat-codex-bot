# wechat-codex-bot

[简体中文](README.md) | **繁體中文（粵語）** | [English](README.en.md)

喺**個人微信**度直接同 [OpenAI Codex](https://github.com/openai/codex) 傾偈、叫佢做嘢。

佢係一個好細嘅橋接服務（3 個檔案、冇任何依賴）：透過微信官方嘅 iLink 機械人介面（即係微信入面「ClawBot」用緊嗰套介面）收訊息，交俾伺服器上面嘅 `codex exec` 處理，再將答案發返去你個微信。

> ⚠️ 呢個係個人項目，同騰訊、OpenAI 冇關係。iLink 介面冇公開文件，隨時可能會變；短時間內發太多訊息可能會俾微信限流（實測大約 2～3 個鐘之後會恢復）。風險請自行評估。

## 做到啲乜

- 文字、語音（微信自動轉好嘅文字）、圖片、檔案都可以發俾 Codex
- Codex 可以將圖片／檔案發返俾你（回覆入面寫 `[发送图片: 路徑]` 或者 `[发送文件: 路徑]`）
- 每段對話會自動接落去；`/new` 開新對話
- 任務做咗超過 25 秒，會先覆一句「收到」，做完再通知你；`/status` 睇進度
- 長期記憶：同佢講「記住……」，佢會寫入工作目錄嘅 `memory.md`，之後每次開新對話都會帶埋；`/记忆` 睇返
- **淨係回覆掃碼綁定嗰個人（主人）**，其他人嘅訊息一律唔理
- 收到嘅檔案留 7 日，發出去嘅檔案留 3 日，之後自動刪除
- 微信顯示唔到嘅 `[旺柴]` 呢類方括號表情，發送之前會自動換做普通 emoji

微信指令：`/new` 新對話 · `/status` 進度 · `/记忆` 長期記憶 · `/help` 說明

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
| `.env.example` | 可選設定範本（工作目錄、狀態檔位置、逾時） |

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
