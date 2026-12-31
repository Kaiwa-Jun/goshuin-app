"""復元の練習で使う、偽の R2。PUT されたものをフォルダに置き、HEAD に大きさを答えるだけ。

使い方: drill-store.py <置くフォルダ> <決まったポートを書くファイル>（127.0.0.1 だけで待つ）
"""
import http.server
import os
import sys

folder, port_file = sys.argv[1:]


class Store(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def path_on_disk(self):
        return os.path.join(folder, os.path.basename(self.path.split("?")[0]))

    def answer(self, status, length=0):
        self.send_response(status)
        self.send_header("Content-Length", str(length))
        self.end_headers()

    def do_PUT(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        with open(self.path_on_disk(), "wb") as f:
            f.write(body)
        self.answer(200)

    def do_HEAD(self):
        found = os.path.exists(self.path_on_disk())
        self.answer(200 if found else 404, os.path.getsize(self.path_on_disk()) if found else 0)

    def log_message(self, *args):
        pass


server = http.server.HTTPServer(("127.0.0.1", 0), Store)
with open(port_file, "w") as f:
    f.write(str(server.server_port))
server.serve_forever()
