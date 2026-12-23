# E-Smile

Sistema de gestión odontológica (pacientes, odontograma, formulario 033, agenda, pagos/cobros/gastos, adjuntos y generación de PDF).

Funciona en **tres modos**:
1. **Clínica compartida en la nube (Vercel + Supabase):** cualquier persona con el enlace y su usuario asignado se conecta a la misma clínica desde cualquier computadora, tablet o celular.
2. **PC local con Python (`esmile.py`):** datos en SQLite (`~/E-Smile-datos/esmile.db`) y adjuntos en disco.
3. **Modo local del navegador (temporal):** si se despliega en Vercel sin configurar las variables de entorno de Supabase, guarda los datos solo en ese navegador (`localStorage` + `IndexedDB`).

---

## Configurar la clínica compartida en Vercel + Supabase (plan gratuito)

### 1. Crear proyecto en Supabase
1. Entra a [https://supabase.com](https://supabase.com) y crea un proyecto gratuito.
2. En el menú izquierdo abre **SQL Editor → New query**.
3. Pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**.
   - Esto crea las tablas `esmile_estado` y `esmile_usuarios` (con **RLS activado** y acceso público bloqueado) y el bucket privado `esmile-adjuntos` para radiografías, fotos y PDFs.

### 2. Obtener las claves de Supabase
En tu proyecto de Supabase ve a **Project Settings → API**:
- **Project URL** → `SUPABASE_URL`
- **service_role (secret)** → `SUPABASE_SERVICE_ROLE_KEY` *(nunca la pegues en el código ni en GitHub; solo en Vercel)*

### 3. Agregar variables de entorno en Vercel
En Vercel abre tu proyecto → **Settings → Environment Variables** y agrega:

| Variable | Valor |
| --- | --- |
| `SUPABASE_URL` | URL de tu proyecto de Supabase (`https://xxxx.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave `service_role` de Supabase |
| `ESMILE_SESSION_SECRET` | Cadena aleatoria secreta de al menos 32 caracteres (ej. generada con `openssl rand -hex 32`) |
| `ESMILE_ADMIN_PASSWORD` | Contraseña inicial del usuario `admin` (mínimo 8 caracteres) |

### 4. Redesplegar en Vercel
Ve a **Deployments → Redeploy** (o espera al redespliegue automático).

### 5. Crear usuarios asignados de la clínica
1. Entra al enlace de tu app en Vercel con el usuario `admin` y la contraseña definida en `ESMILE_ADMIN_PASSWORD`.
2. Ve al módulo **Usuarios** para crear cuentas con acceso limitado (`Pacientes`, `Odontograma`, `Formulario 033` y agenda del día; sin acceso a finanzas ni administración).
3. Comparte el enlace de Vercel y cada usuario/contraseña con el personal autorizado.
4. Desde **Usuarios** también puedes quitar el acceso a un usuario en cualquier momento, y desde **Administrador** puedes cambiar tu contraseña (esto cierra sesiones anteriores automáticamente).

> **Nota sobre uso simultáneo:** E-Smile verifica la versión de los datos al guardar. Si dos personas guardan al mismo tiempo, avisa antes de sobrescribir cambios y ofrece el botón **Sincronizar** en el menú lateral para cargar los datos más recientes.

---

## Uso local en PC (Windows)
- Ejecuta `Iniciar_E-Smile.bat` (requiere Python 3).
- Para generar un ejecutable `.exe`, ejecuta `Crear_EXE.bat`.
