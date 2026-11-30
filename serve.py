# -*- coding: utf-8 -*-
"""影匣 · 本地静态服务
只把当前文件夹通过局域网提供给手机浏览器，不访问外网。
运行：python serve.py [端口]
"""
import http.server
import os
import posixpath
import socket
import socketserver
import sys
from functools import partial
from urllib.parse import unquote, urlparse

ROOT = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PORT = 8801


class LocalServer(socketserver.ThreadingTCPServer):
    # 允许快速重启，保持端口不变；端口冲突由 port_busy() 提前排除。
    allow_reuse_address = True
    daemon_threads = True


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".html": "text/html; charset=utf-8",
        ".apk": "application/vnd.android.package-archive",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass

    def blocked_static_path(self):
        # 旧备份目录里可能有私人影像，绝不能通过普通静态地址被同网段的人直接访问。
        raw = unquote(urlparse(self.path).path).replace("\\", "/")
        while "//" in raw:
            raw = raw.replace("//", "/")
        normalized = posixpath.normpath(raw).lower()
        if normalized == "/backup" or normalized.startswith("/backup/"):
            return True
        # 安卓工程里有签名密钥，构建脚本里有密钥口令，不能通过静态地址暴露
        if normalized == "/android" or normalized.startswith("/android/"):
            return True
        # 版本库目录包含历史对象和本机配置，不通过静态地址暴露
        if normalized == "/.git" or normalized.startswith("/.git/"):
            return True
        if normalized in ("/build_apk.py", "/serve.py"):
            return True
        return False

    def do_GET(self):
        if self.blocked_static_path():
            self.send_error(404)
            return
        super().do_GET()

    def do_HEAD(self):
        if self.blocked_static_path():
            self.send_error(404)
            return
        super().do_HEAD()


def lan_ip():
    try:
        # 只用于查询本机在局域网里的地址，UDP connect 不会真的发送数据
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def port_busy(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.25)
        return probe.connect_ex(("127.0.0.1", port)) == 0


def main():
    requested = int(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_PORT
    os.chdir(ROOT)

    handler = partial(Handler, directory=ROOT)
    httpd = None
    port = requested
    for port in range(requested, requested + 12):
        if port_busy(port):
            continue
        try:
            httpd = LocalServer(("0.0.0.0", port), handler)
            break
        except OSError:
            continue

    if httpd is None:
        print("No free port found. Try: python serve.py 9000")
        return

    ip = lan_ip()
    print("")
    print("  Yingxia / 影匣  is running")
    print("  ---------------------------------------------")
    print(f"  Computer : http://localhost:{port}/")
    print(f"  Phone    : http://{ip}:{port}/")
    print("  ---------------------------------------------")
    print("  Phone and computer must be on the same Wi-Fi.")
    print("  Keep this window open. Press Ctrl+C to stop.")
    print("")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
