// 扫码绑定：node login.mjs  —— 二维码内容同时写入 state 目录的 qrcode.txt
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { LOGIN_BASE, STATE_FILE, getBotQrcode, getQrStatus, loadState, saveState } from "./lib.mjs";

const qrFile = path.join(path.dirname(STATE_FILE), "qrcode.txt");
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

let qr = await getBotQrcode();
const show = () => { fs.writeFileSync(qrFile, qr.qrcode_img_content + "\n"); console.log("\n请用手机微信扫码，二维码内容：\n" + qr.qrcode_img_content + "\n"); };
show();
let base = LOGIN_BASE, verify, refresh = 1, scanned = false;
const deadline = Date.now() + 8 * 60_000;
while (Date.now() < deadline) {
  const s = await getQrStatus(base, qr.qrcode, verify);
  switch (s.status) {
    case "scaned": if (!scanned) { console.log("已扫码，请在手机上确认…"); scanned = true; } verify = undefined; break;
    case "scaned_but_redirect": if (s.redirect_host) base = `https://${s.redirect_host}`; break;
    case "need_verifycode": verify = (await rl.question(verify ? "数字不对，请重新输入：" : "输入手机微信上显示的数字：")).trim(); continue;
    case "verify_code_blocked":
    case "expired":
      if (++refresh > 3) { console.log("二维码多次失效，请稍后重试。"); process.exit(1); }
      console.log("二维码已失效，正在刷新…"); qr = await getBotQrcode(); scanned = false; verify = undefined; base = LOGIN_BASE; show(); break;
    case "binded_redirect": console.log("这个机器人已经绑定过了。"); process.exit(0);
    case "confirmed": {
      if (!s.ilink_bot_id || !s.bot_token) { console.log("登录失败：缺少 bot 信息"); process.exit(1); }
      const st = loadState();
      Object.assign(st, { token: s.bot_token, botId: s.ilink_bot_id, baseUrl: s.baseurl || LOGIN_BASE,
        ownerId: s.ilink_user_id, getUpdatesBuf: "", sessions: {}, boundAt: new Date().toISOString() });
      saveState(st); fs.rmSync(qrFile, { force: true });
      console.log("✅ 绑定成功！主人 ID 已记录，只会回复你本人的消息。"); process.exit(0);
    }
  }
  await new Promise((r) => setTimeout(r, 1000));
}
console.log("超时，请重试。"); process.exit(1);
