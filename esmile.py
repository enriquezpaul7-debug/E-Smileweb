"""E-Smile: servidor local (solo esta PC). Datos en la carpeta E-Smile-datos de tu usuario."""
import json, mimetypes, secrets, sqlite3, sys, threading, webbrowser
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

AQUI = Path(getattr(sys, "_MEIPASS", Path(__file__).parent))
DATOS = Path.home() / "E-Smile-datos"
ARCHIVOS, RESPALDOS = DATOS / "adjuntos", DATOS / "respaldos"
for carpeta in (ARCHIVOS, RESPALDOS):
    carpeta.mkdir(parents=True, exist_ok=True)
PUERTO, CLAVE = 8765, secrets.token_hex(16)
PERMITIDOS = {".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".pdf", ".dcm", ".zip", ".tif", ".tiff"}
candado = threading.Lock()
db = sqlite3.connect(DATOS / "esmile.db", check_same_thread=False)
db.execute("CREATE TABLE IF NOT EXISTS estado(id INTEGER PRIMARY KEY, version INTEGER, datos TEXT)")
db.execute("INSERT OR IGNORE INTO estado VALUES(1,0,'null')")
db.commit()


class App(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def enviar(self, cuerpo, tipo="application/json", codigo=200, extra=()):
        self.send_response(codigo)
        for k, v in (("Content-Type", tipo), ("Content-Length", len(cuerpo)),
                     ("X-Content-Type-Options", "nosniff"), ("Cache-Control", "no-store"), *extra):
            self.send_header(k, str(v))
        self.end_headers()
        self.wfile.write(cuerpo)

    def local(self):
        return self.headers.get("Host") == f"127.0.0.1:{PUERTO}"

    def do_GET(self):
        if not self.local():
            return self.enviar(b"", codigo=403)
        if self.path == "/":
            html = (AQUI / "esmile.html").read_text(encoding="utf-8").replace("__CLAVE__", CLAVE)
            return self.enviar(html.encode(), "text/html; charset=utf-8")
        if self.path in ("/h2c.js", "/jspdf.js"):
            return self.enviar((AQUI / self.path[1:]).read_bytes(), "text/javascript")
        if self.path == "/datos" and self.headers.get("X-Clave") == CLAVE:
            with candado:
                version, datos = db.execute("SELECT version,datos FROM estado").fetchone()
            return self.enviar(f'{{"version":{version},"datos":{datos}}}'.encode())
        if self.path.startswith("/archivo/"):
            ruta = ARCHIVOS / Path(self.path).name
            if ruta.is_file():
                tipo = mimetypes.guess_type(ruta.name)[0] or "application/octet-stream"
                return self.enviar(ruta.read_bytes(), tipo)
        self.enviar(b"", codigo=404)

    def do_POST(self):
        largo = int(self.headers.get("Content-Length", 0))
        if not self.local() or self.headers.get("X-Clave") != CLAVE or largo > 100_000_000:
            return self.enviar(b"", codigo=403)
        cuerpo = self.rfile.read(largo)
        if self.path == "/datos":
            pedido = json.loads(cuerpo)
            with candado, db:
                hecho = db.execute("UPDATE estado SET version=version+1, datos=? WHERE version=?",
                                   (json.dumps(pedido["datos"]), pedido["version"])).rowcount
            return self.enviar(b"{}", codigo=200 if hecho else 409)
        if self.path.startswith("/archivo/"):
            extension = Path(self.path).suffix.lower()
            if extension in PERMITIDOS:
                nombre = secrets.token_hex(12) + extension
                (ARCHIVOS / nombre).write_bytes(cuerpo)
                return self.enviar(json.dumps({"u": "/archivo/" + nombre}).encode())
        self.enviar(b"", codigo=400)


def respaldar():
    copia = sqlite3.connect(RESPALDOS / f"esmile_{date.today()}.db")
    db.backup(copia)
    copia.close()


if __name__ == "__main__":
    direccion = f"http://127.0.0.1:{PUERTO}/"
    try:
        servidor = ThreadingHTTPServer(("127.0.0.1", PUERTO), App)
    except OSError:  # ya está abierta
        webbrowser.open(direccion)
        sys.exit()
    respaldar()
    print("E-Smile está funcionando. NO cierres esta ventana mientras la uses.")
    threading.Timer(0.5, webbrowser.open, [direccion]).start()
    servidor.serve_forever()
