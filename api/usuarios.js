const {
  SAFE_USER_RE,
  getMissingEnv,
  sendJson,
  readJsonBody,
  sbRest,
  hashPassword,
  makeSessionCookie,
  checkSameOrigin,
  getSession,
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
    if (!session.a) {
      return sendJson(res, 403, { ok: false, error: "Solo administradores pueden gestionar usuarios." });
    }

    if (req.method === "GET") {
      const r = await sbRest("/esmile_usuarios?select=id,usuario,es_admin,activo&order=created_at.asc");
      if (!r.ok) {
        return sendJson(res, 500, { ok: false, error: "No se pudieron obtener los usuarios." });
      }
      return sendJson(res, 200, {
        ok: true,
        usuarios: (r.data || []).map((x) => ({
          id: x.id,
          u: x.usuario,
          a: !!x.es_admin,
          activo: !!x.activo,
        })),
      });
    }

    if (!checkSameOrigin(req)) {
      return sendJson(res, 403, { ok: false, error: "Origen no permitido." });
    }

    if (req.method === "POST") {
      const body = await readJsonBody(req, 10000);
      const u = String(body.u || "").trim();
      const c = String(body.c || "");
      const a = !!body.a;
      if (!SAFE_USER_RE.test(u)) {
        return sendJson(res, 400, {
          ok: false,
          error: "Usuario inválido (2 a 40 caracteres: letras, números, ., _ o -).",
        });
      }
      if (c.length < 8) {
        return sendJson(res, 400, { ok: false, error: "La contraseña debe tener al menos 8 caracteres." });
      }

      const { salt, hash } = hashPassword(c);
      const ins = await sbRest("/esmile_usuarios", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: {
          usuario: u,
          sal: salt,
          hash,
          es_admin: a,
          activo: true,
          token_version: 1,
        },
      });
      if (ins.status === 409) {
        return sendJson(res, 409, { ok: false, error: "Ese usuario ya existe." });
      }
      if (!ins.ok || !Array.isArray(ins.data) || ins.data.length !== 1) {
        return sendJson(res, 500, { ok: false, error: "No se pudo crear el usuario." });
      }
      const x = ins.data[0];
      return sendJson(res, 201, { ok: true, usuario: { id: x.id, u: x.usuario, a: !!x.es_admin } });
    }

    if (req.method === "PATCH") {
      const body = await readJsonBody(req, 10000);
      const targetUser = String(body.u || session.u).trim();
      const nuevaClave = String(body.c || "");
      if (nuevaClave.length < 8) {
        return sendJson(res, 400, { ok: false, error: "La contraseña debe tener al menos 8 caracteres." });
      }

      const cur = await sbRest(
        `/esmile_usuarios?usuario=eq.${encodeURIComponent(targetUser)}&select=id,usuario,es_admin,token_version&limit=1`
      );
      if (!cur.ok || !Array.isArray(cur.data) || cur.data.length !== 1) {
        return sendJson(res, 404, { ok: false, error: "Usuario no encontrado." });
      }
      const row = cur.data[0];
      const nextTv = Number(row.token_version || 1) + 1;
      const { salt, hash } = hashPassword(nuevaClave);
      const upd = await sbRest(`/esmile_usuarios?id=eq.${encodeURIComponent(row.id)}`, {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: {
          sal: salt,
          hash,
          token_version: nextTv,
          updated_at: new Date().toISOString(),
        },
      });
      if (!upd.ok || !Array.isArray(upd.data) || upd.data.length !== 1) {
        return sendJson(res, 500, { ok: false, error: "No se pudo actualizar la contraseña." });
      }
      const updated = upd.data[0];
      const extraHeaders =
        updated.id === session.id ? { "Set-Cookie": makeSessionCookie(req, updated) } : {};
      return sendJson(res, 200, { ok: true }, extraHeaders);
    }

    if (req.method === "DELETE") {
      const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
      const targetUser = String(url.searchParams.get("u") || "").trim();
      if (!targetUser) {
        return sendJson(res, 400, { ok: false, error: "Falta indicar el usuario." });
      }
      if (targetUser === session.u) {
        return sendJson(res, 400, { ok: false, error: "No puedes eliminar tu propio usuario activo." });
      }
      const del = await sbRest(`/esmile_usuarios?usuario=eq.${encodeURIComponent(targetUser)}`, {
        method: "DELETE",
        headers: { Prefer: "return=representation" },
      });
      if (!del.ok) {
        return sendJson(res, 500, { ok: false, error: "No se pudo eliminar el usuario." });
      }
      if (!Array.isArray(del.data) || del.data.length === 0) {
        return sendJson(res, 404, { ok: false, error: "Usuario no encontrado." });
      }
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 405, { ok: false, error: "Método no permitido." });
  } catch (err) {
    return sendJson(res, err.status || 500, { ok: false, error: "Error gestionando usuarios." });
  }
};
