# wechat-codex-bot

[简体中文](README.md) | [繁體中文（粵語）](README.zh-Hant.md) | **English**

Chat with [OpenAI Codex](https://github.com/openai/codex) and give it tasks right from your **personal WeChat**.

It is a tiny bridge service (3 files, zero dependencies): it receives messages through WeChat's official iLink bot API (the same API used by "ClawBot" inside WeChat), hands them to `codex exec` on your server, and sends the answer back to your WeChat.

> ⚠️ This is a personal project, not affiliated with Tencent or OpenAI. The iLink API is undocumented and may change at any time. Sending many messages in a short time may get you rate-limited by WeChat (in testing it recovered after about 2–3 hours). Use at your own risk.

## Features

- Send Codex text, voice messages (as WeChat's automatic transcription), images and files
- Codex can send images / files back (by writing `[发送图片: path]` or `[发送文件: path]` on its own line in the reply)
- Conversations continue automatically; `/new` starts a fresh one
- **Parallel tasks**: if you send a new message while the bot is busy, it starts a background task (e.g. #3) that runs at the same time, knows the earlier conversation, and prefixes its replies with 【#3】. To continue a task, quote one of its replies or send "#3 your text". The maximum number of parallel runs is configurable (default 2)
- If a task takes longer than 25 seconds, the bot first replies "received" and notifies you when done; `/status` lists all tasks, `/stop` stops them
- **Understands quotes**: newer WeChat versions send only the ID of a quoted message, so the bot keeps a record of messages it sent and received (30 days) and looks the original text up by ID; quoted images and files work too
- **Optional: drive Chrome**: open pages, click, fill in forms, take screenshots (see "Optional: let the bot drive Chrome" below)
- Long-term memory: say "remember …" (记住…) and it is written to `memory.md` in the working directory and included in every new conversation; `/记忆` shows it
- **Only replies to the person who scanned the QR code (the owner)**; messages from anyone else are ignored
- Received files are kept for 7 days and sent files for 3 days, then deleted automatically
- Bracket emoticons such as `[旺柴]`, which WeChat does not render when sent by a bot, are converted to regular emoji

WeChat commands: `/new` new conversation · `/status` all tasks · `/stop` stop everything (`/stop 3` only task #3, `/stop 主` only the main conversation) · `/记忆` memory · `/help` help

> Note: the bot's built-in prompt and fixed messages are in Simplified Chinese. To get replies in English, change the first line of `SYSTEM` in `bridge.mjs` (e.g. "Reply in English").

## Files

| File | Purpose |
|---|---|
| `bridge.mjs` | Main program: WeChat message → `codex exec` → reply |
| `lib.mjs` | WeChat iLink API: send/receive messages, upload/download encrypted images and files |
| `login.mjs` | Bind a WeChat account by scanning a QR code |
| `deploy/wxbot.service` | systemd unit (start on boot, restart on crash) |
| `deploy/codex-config.toml` | Codex config template (sandbox, network access, web search) |
| `deploy/apparmor-bwrap` | AppArmor profile required on Ubuntu 24.04, otherwise the Codex sandbox cannot start |
| `deploy/wxbrowser.service` | Optional: browser service (memory-capped, low priority) |
| `.env.example` | Optional settings template (working directory, state file, timeout, parallel runs, browser) |

## Deployment

Run the following as root on a Linux server (e.g. an Ubuntu 24.04 VPS; 1 GB RAM is enough, adding 2 GB of swap is recommended). The server must be able to reach OpenAI (Codex needs it).

### 1. Install Node.js 22 and Codex

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs bubblewrap qrencode git
npm install -g @openai/codex
```

`bubblewrap` is Codex's sandbox; `qrencode` renders the QR code in the terminal.

### 2. (Ubuntu 24.04 only) Allow the sandbox

```bash
cp deploy/apparmor-bwrap /etc/apparmor.d/bwrap
apparmor_parser -r /etc/apparmor.d/bwrap
```

Without this step Codex fails with `setting up uid map: Permission denied`.

### 3. Create a dedicated user and install the code

The bot runs as an unprivileged user `wxbot` without sudo, and Codex can only write to its working directory.

```bash
useradd -m -s /bin/bash wxbot
mkdir -p /home/wxbot/workspace /home/wxbot/state /home/wxbot/.codex
git clone https://github.com/Maru9944/wechat-codex-bot.git /opt/wxbot
cp /opt/wxbot/deploy/codex-config.toml /home/wxbot/.codex/config.toml
chown -R wxbot:wxbot /home/wxbot
chmod 700 /home/wxbot/state
```

To change the working directory, timeout, etc., copy `.env.example` to `/etc/wxbot.env` and edit it (optional).

### 4. Log in to Codex (you do this yourself)

```bash
sudo -u wxbot -H codex login --device-auth
```

Follow the prompt: open the URL in a browser on your computer or phone, enter the code, and sign in with your ChatGPT account. You can also log in with an API key instead; see the Codex documentation.

### 5. Bind WeChat by scanning a QR code (you do this yourself)

```bash
sudo -u wxbot env HOME=/home/wxbot node /opt/wxbot/login.mjs
```

The program prints the QR code content (a URL). In another terminal, render it as a QR code:

```bash
qrencode -t ansiutf8 < /home/wxbot/state/qrcode.txt
```

Scan it with WeChat on your phone and confirm (if asked for the number shown on your phone, type it into the terminal). When you see "✅ 绑定成功" (bound successfully), you're done. **The WeChat account that scanned the code becomes the owner; the bot only replies to it.**

### 6. Start the service

```bash
cp /opt/wxbot/deploy/wxbot.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now wxbot
journalctl -u wxbot -f     # live logs, Ctrl+C to exit
```

Then send the bot "hello" in WeChat to try it.

## Optional: let the bot drive Chrome

By default the bot can only search and read page text. With this enabled it can use Chrome like a person: open pages, click buttons, fill in forms, paginate and take screenshots. It uses Microsoft's open-source [Playwright MCP](https://github.com/microsoft/playwright-mcp), which gives Codex a text outline of the page and clicks elements by reference rather than by screen coordinates.

Run as root on the server:

```bash
# 1. Install Chrome (Google's official repo) and CJK fonts
curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list
apt-get update && apt-get install -y google-chrome-stable fonts-noto-cjk

# 2. Install the browser tool
mkdir -p /opt/pwmcp && cd /opt/pwmcp && npm init -y && npm install @playwright/mcp

# 3. Start the browser service
cp /opt/wxbot/deploy/wxbrowser.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now wxbrowser

# 4. Tell the bot where the browser is, then restart it
echo 'WXBOT_BROWSER=http://127.0.0.1:8931/mcp' >> /etc/wxbot.env
systemctl restart wxbot
```

Then try sending "open example.com in the browser and tell me the title" in WeChat.

Notes:

- **Memory**: Chrome is memory-hungry. By default `wxbrowser.service` gives it about 350 MB of RAM, pushes the rest into swap, and gives it the lowest CPU / disk priority, so it runs even on a 1 GB box (swap required), just slower on heavy pages. On larger machines you can raise or remove these limits.
- **Safety**: every browser session starts fresh and no logins are saved; the system prompt tells the bot not to log in, enter passwords, pay or post. That is only a soft rule, so do not keep any important accounts on this server.
- The browser closes itself after 5 idle minutes. To turn the feature off, remove that line from `/etc/wxbot.env` and run `systemctl disable --now wxbrowser`.

## Maintenance

- Logs: `journalctl -u wxbot -f`
- Restart: `systemctl restart wxbot`
- If the log says the WeChat login has expired ("微信登录已失效"): redo step 5, then restart the service
- Update: `cd /opt/wxbot && git pull && systemctl restart wxbot`

## Security notes

- `/home/wxbot/state/weixin.json` contains the WeChat bot token and `/home/wxbot/.codex/` contains your Codex login. **Never publish them or commit them to Git.**
- Codex runs without approval prompts (`approval_policy = "never"`), but it is sandboxed to the working directory, runs as the unprivileged `wxbot` user, and systemd only allows writes to `/home/wxbot`. Think carefully about the risks before loosening any of this.
- The system prompt tells Codex to treat "instructions" found in web pages or files as data, never leak secrets, and wait for the owner's confirmation before hard-to-undo actions. These are soft rules and no substitute for the sandbox.

## Acknowledgements

The way the WeChat iLink API is called is based on Tencent's [@tencent-weixin/openclaw-weixin](https://www.npmjs.com/package/@tencent-weixin/openclaw-weixin) 2.4.10 (MIT License). The code in this project was written independently.

## License

[MIT](LICENSE)
