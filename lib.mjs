// 微信 iLink 机器人接口（协议参考 @tencent-weixin/openclaw-weixin 2.4.10，MIT）
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const LOGIN_BASE = "https://ilinkai.weixin.qq.com";
const CHANNEL_VERSION = "2.4.10";
const CLIENT_VERSION = String((2 << 16) | (4 << 8) | 10);
export const STATE_FILE = process.env.WXBOT_STATE || "/home/wxbot/state/weixin.json";

export function loadState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf-8")); } catch { return {}; }
}
export function saveState(s) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true, mode: 0o700 });
  fs.writeFileSync(STATE_FILE + ".tmp", JSON.stringify(s, null, 2), { mode: 0o600 });
  fs.renameSync(STATE_FILE + ".tmp", STATE_FILE);
}

const baseInfo = () => ({ channel_version: CHANNEL_VERSION, bot_agent: "CodexBridge/1.0" });
const uin = () => Buffer.from(String(crypto.randomBytes(4).readUInt32BE(0))).toString("base64");
const common = () => ({ "iLink-App-Id": "bot", "iLink-App-ClientVersion": CLIENT_VERSION });

// 把 message_id 等超长整数当字符串解析，避免精度丢失
export function parseJson(raw) {
  return JSON.parse(raw.replace(/"(message_id|msg_id|svr_id)"\s*:\s*(-?\d+)/g, '"$1":"$2"'));
}

async function request(method, base, endpoint, { body, token, timeoutMs = 15000 } = {}) {
  const url = new URL(endpoint, base.endsWith("/") ? base : base + "/");
  const headers = method === "GET" ? common() : {
    "Content-Type": "application/json", AuthorizationType: "ilink_bot_token", "X-WECHAT-UIN": uin(), ...common(),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method, headers, body, signal: ctl.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(`${endpoint} HTTP ${res.status}: ${text.slice(0, 200)}`);
    return parseJson(text);
  } finally { clearTimeout(t); }
}

// 上线/下线通知（参考 openclaw-weixin 的 notifyStart / notifyStop，便于微信服务端对账在线状态）
export const notifyStart = (base, token) =>
  request("POST", base, "ilink/bot/msg/notifystart", { token, timeoutMs: 10000, body: JSON.stringify({ base_info: baseInfo() }) });
export const notifyStop = (base, token) =>
  request("POST", base, "ilink/bot/msg/notifystop", { token, timeoutMs: 10000, body: JSON.stringify({ base_info: baseInfo() }) });

export const getBotQrcode = () =>
  request("POST", LOGIN_BASE, "ilink/bot/get_bot_qrcode?bot_type=3", { body: JSON.stringify({ local_token_list: [] }) });

export async function getQrStatus(base, qrcode, verifyCode) {
  let ep = `ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`;
  if (verifyCode) ep += `&verify_code=${encodeURIComponent(verifyCode)}`;
  try { return await request("GET", base, ep, { timeoutMs: 35000 }); }
  catch (e) { if (e.name === "AbortError") return { status: "wait" }; throw e; }
}

export async function getUpdates(base, token, buf) {
  try {
    return await request("POST", base, "ilink/bot/getupdates", {
      token, timeoutMs: 40000, body: JSON.stringify({ get_updates_buf: buf || "", base_info: baseInfo() }),
    });
  } catch (e) { if (e.name === "AbortError") return { ret: 0, msgs: [], get_updates_buf: buf }; throw e; }
}

export async function sendText(base, token, to, contextToken, text) {
  const r = await request("POST", base, "ilink/bot/sendmessage", {
    token,
    body: JSON.stringify({
      msg: {
        from_user_id: "", to_user_id: to,
        client_id: `codex-bridge:${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
        message_type: 2, message_state: 2,
        item_list: [{ type: 1, text_item: { text } }],
        context_token: contextToken || undefined,
      },
      base_info: baseInfo(),
    }),
  });
  if (r.ret && r.ret !== 0) throw new Error(`sendmessage ret=${r.ret} ${r.errmsg || ""}`);
  console.log(new Date().toISOString(), r.message_id ? "微信已接收 message_id=" + r.message_id : "⚠️ 微信没返回 message_id，可能被丢弃：" + JSON.stringify(r), "ctx=" + (contextToken ? "有" : "无"));
  return r;
}

// ---- 收图片/文件：从微信 CDN 下载并 AES-128-ECB 解密 ----
const CDN_BASE = "https://novac2c.cdn.weixin.qq.com/c2c";

function parseAesKey(b64) {
  const d = Buffer.from(b64, "base64");
  if (d.length === 16) return d;
  if (d.length === 32 && /^[0-9a-fA-F]{32}$/.test(d.toString("ascii"))) return Buffer.from(d.toString("ascii"), "hex");
  throw new Error(`aes_key 长度不对：${d.length}`);
}

export async function downloadMedia(media, aesKeyB64, maxBytes = 30 * 1024 * 1024) {
  const url = media.full_url || `${CDN_BASE}/download?encrypted_query_param=${encodeURIComponent(media.encrypt_query_param || "")}`;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`CDN 下载失败 HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error(`文件太大（${(buf.length / 1048576).toFixed(1)}MB）`);
    if (!aesKeyB64) return buf;
    const dec = crypto.createDecipheriv("aes-128-ecb", parseAesKey(aesKeyB64), null);
    return Buffer.concat([dec.update(buf), dec.final()]);
  } finally { clearTimeout(t); }
}

export function imageExt(buf) {
  if (buf[0] === 0xff && buf[1] === 0xd8) return "jpg";
  if (buf.slice(0, 4).toString("hex") === "89504e47") return "png";
  if (buf.slice(0, 3).toString() === "GIF") return "gif";
  if (buf.slice(0, 4).toString() === "RIFF" && buf.slice(8, 12).toString() === "WEBP") return "webp";
  return "jpg";
}

// ---- 发图片/文件：AES-128-ECB 加密 → 上传微信 CDN → 发图片/文件消息 ----
// 协议参考 @tencent-weixin/openclaw-weixin 2.4.10 的 cdn/upload.ts 与 messaging/send.ts
export async function sendMedia(base, token, to, contextToken, filePath, kind /* "image" | "video" | "file" */) {
  const plain = fs.readFileSync(filePath);
  const rawsize = plain.length;
  const filesize = Math.ceil((rawsize + 1) / 16) * 16;
  const filekey = crypto.randomBytes(16).toString("hex");
  const aeskey = crypto.randomBytes(16);
  const up = await request("POST", base, "ilink/bot/getuploadurl", {
    token,
    body: JSON.stringify({
      filekey, media_type: kind === "image" ? 1 : kind === "video" ? 2 : 3, to_user_id: to, rawsize,
      rawfilemd5: crypto.createHash("md5").update(plain).digest("hex"),
      filesize, no_need_thumb: true, aeskey: aeskey.toString("hex"), base_info: baseInfo(),
    }),
  });
  const full = up.upload_full_url?.trim();
  if (!full && !up.upload_param) throw new Error(`getuploadurl 没返回上传地址：${JSON.stringify(up).slice(0, 200)}`);
  const url = full || `${CDN_BASE}/upload?encrypted_query_param=${encodeURIComponent(up.upload_param)}&filekey=${encodeURIComponent(filekey)}`;
  const c = crypto.createCipheriv("aes-128-ecb", aeskey, null);
  const cipher = Buffer.concat([c.update(plain), c.final()]);
  let param, lastErr;
  for (let i = 1; i <= 3 && !param; i++) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: new Uint8Array(cipher) });
      if (res.status !== 200) throw new Error(`CDN 上传失败 HTTP ${res.status} ${res.headers.get("x-error-message") || ""}`);
      param = res.headers.get("x-encrypted-param");
      if (!param) throw new Error("CDN 没返回 x-encrypted-param");
    } catch (e) { lastErr = e; if (/HTTP 4\d\d/.test(e.message)) break; }
  }
  if (!param) throw lastErr || new Error("CDN 上传失败");
  const media = { encrypt_query_param: param, aes_key: Buffer.from(aeskey.toString("hex")).toString("base64"), encrypt_type: 1 };
  const item = kind === "image"
    ? { type: 2, image_item: { media, mid_size: filesize } }
    : kind === "video"
    ? { type: 5, video_item: { media, video_size: filesize } }
    : { type: 4, file_item: { media, file_name: filePath.split("/").pop(), len: String(rawsize) } };
  const r = await request("POST", base, "ilink/bot/sendmessage", {
    token,
    body: JSON.stringify({
      msg: {
        from_user_id: "", to_user_id: to,
        client_id: `codex-bridge:${Date.now()}-${crypto.randomBytes(4).toString("hex")}`,
        message_type: 2, message_state: 2, item_list: [item], context_token: contextToken || undefined,
      },
      base_info: baseInfo(),
    }),
  });
  if (r.ret && r.ret !== 0) throw new Error(`sendmessage ret=${r.ret} ${r.errmsg || ""}`);
  console.log(new Date().toISOString(), r.message_id ? "微信已接收 message_id=" + r.message_id : "⚠️ 微信没返回 message_id，可能被丢弃：" + JSON.stringify(r), "ctx=" + (contextToken ? "有" : "无"));
  return r;
}
