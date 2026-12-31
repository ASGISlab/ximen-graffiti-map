"""本機伺服器：提供網頁、儲存辨識結果與網站用影像、代查 Mapillary 影像網址。只接受本機連線。

只開放白名單內的檔案，config.local.json 裡的 token 不會傳到瀏覽器。
"""
import json
import pathlib
import re
import urllib.error
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import fetch_mapillary

ROOT = pathlib.Path(__file__).parent
PORT = 8765
PUBLIC = re.compile(r"/|/(index|recognize)\.html|/(app|recognizer|views)\.js|/style\.css|/mapillary-logo\.svg|/data/\w+\.json|/images/[\w-]+\.jpg")


class Handler(SimpleHTTPRequestHandler):
    def local(self):
        """擋掉其他網站借用瀏覽器對本機發出的請求。"""
        port = self.server.server_port
        return self.headers.get("Host") in {f"localhost:{port}", f"127.0.0.1:{port}"}

    def do_GET(self):
        path = self.path.split("?")[0]
        if not self.local():
            return self.send_error(403)
        if m := re.fullmatch(r"/mapillary/(\d+)", path):
            return self.mapillary(m[1])
        if not PUBLIC.fullmatch(path):
            return self.send_error(404)
        super().do_GET()

    do_HEAD = do_GET

    def mapillary(self, image_id):
        """影像網址會過期，所以每次向 API 查詢最新網址再轉址。"""
        try:
            url = fetch_mapillary.api(image_id, fields="thumb_2048_url")["thumb_2048_url"]
        except RuntimeError:
            return self.send_error(503, "Mapillary token not configured")
        except (urllib.error.URLError, KeyError):
            return self.send_error(502, "Mapillary lookup failed")
        self.send_response(302)
        self.send_header("Location", url)
        self.end_headers()

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_POST(self):
        origin = f"http://{self.headers.get('Host')}"
        image = re.fullmatch(r"/api/images/(mapillary-\d+)", self.path)
        if not self.local() or not (image or self.path == "/api/detections") or self.headers.get("Origin") != origin:
            return self.send_error(403)
        size = int(self.headers.get("Content-Length", 0))
        if not 0 < size < 5_000_000:
            return self.send_error(413)
        if image:
            return self.save_image(image[1], self.rfile.read(size))
        try:
            payload = json.loads(self.rfile.read(size))
            if not isinstance(payload["items"], list):
                raise TypeError
        except (ValueError, KeyError, TypeError):
            return self.send_error(400)
        (pathlib.Path(self.directory) / "data" / "detections.json").write_text(
            json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
        self.send_response(204)
        self.end_headers()

    def save_image(self, name, data):
        if not data.startswith(b"\xff\xd8"):
            return self.send_error(400)
        folder = pathlib.Path(self.directory) / "images"
        folder.mkdir(exist_ok=True)
        (folder / f"{name}.jpg").write_bytes(data)
        self.send_response(204)
        self.end_headers()


def serve(port=PORT, root=ROOT):
    ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=str(root))).serve_forever()


if __name__ == "__main__":
    print(f"http://localhost:{PORT}")
    serve()
