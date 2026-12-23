const crypto = require("crypto");

const COOKIE_NAME = "esmile_session";
const BUCKET = "esmile-adjuntos";
const SESSION_TTL_SEC = 12 * 60 * 60; // 12 horas
const PBKDF2_ITERS = 200000;
const PERMITIDOS = new Set([
  ".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp",
  ".pdf", ".dcm", ".zip", ".tif", ".tiff",
]);
const SAFE_USER_RE = /^[A-Za-z0-9._-]{2,40}$/;
const SAFE_OBJ_RE = /^[a-f0-9]{24}\.[a-z0-9]{1,8}$/;

function getMissingEnv() {
  const missing = [];
  if (!process.env.SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!process.env.ESMILE_SESSION_SECRET || process.env.ESMILE_SESSION_SECRET.length < 16) {
    missing.push("ESMILE_SESSION_SECRET");
  }
  return missing;
}

function supabaseBase() {
  return String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
  res.end(body);
}

async function readJsonBody(req, maxBytes = 20 * 1024 * 1024) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return req.body ? JSON.parse(req.body) : {};
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error("Contenido demasiado grande.");
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function sbHeaders(extra = {}) {
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const base = { apikey: key };
  if (key && !key.startsWith("sb_")) {
    base.Authorization = `Bearer ${key}`;
  }
  return { ...base, ...extra };
}

async function sbRest(path, { method = "GET", body, headers = {} } = {}) {
  const url = `${supabaseBase()}/rest/v1${path}`;
  const opts = {
    method,
    headers: sbHeaders({
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    }),
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  return { ok: res.ok, status: res.status, data };
}

function hashPassword(password, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(String(password), salt, PBKDF2_ITERS, 32, "sha256").toString("hex");
  return { salt, hash };
}

function verifyPassword(password, saltHex, expectedHex) {
  if (!saltHex || !expectedHex) return false;
  const { hash } = hashPassword(password, saltHex);
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(expectedHex, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

function signToken(payload) {
  const body = b64url(JSON.stringify(payload));
  const sig = crypto
    .createHmac("sha256", process.env.ESMILE_SESSION_SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto
    .createHmac("sha256", process.env.ESMILE_SESSION_SECRET)
    .update(body)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!data || typeof data.exp !== "number" || Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function isHttps(req) {
  if (process.env.VERCEL || process.env.NODE_ENV === "production") return true;
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  return proto === "https";
}

function makeSessionCookie(req, userRow) {
  const payload = {
    uid: userRow.id,
    u: userRow.usuario,
    a: !!userRow.es_admin,
    tv: Number(userRow.token_version || 1),
    exp: Date.now() + SESSION_TTL_SEC * 1000,
  };
  const token = signToken(payload);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (isHttps(req)) parts.push("Secure");
  return parts.join("; ");
}

function clearSessionCookie(req) {
  const parts = [
    `${COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isHttps(req)) parts.push("Secure");
  return parts.join("; ");
}

function checkSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function getSession(req) {
  const cookies = parseCookies(req);
  const payload = verifyToken(cookies[COOKIE_NAME]);
  if (!payload) return null;
  const r = await sbRest(
    `/esmile_usuarios?id=eq.${encodeURIComponent(payload.uid)}&select=id,usuario,es_admin,activo,token_version`
  );
  if (!r.ok || !Array.isArray(r.data) || r.data.length !== 1) return null;
  const row = r.data[0];
  if (!row.activo || Number(row.token_version || 1) !== Number(payload.tv || 1)) return null;
  return { id: row.id, u: row.usuario, a: !!row.es_admin, tv: Number(row.token_version || 1) };
}

async function ensureBootstrapAdmin() {
  const check = await sbRest("/esmile_usuarios?select=id&limit=1");
  if (!check.ok) {
    return {
      ok: false,
      status: 500,
      error: "No se pudo consultar la tabla esmile_usuarios. Verifica que ejecutaste supabase/schema.sql.",
    };
  }
  if (Array.isArray(check.data) && check.data.length > 0) return { ok: true };

  const adminPass = process.env.ESMILE_ADMIN_PASSWORD || "";
  if (adminPass.length < 8) {
    return {
      ok: false,
      status: 503,
      missing: ["ESMILE_ADMIN_PASSWORD"],
      error: "Falta configurar ESMILE_ADMIN_PASSWORD (mínimo 8 caracteres) en Vercel para crear el administrador inicial.",
    };
  }
  const { salt, hash } = hashPassword(adminPass);
  const ins = await sbRest("/esmile_usuarios", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: {
      usuario: "admin",
      sal: salt,
      hash,
      es_admin: true,
      activo: true,
      token_version: 1,
    },
  });
  if (!ins.ok && ins.status !== 409) {
    return { ok: false, status: 500, error: "No se pudo crear el administrador inicial." };
  }
  return { ok: true };
}

function absStorageUrl(p) {
  if (!p) return "";
  if (p.startsWith("http://") || p.startsWith("https://")) return p;
  if (p.startsWith("/storage/v1")) return `${supabaseBase()}${p}`;
  return `${supabaseBase()}/storage/v1${p.startsWith("/") ? "" : "/"}${p}`;
}

function safeExt(filename) {
  const name = String(filename || "").trim();
  const idx = name.lastIndexOf(".");
  if (idx === -1) return "";
  return name.slice(idx).toLowerCase();
}

module.exports = {
  BUCKET,
  PERMITIDOS,
  SAFE_USER_RE,
  SAFE_OBJ_RE,
  getMissingEnv,
  supabaseBase,
  sendJson,
  readJsonBody,
  sbHeaders,
  sbRest,
  hashPassword,
  verifyPassword,
  makeSessionCookie,
  clearSessionCookie,
  checkSameOrigin,
  getSession,
  ensureBootstrapAdmin,
  absStorageUrl,
  safeExt,
};
