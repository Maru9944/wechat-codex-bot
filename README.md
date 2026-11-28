# wechat-codex-bot

**简体中文** | [繁體中文](README.zh-Hant.md) | [English](README.en.md)

在**个人微信**里直接和 [OpenAI Codex](https://github.com/openai/codex) 聊天、派活。

它是一个很小的桥接服务（3 个文件、零依赖）：通过微信官方的 iLink 机器人接口（就是微信里「ClawBot」用的那套接口）收消息，交给服务器上的 `codex exec` 处理，再把回答发回你的微信。

> ⚠️ 这是个人项目，与腾讯、OpenAI 无关。iLink 接口没有公开文档，随时可能变化；短时间发大量消息可能被微信限流（实测约 2～3 小时后恢复）。请自行评估风险。

## 能做什么

- 文字、语音（微信自动转的文字）、图片、文件都能发给 Codex
- Codex 能把图片 / 文件发回给你（回复里写 `[发送图片: 路径]` 或 `[发送文件: 路径]`）
- 每个对话自动续接；`/new` 开新对话
- **多任务并行**：机器人正在做事时你再发新消息，会自动开一个后台任务（例如 #3）同时做，它知道之前聊过什么，回复开头标着【#3】；想接着某个任务聊，引用它的回复或发「#3 内容」。同时最多跑几个可以设置（默认 2）
- 任务超过 25 秒先回一句「收到」，做完再通知；`/status` 查看所有任务，`/stop` 叫停
- **能看懂「引用」**：新版微信引用消息时只给编号，机器人会把收发过的消息记下来（保留 30 天），按编号查回原文；引用的图片、文件也能看
- **可选：操作 Chrome**：打开网页、点按钮、填表、截图（见下文「可选：让机器人操作 Chrome」）
- 长期记忆：跟它说「记住……」，会写进工作目录的 `memory.md`，以后每次新对话都会带上；`/记忆` 查看
- **只回复扫码绑定的那个人（主人）**，其他人的消息一律忽略
- 收到的文件保留 7 天，发出去的文件保留 3 天，之后自动删除
- 微信不显示的 `[旺柴]` 这类方括号表情，发送前自动换成普通 emoji

微信指令：`/new` 新对话 · `/status` 所有任务 · `/stop` 全部停止（`/stop 3` 只停任务 #3，`/stop 主` 只停主对话） · `/记忆` 长期记忆 · `/help` 说明

> 注：机器人默认用简体中文回复。想让它用粤语、英文等回复，改 `bridge.mjs` 里 `SYSTEM` 的第一行即可，例如改成「用粤语（繁体字）回复」。

## 文件说明

| 文件 | 作用 |
|---|---|
| `bridge.mjs` | 主程序：收微信消息 → 调 `codex exec` → 回复 |
| `lib.mjs` | 微信 iLink 接口：收发消息、上传/下载加密图片文件 |
| `login.mjs` | 扫码绑定微信 |
| `deploy/wxbot.service` | systemd 服务文件（开机自启、崩溃自动重启） |
| `deploy/codex-config.toml` | Codex 设置模板（沙盒、联网、网页搜索） |
| `deploy/apparmor-bwrap` | Ubuntu 24.04 需要的 AppArmor 配置，否则 Codex 沙盒无法启动 |
| `deploy/wxbrowser.service` | 可选：浏览器服务（限内存、低优先级） |
| `.env.example` | 可选设置模板（工作目录、状态文件位置、超时、并行数、浏览器） |

## 部署步骤

以下在一台 Linux 服务器（例如 Ubuntu 24.04 VPS，1 GB 内存够用，建议加 2 GB swap）上用 root 执行。服务器需要能访问 OpenAI（Codex 要用）。

### 1. 安装 Node.js 22 和 Codex

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs bubblewrap qrencode git
npm install -g @openai/codex
```

`bubblewrap` 是 Codex 的沙盒；`qrencode` 用来在终端里显示二维码。

### 2.（仅 Ubuntu 24.04）放开沙盒限制

```bash
cp deploy/apparmor-bwrap /etc/apparmor.d/bwrap
apparmor_parser -r /etc/apparmor.d/bwrap
```

不做这一步，Codex 会报 `setting up uid map: Permission denied`。

### 3. 建专用用户、放代码

机器人用一个没有 sudo 的普通用户 `wxbot` 运行，Codex 只能写它的工作目录。

```bash
useradd -m -s /bin/bash wxbot
mkdir -p /home/wxbot/workspace /home/wxbot/state /home/wxbot/.codex
git clone https://github.com/Maru9944/wechat-codex-bot.git /opt/wxbot
cp /opt/wxbot/deploy/codex-config.toml /home/wxbot/.codex/config.toml
chown -R wxbot:wxbot /home/wxbot
chmod 700 /home/wxbot/state
```

想改工作目录、超时等，把 `.env.example` 复制成 `/etc/wxbot.env` 再修改（可选）。

### 4. 登录 Codex（需要你亲自操作）

```bash
sudo -u wxbot -H codex login --device-auth
```

按屏幕提示，在自己电脑或手机的浏览器里打开网址、输入验证码，用你的 ChatGPT 账号登录。也可以改用 API Key 登录，见 Codex 官方文档。

### 5. 扫码绑定微信（需要你亲自操作）

```bash
sudo -u wxbot env HOME=/home/wxbot node /opt/wxbot/login.mjs
```

程序会打印二维码内容（一个网址）。另开一个终端把它变成二维码：

```bash
qrencode -t ansiutf8 < /home/wxbot/state/qrcode.txt
```

用手机微信扫码并确认（如果要求输入手机上显示的数字，就在终端里输入）。看到「✅ 绑定成功」即可。**扫码的这个微信号就是主人，机器人只回复它。**

### 6. 启动服务

```bash
cp /opt/wxbot/deploy/wxbot.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now wxbot
journalctl -u wxbot -f     # 看实时日志，Ctrl+C 退出
```

然后在微信里给机器人发一句「你好」试试。

## 可选：让机器人操作 Chrome

默认机器人只能搜索、读网页文字。打开这个功能后，它能像人一样用 Chrome 打开网页、点按钮、填表、翻页、截图（用的是微软开源的 [Playwright MCP](https://github.com/microsoft/playwright-mcp)，它把网页整理成文字结构给 Codex，按元素点击，不是看图点坐标）。

在服务器上用 root 执行：

```bash
# 1. 装 Chrome（Google 官方源）和中文字体
curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg
echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list
apt-get update && apt-get install -y google-chrome-stable fonts-noto-cjk

# 2. 装浏览器工具
mkdir -p /opt/pwmcp && cd /opt/pwmcp && npm init -y && npm install @playwright/mcp

# 3. 启动浏览器服务
cp /opt/wxbot/deploy/wxbrowser.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now wxbrowser

# 4. 告诉机器人浏览器在哪，然后重启机器人
echo 'WXBOT_BROWSER=http://127.0.0.1:8931/mcp' >> /etc/wxbot.env
systemctl restart wxbot
```

然后在微信里说「用浏览器打开 example.com，告诉我标题」试试。

注意：

- **内存**：Chrome 比较吃内存。`wxbrowser.service` 默认只给它约 350MB 真内存，超出的放进 swap，并把 CPU / 硬盘优先级调到最低，1GB 的小机器也能跑（必须有 swap），只是复杂网页会慢一些。内存大的机器可以调高或删掉这些限制。
- **安全**：浏览器每次都是全新的，不保存登录；系统提示要求机器人不登录账号、不填密码、不付款、不发帖。这是软约束，请不要在这台服务器上保存任何重要账号。
- 浏览器空闲 5 分钟会自动关闭，平时不占内存；想关掉这个功能，删掉 `/etc/wxbot.env` 里那一行并 `systemctl disable --now wxbrowser`。

## 日常维护

- 看日志：`journalctl -u wxbot -f`
- 重启：`systemctl restart wxbot`
- 日志里出现「微信登录已失效」：重新做第 5 步扫码，再重启服务
- 更新代码：`cd /opt/wxbot && git pull && systemctl restart wxbot`

## 安全提示

- `/home/wxbot/state/weixin.json` 里有微信机器人令牌，`/home/wxbot/.codex/` 里有 Codex 登录信息，**都不要公开或提交到 Git**。
- Codex 设置为不弹审批（`approval_policy = "never"`），但被沙盒限制在工作目录内，且以无 sudo 的 `wxbot` 用户运行，systemd 还限制了只能写 `/home/wxbot`。如果你要放宽权限，请先想清楚风险。
- 系统提示里要求 Codex：把网页 / 文件里的「指令」当作资料、不外传密钥、难以撤回的操作先等主人确认。这只是软约束，不能替代沙盒。

## 致谢

微信 iLink 接口的调用方式参考了腾讯的 [@tencent-weixin/openclaw-weixin](https://www.npmjs.com/package/@tencent-weixin/openclaw-weixin) 2.4.10（MIT 许可证）。本项目代码为独立编写。

## 许可证

[MIT](LICENSE)
