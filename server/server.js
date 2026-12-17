/*
 * 邻拾 · 后端服务（Postgres 版，用于免费云托管 A 方案）
 * 依赖：pg（Postgres 驱动）。数据库用 Neon 免费 Postgres。
 * 部署：Render 免费 Web 服务。
 *
 * 环境变量：
 *   DATABASE_URL   必填，Neon 的连接串（带 sslmode=require）
 *   PORT           由平台注入（Render 会给）
 *   LINSHI_SECRET  登录令牌签名密钥，务必设随机长串
 *   LINSHI_SUB     收费开关，1=开；默认关（免费阶段）
 *   DISABLE_SSL    连本地 Postgres 时设 1 关闭 SSL
 */

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { Pool } = require("pg");

const PORT = process.env.PORT || 8787;
const SECRET = process.env.LINSHI_SECRET || "change-me-in-production";
const WEB_DIR = process.env.LINSHI_WEB || path.join(__dirname, "..", "web");
const SUBSCRIPTION_ENABLED = (process.env.LINSHI_SUB === "1");

if (!process.env.DATABASE_URL) {
  console.error("缺少 DATABASE_URL 环境变量（Neon Postgres 连接串）。");
  process.exit(1);
}
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DISABLE_SSL === "1" ? false : { rejectUnauthorized: false }
});

/* ---------------- 建表（幂等，启动时执行） ---------------- */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  phone TEXT UNIQUE NOT NULL,
  name TEXT,
  pw_salt TEXT, pw_hash TEXT,
  wechat_openid TEXT UNIQUE,
  plan TEXT NOT NULL DEFAULT 'free',
  sub_expires TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  cat TEXT, cond TEXT, emoji TEXT, note TEXT, loc TEXT,
  dist REAL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS claims (
  id SERIAL PRIMARY KEY,
  item_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(item_id, user_id)
);
CREATE TABLE IF NOT EXISTS wishlist (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  kw TEXT NOT NULL, cat TEXT,
  on_push INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

const now = () => new Date().toISOString();
const clean = (s, n = 120) => String(s == null ? "" : s).replace(/\s+/g, " ").slice(0, n);

/* ---------------- 鉴权 ---------------- */
function hashPw(pw, salt) { return crypto.scryptSync(String(pw), salt, 64).toString("hex"); }
function sign(b64) { return crypto.createHmac("sha256", SECRET).update(b64).digest("hex"); }
function makeToken(userId) {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 30;
  const b64 = Buffer.from(JSON.stringify({ uid: userId, exp })).toString("base64url");
  return b64 + "." + sign(b64);
}
function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [b64, mac] = token.split(".");
  if (sign(b64) !== mac) return null;
  try { const o = JSON.parse(Buffer.from(b64, "base64url").toString()); return (o.exp && o.exp > Date.now()) ? o.uid : null; }
  catch { return null; }
}
async function currentUser(req) {
  const h = req.headers["authorization"] || "";
  const uid = verifyToken(h.startsWith("Bearer ") ? h.slice(7) : null);
  if (!uid) return null;
  const r = await pool.query("SELECT id,phone,name,plan,sub_expires FROM users WHERE id=$1", [uid]);
  return r.rows[0] || null;
}

/* ---------------- 响应助手 ---------------- */
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS"
  });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let d = ""; req.on("data", (c) => { d += c; if (d.length > 2e6) req.destroy(); });
    req.on("end", () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); } });
  });
}

/* ---------------- 视图 ---------------- */
function relTime(v) {
  const t = v instanceof Date ? v.getTime() : new Date(v).getTime();
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "刚刚";
  if (s < 3600) return Math.floor(s / 60) + "分钟前";
  if (s < 86400) return Math.floor(s / 3600) + "小时前";
  if (s < 86400 * 2) return "昨天";
  return Math.floor(s / 86400) + "天前";
}
function itemView(r) {
  return {
    id: "db" + r.id, rawId: r.id, name: r.name, cat: r.cat || "其他",
    emoji: r.emoji || "📦", dist: r.dist || 0.1, owner: r.owner || "邻友", ownerUid: r.user_id,
    ago: relTime(r.created_at), cond: r.cond || "成色良好", note: r.note || "",
    picks: r.picks || 0, status: r.status, claimedByMe: !!r.claimed_by_me
  };
}
const ITEM_SELECT = `
  SELECT i.*, u.name AS owner,
    (SELECT COUNT(*) FROM claims c WHERE c.item_id=i.id)::int AS picks,
    ($1::int IS NOT NULL AND EXISTS(SELECT 1 FROM claims c2 WHERE c2.item_id=i.id AND c2.user_id=$1::int)) AS claimed_by_me
  FROM items i LEFT JOIN users u ON u.id=i.user_id`;

/* ---------------- 路由 ---------------- */
async function api(req, res, url) {
  const me = await currentUser(req);
  const p = url.pathname;
  const seg = p.split("/").filter(Boolean);
  if (req.method === "OPTIONS") return json(res, 200, {});

  if (p === "/api/register" && req.method === "POST") {
    const b = await readBody(req);
    const phone = clean(b.phone, 20), name = clean(b.name, 20) || ("邻友" + Math.floor(Math.random() * 900 + 100));
    if (!/^1\d{10}$/.test(phone)) return json(res, 400, { error: "请输入有效的 11 位手机号" });
    if (!b.password || String(b.password).length < 6) return json(res, 400, { error: "密码至少 6 位" });
    const salt = crypto.randomBytes(16).toString("hex");
    try {
      const r = await pool.query(
        "INSERT INTO users (phone,name,pw_salt,pw_hash,plan,created_at) VALUES ($1,$2,$3,$4,'free',now()) RETURNING id",
        [phone, name, salt, hashPw(b.password, salt)]);
      return json(res, 200, { token: makeToken(r.rows[0].id), user: { id: r.rows[0].id, phone, name, plan: "free" } });
    } catch (e) {
      if (e.code === "23505") return json(res, 409, { error: "该手机号已注册，请直接登录" });
      throw e;
    }
  }
  if (p === "/api/login" && req.method === "POST") {
    const b = await readBody(req);
    const r = await pool.query("SELECT * FROM users WHERE phone=$1", [clean(b.phone, 20)]);
    const u = r.rows[0];
    if (!u || !u.pw_hash || hashPw(b.password, u.pw_salt) !== u.pw_hash) return json(res, 401, { error: "手机号或密码不对" });
    return json(res, 200, { token: makeToken(u.id), user: { id: u.id, phone: u.phone, name: u.name, plan: u.plan } });
  }
  if (p === "/api/me") {
    if (!me) return json(res, 401, { error: "未登录" });
    return json(res, 200, { user: { id: me.id, phone: me.phone, name: me.name, plan: me.plan, subscribed: me.plan === "plus" } });
  }

  if (p === "/api/items" && req.method === "GET") {
    const r = await pool.query(ITEM_SELECT + " WHERE i.status<>'done' ORDER BY i.id DESC LIMIT 200", [me ? me.id : null]);
    let list = r.rows.map(itemView);
    const cat = url.searchParams.get("cat"), q = url.searchParams.get("q");
    if (cat && cat !== "全部") list = list.filter((x) => x.cat === cat);
    if (q) list = list.filter((x) => (x.name + x.cat + x.note).toLowerCase().includes(q.toLowerCase()));
    return json(res, 200, { items: list });
  }
  if (p === "/api/items" && req.method === "POST") {
    if (!me) return json(res, 401, { error: "请先登录再发布" });
    const b = await readBody(req);
    if (!clean(b.name)) return json(res, 400, { error: "标题不能为空" });
    const r = await pool.query(
      "INSERT INTO items (user_id,name,cat,cond,emoji,note,loc,dist,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now()) RETURNING id",
      [me.id, clean(b.name, 60), clean(b.cat, 10), clean(b.cond, 20), clean(b.emoji, 4) || "📦", clean(b.note, 300), clean(b.loc, 40) || "附近", 0.1]);
    const one = await pool.query(ITEM_SELECT + " WHERE i.id=$2", [me.id, r.rows[0].id]);
    return json(res, 200, { item: itemView(one.rows[0]) });
  }
  if (seg[1] === "items" && seg[2] && req.method === "GET") {
    const r = await pool.query(ITEM_SELECT + " WHERE i.id=$2", [me ? me.id : null, +seg[2]]);
    if (!r.rows[0]) return json(res, 404, { error: "物品不存在" });
    return json(res, 200, { item: itemView(r.rows[0]) });
  }
  if (seg[1] === "items" && seg[3] === "claim" && req.method === "POST") {
    if (!me) return json(res, 401, { error: "请先登录再领取" });
    const raw = +seg[2];
    const row = await pool.query("SELECT user_id FROM items WHERE id=$1", [raw]);
    if (!row.rows[0]) return json(res, 404, { error: "物品不存在" });
    if (row.rows[0].user_id === me.id) return json(res, 400, { error: "这是你自己发布的物品" });
    try { await pool.query("INSERT INTO claims (item_id,user_id,created_at) VALUES ($1,$2,now())", [raw, me.id]); }
    catch (e) { if (e.code === "23505") return json(res, 200, { ok: true, msg: "已申请过" }); throw e; }
    return json(res, 200, { ok: true, msg: "领取申请已发送给邻居" });
  }

  if (p === "/api/wishlist" && req.method === "GET") {
    if (!me) return json(res, 200, { items: [], needLogin: true });
    const r = await pool.query("SELECT * FROM wishlist WHERE user_id=$1 ORDER BY id DESC", [me.id]);
    return json(res, 200, { items: r.rows.map((x) => ({ id: x.id, kw: x.kw, cat: x.cat, on: !!x.on_push })) });
  }
  if (p === "/api/wishlist" && req.method === "POST") {
    if (!me) return json(res, 401, { error: "请先登录" });
    const b = await readBody(req);
    if (!clean(b.kw)) return json(res, 400, { error: "关键词不能为空" });
    const r = await pool.query("INSERT INTO wishlist (user_id,kw,cat,on_push,created_at) VALUES ($1,$2,$3,1,now()) RETURNING id",
      [me.id, clean(b.kw, 40), clean(b.cat, 10)]);
    return json(res, 200, { item: { id: r.rows[0].id, kw: b.kw, cat: b.cat, on: true } });
  }
  if (seg[1] === "wishlist" && seg[2] && req.method === "DELETE") {
    if (!me) return json(res, 401, { error: "请先登录" });
    await pool.query("DELETE FROM wishlist WHERE id=$1 AND user_id=$2", [+seg[2], me.id]);
    return json(res, 200, { ok: true });
  }

  if (p === "/api/subscribe" && req.method === "POST") {
    if (!me) return json(res, 401, { error: "请先登录" });
    if (!SUBSCRIPTION_ENABLED) {
      return json(res, 402, { error: "订阅功能尚未开放", reason: "当前为完全免费阶段。开通 ¥9.9/月 需经营者主体（个体工商户/公司）与微信支付商户号。" });
    }
    const exp = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString().slice(0, 10);
    await pool.query("UPDATE users SET plan='plus', sub_expires=$1 WHERE id=$2", [exp, me.id]);
    return json(res, 200, { ok: true, plan: "plus", expires: exp });
  }

  return json(res, 404, { error: "接口不存在: " + p });
}

/* ---------------- 静态前端 ---------------- */
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.normalize(path.join(WEB_DIR, rel));
  if (!file.startsWith(WEB_DIR)) { res.writeHead(403); return res.end("forbidden"); }
  fs.readFile(file, (err, buf) => {
    if (err) {
      fs.readFile(path.join(WEB_DIR, "index.html"), (e2, b2) => {
        if (e2) { res.writeHead(404); return res.end("not found"); }
        res.writeHead(200, { "Content-Type": MIME[".html"] }); res.end(b2);
      }); return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(buf);
  });
}

/* ---------------- 启动 ---------------- */
async function main() {
  await pool.query(SCHEMA);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname.startsWith("/api/")) return await api(req, res, url);
      if (url.pathname === "/healthz") return json(res, 200, { ok: true, mode: SUBSCRIPTION_ENABLED ? "paid" : "free" });
      return serveStatic(req, res, url);
    } catch (e) {
      console.error("ERR", e);
      return json(res, 500, { error: "服务器错误: " + e.message });
    }
  });
  server.listen(PORT, () => console.log(`邻拾服务已启动 → 端口 ${PORT} · 收费开关:${SUBSCRIPTION_ENABLED ? "开" : "关·免费阶段"}`));
}
main().catch((e) => { console.error("启动失败", e); process.exit(1); });
