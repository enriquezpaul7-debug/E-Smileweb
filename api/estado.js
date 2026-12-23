const {
  getMissingEnv,
  sendJson,
  readJsonBody,
  sbRest,
  checkSameOrigin,
  getSession,
} = require("./_lib");

function normalizeDatos(raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  return {
    P: Array.isArray(d.P) ? d.P : [],
    MV: Array.isArray(d.MV) ? d.MV : [],
    TR: Array.isArray(d.TR) ? d.TR : [],
    CT: Array.isArray(d.CT) ? d.CT : [],
    ES: Array.isArray(d.ES) ? d.ES : [],
  };
}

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

    if (req.method === "GET") {
      const r = await sbRest("/esmile_estado?id=eq.1&select=version,datos,updated_at,updated_by&limit=1");
      if (!r.ok || !Array.isArray(r.data) || r.data.length !== 1) {
        return sendJson(res, 500, {
          ok: false,
          error: "No se pudo leer el estado de la clínica. Revisa supabase/schema.sql.",
        });
      }
      const row = r.data[0];
      const datos = normalizeDatos(row.datos);
      if (!session.a) {
        // Usuarios limitados no reciben datos financieros ni de gestión administrativa
        datos.MV = [];
        datos.TR = [];
      }
      return sendJson(res, 200, {
        version: Number(row.version || 0),
        datos,
        updated_at: row.updated_at || null,
        updated_by: row.updated_by || null,
      });
    }

    if (req.method === "POST") {
      if (!checkSameOrigin(req)) {
        return sendJson(res, 403, { ok: false, error: "Origen no permitido." });
      }
      const body = await readJsonBody(req);
      const clientVersion = Number(body.version);
      if (!Number.isInteger(clientVersion) || clientVersion < 0 || !body.datos || typeof body.datos !== "object") {
        return sendJson(res, 400, { ok: false, error: "Solicitud inválida." });
      }

      const incoming = normalizeDatos(body.datos);
      let toSave = incoming;

      if (!session.a) {
        // Preservar MV, TR, CT y ES existentes cuando guarda un usuario limitado
        const cur = await sbRest("/esmile_estado?id=eq.1&select=version,datos&limit=1");
        if (!cur.ok || !Array.isArray(cur.data) || cur.data.length !== 1) {
          return sendJson(res, 500, { ok: false, error: "Error leyendo estado actual." });
        }
        const curRow = cur.data[0];
        if (Number(curRow.version || 0) !== clientVersion) {
          return sendJson(res, 409, { ok: false, error: "Conflicto de versión." });
        }
        const curDatos = normalizeDatos(curRow.datos);
        toSave = {
          P: incoming.P,
          MV: curDatos.MV,
          TR: curDatos.TR,
          CT: curDatos.CT,
          ES: curDatos.ES,
        };
      }

      const patch = await sbRest(
        `/esmile_estado?id=eq.1&version=eq.${clientVersion}`,
        {
          method: "PATCH",
          headers: { Prefer: "return=representation" },
          body: {
            version: clientVersion + 1,
            datos: toSave,
            updated_at: new Date().toISOString(),
            updated_by: session.u,
          },
        }
      );

      if (!patch.ok) {
        return sendJson(res, 500, { ok: false, error: "No se pudo guardar en la base de datos." });
      }
      if (!Array.isArray(patch.data) || patch.data.length === 0) {
        return sendJson(res, 409, {
          ok: false,
          error: "Otro usuario guardó cambios antes que tú. Recarga la página.",
        });
      }
      return sendJson(res, 200, {
        ok: true,
        version: Number(patch.data[0].version),
      });
    }

    return sendJson(res, 405, { ok: false, error: "Método no permitido." });
  } catch (err) {
    return sendJson(res, err.status || 500, { ok: false, error: "Error procesando datos de la clínica." });
  }
};
