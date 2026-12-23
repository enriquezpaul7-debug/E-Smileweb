const { sendJson, clearSessionCookie, checkSameOrigin } = require("../_lib");

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return sendJson(res, 405, { ok: false, error: "Método no permitido." });
  }
  if (!checkSameOrigin(req)) {
    return sendJson(res, 403, { ok: false, error: "Origen no permitido." });
  }
  return sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie(req) });
};
