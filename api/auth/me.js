const { getMissingEnv, sendJson, getSession } = require("../_lib");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return sendJson(res, 405, { ok: false, error: "Método no permitido." });
  }
  const missing = getMissingEnv();
  if (missing.length > 0) {
    return sendJson(res, 503, {
      ok: false,
      modo: "sin_configurar",
      faltan: missing,
    });
  }
  try {
    const session = await getSession(req);
    if (!session) {
      return sendJson(res, 200, { ok: false, modo: "nube", usuario: null });
    }
    return sendJson(res, 200, {
      ok: true,
      modo: "nube",
      usuario: { id: session.id, u: session.u, a: session.a },
    });
  } catch (err) {
    return sendJson(res, 500, { ok: false, modo: "nube", error: "Error verificando sesión." });
  }
};
