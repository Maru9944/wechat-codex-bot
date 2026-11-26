# wechat-codex-bot

[简体中文](README.md) | [繁體中文（粵語）](README.zh-Hant.md) | **English**

Chat with [OpenAI Codex](https://github.com/openai/codex) and give it tasks right from your **personal WeChat**.

It is a tiny bridge service (3 files, zero dependencies): it receives messages through WeChat's official iLink bot API (the same API used by "ClawBot" inside WeChat), hands them to `codex exec` on your server, and sends the answer back to your WeChat.

> ⚠️ This is a personal project, not affiliated with Tencent or OpenAI. The iLink API is undocumented and may change at any time. Sending many messages in a short time may get you rate-limited by WeChat (in testing it recovered after about 2–3 hours). Use at your own risk.

## Features

- Send Codex text, voice messages (as WeChat's automatic transcription), images and files
- Codex can send images / files back (by writing `[发送图片: path]` or `[发送文件: path]` on its own line in the reply)
- Conversations continue automatically; `/new` starts a fresh one
- If a task takes longer than 25 seconds, the bot first replies "received" and notifies you when done; `/status` shows progress
- Long-term memory: say "remember …" (记住…) and it is written to `memory.md` in the working directory and included in every new conversation; `/记忆` shows it
- **Only replies to the person who scanned the QR code (the owner)**; messages from anyone else are ignored
- Received files are kept for 7 days and sent files for 3 days, then deleted automatically
- Bracket emoticons such as `[旺柴]`, which WeChat does not render when sent by a bot, are converted to regular emoji

WeChat commands: `/new` new conversation · `/status` progress · `/记忆` memory · `/help` help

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
| `.env.example` | Optional settings template (working directory, state file, timeout) |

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
