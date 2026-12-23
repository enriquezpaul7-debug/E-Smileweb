const {
  getMissingEnv,
  sendJson,
  readJsonBody,
  sbRest,
  verifyPassword,
  makeSessionCookie,
  checkSameOrigin,
  ensureBootstrapAdmin,
} = require("../_lib");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, error: "Método no permitido." });
  }
  if (!checkSameOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: "Origen no permitido." });
  }
  const missing = getMissingEnv();
  if (missing.length > 0) {
    return sendJson(res, 503, {
      ok: false,
      modo: "sin_configurar",
      faltan: missing,
      error: "Faltan variables de entorno de Supabase en Vercel.",
    });
  }
  try {
    const boot = await ensureBootstrapAdmin();
    if (!boot.ok) {
      return sendJson(res, boot.status || 500, {
        ok: false,
        faltan: boot.missing || [],
        error: boot.error,
      });
    }

    const body = await readJsonBody(req, 10000);
    const usuario = String(body.u || "").trim();
    const clave = String(body.c || "");
    if (!usuario || !clave) {
      return sendJson(res, 400, { ok: false, error: "Ingresa usuario y contraseña." });
    }

    const r = await sbRest(
      `/esmile_usuarios?usuario=eq.${encodeURIComponent(usuario)}&select=id,usuario,sal,hash,es_admin,activo,token_version&limit=1`
    );
    if (!r.ok) {
      return sendJson(res, 500, { ok: false, error: "Error consultando usuarios." });
    }
    const row = Array.isArray(r.data) ? r.data[0] : null;
    if (!row || !row.activo || !verifyPassword(clave, row.sal, row.hash)) {
      return sendJson(res, 401, { ok: false, error: "Usuario o contraseña incorrectos." });
    }

    return sendJson(
      res,
      200,
      { ok: true, usuario: { id: row.id, u: row.usuario, a: !!row.es_admin } },
      { "Set-Cookie": makeSessionCookie(req, row) }
    );
  } catch (err) {
    return sendJson(res, err.status || 500, { ok: false, error: "No se pudo iniciar sesión." });
  }
};
