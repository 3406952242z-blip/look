// Deliverability contrast test: same SMTP account, two message shapes, to the
// address the user says receives nothing. Reports what the relay accepted.
const TO = process.argv[2];
if (!TO) throw new Error("usage: node --env-file=.env.local mail-ab.mjs <to>");
const user = process.env.SMTP_USER;
const pass = process.env.SMTP_PASS;
const host = process.env.SMTP_HOST;
const port = Number(process.env.SMTP_PORT || 587);
const nodemailer = (await import("nodemailer")).default;

const transport = nodemailer.createTransport({
  host,
  port,
  secure: port === 465,
  auth: { user, pass },
});

const code = String(Math.floor(100000 + Math.random() * 900000));

// A: plain text only, neutral subject, no brackets
const a = await transport.sendMail({
  from: user, // bare address, no display name
  to: TO,
  subject: `look verification code ${code}`,
  text: `Your look verification code is ${code}. It expires in 10 minutes.`,
});
console.log("A plain  ->", a.response?.slice(0, 120) ?? "accepted");

await new Promise((r) => setTimeout(r, 3000));

// B: the production template (HTML + Chinese brackets + display name)
const b = await transport.sendMail({
  from: `look <${user}>`,
  to: TO,
  subject: `【look】注册验证码 ${code}`,
  html: `<div style="font-family:sans-serif;max-width:360px;margin:0 auto;padding:24px;border:1px solid #eee;border-radius:12px"><p style="color:#666;font-size:13px">你正在注册 look 账号，验证码 10 分钟内有效：</p><p style="font-size:32px;font-weight:700;letter-spacing:8px;color:#111;margin:16px 0">${code}</p><p style="color:#999;font-size:12px">如非本人操作，请忽略本邮件。</p></div>`,
  text: `look 注册验证码：${code}（10 分钟内有效）`,
});
console.log("B html   ->", b.response?.slice(0, 120) ?? "accepted");
console.log(`two mails queued to ${TO.slice(0, 3)}***@${TO.split("@")[1]}`);
