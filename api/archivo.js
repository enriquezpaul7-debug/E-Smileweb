const crypto = require("crypto");
const {
  BUCKET,
  PERMITIDOS,
  SAFE_OBJ_RE,
  getMissingEnv,
  supabaseBase,
  sendJson,
  readJsonBody,
  sbHeaders,
  checkSameOrigin,
  getSession,
  absStorageUrl,
  safeExt,
} = require("./_lib");

module.exports = async (req, res) => {
  const missing = getMissingEnv();
  if (missing.length > 0) {
    return sendJson(res, 503, { ok: false, modo: "sin_configurar", faltan: missing });
  }

  try {
    const session = await getSession(req);
    if (!session) {
      return sendJson(res, 401, { ok: false, error: "Sesión no iniciada o expirada." });
    }

    const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);

    if (req.method === "GET") {
      const f = String(urlObj.searchParams.get("f") || "").trim();
      if (!SAFE_OBJ_RE.test(f)) {
        return sendJson(res, 400, { ok: false, error: "Archivo inválido." });
      }
      const signRes = await fetch(`${supabaseBase()}/storage/v1/object/sign/${BUCKET}/${f}`, {
        method: "POST",
        headers: sbHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ expiresIn: 3600 }),
      });
      const data = await signRes.json().catch(() => null);
      const signedPath = data && (data.signedURL || data.signedUrl || data.url);
      if (!signRes.ok || !signedPath) {
        return sendJson(res, 404, { ok: false, error: "Archivo no encontrado." });
      }
      res.statusCode = 302;
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Location", absStorageUrl(signedPath));
      res.end();
      return;
    }

    if (!checkSameOrigin(req)) {
      return sendJson(res, 403, { ok: false, error: "Origen no permitido." });
    }

    if (req.method === "POST") {
      const body = await readJsonBody(req, 10000);
      const ext = safeExt(body.name);
      if (!PERMITIDOS.has(ext)) {
        return sendJson(res, 400, { ok: false, error: "Tipo de archivo no permitido." });
      }
      const key = `${crypto.randomBytes(12).toString("hex")}${ext}`;
      const signRes = await fetch(`${supabaseBase()}/storage/v1/object/upload/sign/${BUCKET}/${key}`, {
        method: "POST",
        headers: sbHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({}),
      });
      const data = await signRes.json().catch(() => null);
      const signedPath = data && (data.url || data.signedURL || data.signedUrl);
      if (!signRes.ok || !signedPath) {
        return sendJson(res, 500, { ok: false, error: "No se pudo preparar la subida del archivo." });
      }
      return sendJson(res, 200, {
        ok: true,
        u: `/api/archivo?f=${key}`,
        uploadUrl: absStorageUrl(signedPath),
      });
    }

    if (req.method === "DELETE") {
      const f = String(urlObj.searchParams.get("f") || "").trim();
      if (!SAFE_OBJ_RE.test(f)) {
        return sendJson(res, 400, { ok: false, error: "Archivo inválido." });
      }
      await fetch(`${supabaseBase()}/storage/v1/object/${BUCKET}/${f}`, {
        method: "DELETE",
        headers: sbHeaders(),
      });
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 405, { ok: false, error: "Método no permitido." });
  } catch (err) {
    return sendJson(res, err.status || 500, { ok: false, error: "Error gestionando archivo." });
  }
};
