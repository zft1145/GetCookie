// ============================================================
//  4399 通道代理 Worker —— 猫猫酱 REST API
//  接口：GET /run?channel=1|2|3[&type=paid|free]
//  鉴权：Authorization: Bearer <key>
// ============================================================

const API = "https://kawaii-neko-chan.nekocurit.net";

// 每个通道一个密钥，按通道号顺序填写；用不到的通道留空即可
const KEYS = [
  "knp_781647aad6c11a9c",
  "knp_替换为你的密钥2",
  "knp_替换为你的密钥3"
];

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Max-Age": "86400"
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(origin)
    }
  });
}

async function readJson(res) {
  const text = await res.text();
  try { return JSON.parse(text); } catch (e) { return { code: res.status, message: text.slice(0, 200) }; }
}

// 上游错误码：401 未鉴权 / 402 猫猫币不足 / 403 封禁 / 404 端点不存在 / 500 内部错误
function upstreamError(res, data) {
  const code = Number(data && data.code) || (res && res.status) || 0;
  const msg = data && data.message ? String(data.message) : "";
  if (code === 401) return "密钥无效，请检查 Worker 里的 KEYS";
  if (code === 402) return "猫猫币不足，请先充值";
  if (code === 403) return "账号被封禁或 Token 已失效";
  if (code === 404) return "接口不存在，请检查通道配置";
  if (code === 429) return "请求过于频繁，请稍后再试";
  return msg || `上游服务异常（${code}）`;
}

// 平台名 -> 登录渠道，文档示例 4399mixed
function normalizeChannel(platform) {
  const p = String(platform || "").trim();
  if (!p) return "4399mixed";
  return /mixed$/i.test(p) ? p : p + "mixed";
}

function pickCookies(obj) {
  if (!obj) return "";
  if (typeof obj === "string") return obj;
  const names = ["cookie", "cookies", "cookie_str", "cookieStr", "cookies_str"];
  for (const n of names) {
    const v = obj[n];
    if (typeof v === "string" && v.trim()) return v;
    if (v && typeof v === "object") return JSON.stringify(v);
  }
  return "";
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "*";

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders(origin) });
    }

    if (url.pathname !== "/run" && url.pathname !== "/") {
      return json({ ok: false, error: "not found" }, 404, origin);
    }

    // ---- 选择通道 ----
    let channel = parseInt(url.searchParams.get("channel") || "0", 10);
    if (!(channel >= 1 && channel <= KEYS.length)) {
      channel = Math.floor(Math.random() * KEYS.length) + 1;
    }
    const key = KEYS[channel - 1];
    if (!key || key.indexOf("替换") >= 0) {
      return json({ ok: false, channel, error: "该通道未配置密钥" }, 200, origin);
    }

    const type = url.searchParams.get("type") || "paid";

    try {
      // 1. 获取账号
      const genRes = await fetch(`${API}/api/x19/generate/${encodeURIComponent(type)}`, {
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }
      });
      const acc = await readJson(genRes);

      if (!genRes.ok || !acc || !acc.username) {
        return json({
          ok: false, channel, stage: "claim",
          error: upstreamError(genRes, acc)
        }, 200, origin);
      }

      const username = acc.username;
      const password = acc.password || "";

      // 2. 登录拿 Cookie
      const loginRes = await fetch(`${API}/api/x19/login`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          channel: normalizeChannel(acc.channel),
          username,
          password
        })
      });
      const login = await readJson(loginRes);

      if (!loginRes.ok || !login || !login.cookie) {
        return json({
          ok: false, channel, stage: "convert",
          error: upstreamError(loginRes, login),
          username, password
        }, 200, origin);
      }

      const detail = login.detail || {};
      return json({
        ok: true,
        channel,
        username,
        password,
        cookies: pickCookies(login.cookie) || login.cookie,
        aid: login.aid || acc.aid || 0,
        nickname: detail.name || "",
        level: detail.level || 0,
        is_vip: !!detail.is_vip,
        platform: acc.channel || ""
      }, 200, origin);

    } catch (e) {
      return json({
        ok: false, channel,
        error: (e && e.message) || String(e)
      }, 200, origin);
    }
  }
};
