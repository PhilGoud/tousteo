"""Couche HTTP Toustéo : assets statiques (cache RAM, ETag/304, Gzip, WebP), tag de version & Gotify."""

from __future__ import annotations

import gzip
import io
import hashlib
import json
import os
import pathlib
import re
import uuid
import time
import urllib.parse
import urllib.request

from flask import Flask, jsonify, request, send_file, send_from_directory


def minify_css_text(src: str) -> str:
    src = re.sub(r"/\*.*?\*/", "", src, flags=re.DOTALL)
    src = re.sub(r"\s+", " ", src)
    src = re.sub(r"\s*([{}:;,>~])\s*", r"\1", src)
    return src.replace(";}", "}").strip()


def minify_js_text(src: str) -> str:
    lines = [line.strip() for line in src.splitlines() if line.strip() and not line.strip().startswith("//")]
    out = " ".join(lines)
    return re.sub(r"\s*([=()+\-*/<>!&|?:;,{}])\s*", r"\1", out).strip()


def minify_html_text(src: str) -> str:
    src = re.sub(r"<!--[\s\S]*?-->", "", src)
    src = re.sub(r">\s+<", "><", src)
    return re.sub(r"\s{2,}", " ", src).strip()


class WebServer:
    def __init__(self, app: Flask, base_dir: pathlib.Path | str | None = None):
        self.app = app
        self.base_dir = pathlib.Path(base_dir).resolve() if base_dir else pathlib.Path(__file__).resolve().parent
        self.boot_asset_tag = f"v{int(time.time())}"
        self._asset_tag_cache = {"ts": 0.0, "tag": self.boot_asset_tag}
        self.minified_asset_cache: dict[str, tuple] = {}
        self.gotify_valid = False

    def check_gotify_config(self) -> bool:
        gotify_url = (os.environ.get("GOTIFY_URL") or "").strip().rstrip("/")
        gotify_token = (os.environ.get("GOTIFY_TOKEN") or "").strip()
        if not gotify_url or not gotify_token:
            self.gotify_valid = False
            print("ℹ Gotify non configuré : bouton masqué.", flush=True)
            return False
        try:
            req = urllib.request.Request(f"{gotify_url}/health", method="GET")
            with urllib.request.urlopen(req, timeout=5) as resp:
                ok = 200 <= resp.getcode() < 300
        except Exception:
            ok = False
        self.gotify_valid = ok
        if ok:
            print("✔ Configuration Gotify validée au démarrage.", flush=True)
        else:
            print("⚠ Serveur Gotify inaccessible au démarrage : bouton désactivé.", flush=True)
        return self.gotify_valid

    def current_asset_tag(self) -> str:
        now_m = time.monotonic()
        if (now_m - self._asset_tag_cache["ts"]) < 5.0:
            return self._asset_tag_cache["tag"]
        best = 0
        for rel in ("script.js", "sw.js", "style.css", "templates/style.css", "templates/index.html", "templates/display.html"):
            cand = self.base_dir / rel
            if cand.exists():
                try:
                    best = max(best, int(cand.stat().st_mtime))
                except OSError:
                    pass
        tag = f"v{best}" if best > 0 else self.boot_asset_tag
        self._asset_tag_cache["ts"] = now_m
        self._asset_tag_cache["tag"] = tag
        return tag

    def apply_boot_asset_tag(self, text: str) -> str:
        if not text:
            return text
        tag = self.current_asset_tag()
        text = re.sub(r"(\?v=)v?[0-9A-Za-z_.-]+", rf"\g<1>{tag}", text)
        return re.sub(r"(tousteo-)v[0-9A-Za-z_.-]+", rf"\g<1>{tag}", text)

    def optimize_startup_assets(self) -> None:
        try:
            from PIL import Image
            for folder in (self.base_dir, self.base_dir / "templates", self.base_dir / "static"):
                if not folder.exists():
                    continue
                for img_path in folder.rglob("*"):
                    if img_path.suffix.lower() in {".png", ".jpg", ".jpeg"}:
                        webp_path = img_path.with_suffix(".webp")
                        try:
                            if webp_path.exists() and webp_path.stat().st_mtime >= img_path.stat().st_mtime:
                                continue
                            with Image.open(img_path) as im:
                                im.convert("RGBA").save(webp_path, "WEBP", quality=82, method=6)
                        except Exception:
                            pass
        except Exception:
            pass

        for folder in (self.base_dir, self.base_dir / "templates", self.base_dir / "static"):
            if not folder.exists():
                continue
            for f in folder.rglob("*"):
                if not f.is_file() or any(part in {".git", "__pycache__", "data"} for part in f.parts):
                    continue
                ext = f.suffix.lower()
                if ext not in {".js", ".css"}:
                    continue
                try:
                    cur_mtime = f.stat().st_mtime
                    raw = f.read_text(encoding="utf-8")
                    out_txt = minify_css_text(raw) if ext == ".css" else raw
                    body_bytes = out_txt.encode("utf-8")
                    gz_cand = gzip.compress(body_bytes, compresslevel=6) if len(body_bytes) >= 500 else None
                    gz_bytes = gz_cand if (gz_cand is not None and len(gz_cand) < len(body_bytes)) else None
                    etag = '"' + hashlib.md5(body_bytes).hexdigest() + '"'
                    self.minified_asset_cache[str(f)] = (cur_mtime, body_bytes, gz_bytes, etag)
                except Exception:
                    pass

    def serve_cached_web_asset(self, rel_filename: str, mimetype: str, max_age: int = 86400):
        target = None
        for folder in (self.base_dir, self.base_dir / "static", self.base_dir / "templates"):
            cand = folder / rel_filename
            if cand.exists() and cand.is_file():
                target = cand
                break
        if target is None:
            return ("Not Found", 404)
        try:
            cur_mtime = target.stat().st_mtime
        except OSError:
            cur_mtime = 0
        cache_entry = self.minified_asset_cache.get(str(target))
        if isinstance(cache_entry, tuple) and len(cache_entry) == 4 and cache_entry[0] == cur_mtime:
            _, body_bytes, gz_bytes, etag = cache_entry
        else:
            raw_txt = target.read_text(encoding="utf-8")
            out_txt = minify_css_text(raw_txt) if target.suffix.lower() == ".css" else raw_txt
            body_bytes = out_txt.encode("utf-8")
            gz_cand = gzip.compress(body_bytes, compresslevel=6) if len(body_bytes) >= 500 else None
            gz_bytes = gz_cand if (gz_cand is not None and len(gz_cand) < len(body_bytes)) else None
            etag = '"' + hashlib.md5(body_bytes).hexdigest() + '"'
            self.minified_asset_cache[str(target)] = (cur_mtime, body_bytes, gz_bytes, etag)

        if request.headers.get("If-None-Match") == etag:
            resp_304 = self.app.response_class(status=304)
            resp_304.headers["ETag"] = etag
            resp_304.headers["Cache-Control"] = f"public, max-age={max_age}"
            return resp_304

        if gz_bytes is not None and "gzip" in request.headers.get("Accept-Encoding", "").lower():
            resp = self.app.response_class(gz_bytes, status=200, mimetype=mimetype)
            resp.headers["Content-Encoding"] = "gzip"
            resp.headers["Vary"] = "Accept-Encoding"
        else:
            resp = self.app.response_class(body_bytes, status=200, mimetype=mimetype)
        resp.headers["ETag"] = etag
        resp.headers["Cache-Control"] = f"public, max-age={max_age}"
        return resp

    def serve_sw_js(self):
        sw_path = next((f / "sw.js" for f in (self.base_dir, self.base_dir / "static", self.base_dir / "templates") if (f / "sw.js").is_file()), None)
        if sw_path is None:
            return ("Not Found", 404)
        sw_txt = self.apply_boot_asset_tag(sw_path.read_text(encoding="utf-8"))
        resp = self.app.response_class(sw_txt.encode("utf-8"), status=200, mimetype="application/javascript; charset=utf-8")
        resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        resp.headers["Pragma"] = "no-cache"
        return resp

    def serve_logo_png(self):
        if os.path.exists("/app/logo.png"):
            return send_from_directory("/app", "logo.png", mimetype="image/png")
        gen_png = "/app_tmp/logo_fallback.png"
        if os.path.exists("/app/logo.webp"):
            if not os.path.exists(gen_png):
                try:
                    from PIL import Image
                    os.makedirs(os.path.dirname(gen_png), exist_ok=True)
                    with Image.open("/app/logo.webp") as im:
                        im.convert("RGBA").save(gen_png, format="PNG")
                except Exception:
                    gen_png = ""
            if gen_png and os.path.exists(gen_png):
                return send_from_directory("/app_tmp", "logo_fallback.png", mimetype="image/png")
            return send_from_directory("/app", "logo.webp", mimetype="image/webp")
        return ("Not Found", 404)

    def serve_logo_webp(self):
        for cand, mime in (
            (self.base_dir / "logo.webp", "image/webp"),
            (self.base_dir / "templates" / "logo.webp", "image/webp"),
            (self.base_dir / "static" / "logo.webp", "image/webp"),
            (self.base_dir / "logo.png", "image/png"),
            (self.base_dir / "templates" / "logo.png", "image/png"),
            (self.base_dir / "static" / "logo.png", "image/png"),
        ):
            if cand.exists():
                resp = send_file(str(cand), mimetype=mime, conditional=True)
                resp.headers["Cache-Control"] = "public, max-age=86400"
                return resp
        return ("Not found", 404)

    def _cleanup_old_suggestion_images(self, max_age_sec: int = 7 * 86400, interval_sec: int = 7 * 86400) -> None:
        try:
            img_dir = self._suggestions_img_dir()
            stamp = img_dir / ".last_weekly_cleanup"
            now = time.time()
            try:
                if stamp.is_file() and (now - stamp.stat().st_mtime) < interval_sec:
                    return
            except OSError:
                pass
            cutoff = now - max_age_sec
            for f in img_dir.iterdir():
                if f.name.startswith("."):
                    continue
                if f.is_file() and f.stat().st_mtime < cutoff:
                    f.unlink(missing_ok=True)
            stamp.write_text(str(int(now)), encoding="utf-8")
        except Exception:
            pass

    def _suggestions_img_dir(self) -> pathlib.Path:
        tmp_dir = pathlib.Path(os.environ.get("TMP_DIR", "/app/tmp"))
        img_dir = tmp_dir / "suggestions_img"
        img_dir.mkdir(parents=True, exist_ok=True)
        return img_dir

    def _save_suggestion_image(self, file_storage) -> str | None:
        if not file_storage:
            return None
        raw = file_storage.read(5 * 1024 * 1024 + 1)
        if not raw or len(raw) > 5 * 1024 * 1024:
            raise ValueError("Image trop lourde (max 5 Mo)")
        try:
            from PIL import Image
            with Image.open(io.BytesIO(raw)) as im:
                im = im.convert("RGB")
                im.thumbnail((1280, 1280))
                guid = uuid.uuid4().hex
                fname = f"{guid}.webp"
                out_path = self._suggestions_img_dir() / fname
                im.save(out_path, format="WEBP", quality=82, method=4)
                return fname
        except ValueError:
            raise
        except Exception:
            raise ValueError("Format d'image non supporté")

    def serve_suggestion_image(self, filename: str):
        safe = pathlib.Path(filename or "").name
        if not re.fullmatch(r"[0-9a-f]{32}\.webp", safe):
            return ("Not Found", 404)
        target = self._suggestions_img_dir() / safe
        if not target.is_file():
            return ("Not Found", 404)
        resp = send_file(str(target), mimetype="image/webp", conditional=True)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Cache-Control"] = "private, max-age=86400"
        return resp

    def feedback_response(self):
        gotify_url = (os.environ.get("GOTIFY_URL") or "").strip().rstrip("/")
        gotify_token = (os.environ.get("GOTIFY_TOKEN") or "").strip()
        if not gotify_url or not gotify_token:
            return jsonify({"ok": False, "error": "Gotify non configuré"}), 503

        self._cleanup_old_suggestion_images()
        image_fname = None

        if request.content_type and "multipart/form-data" in request.content_type.lower():
            message_text = (request.form.get("message") or request.values.get("message") or "").strip()
            contact_text = (request.form.get("contact") or request.values.get("contact") or "").strip()
            img_file = request.files.get("image")
            if img_file and (img_file.filename or img_file.mimetype):
                try:
                    image_fname = self._save_suggestion_image(img_file)
                except ValueError as ve:
                    return jsonify({"ok": False, "error": str(ve)}), 400
        else:
            data = request.get_json(silent=True) or {}
            message_text = (data.get("message") or "").strip()
            contact_text = (data.get("contact") or "").strip()

        if not message_text:
            return jsonify({"ok": False, "error": "Message vide"}), 400

        body = message_text[:2000]
        if contact_text:
            body += f"\n\n--- Contact facultatif ---\n{contact_text[:300]}"

        payload_gotify = {
            "title": "Toustéo — Suggestion / Retour",
            "message": body,
            "priority": 4,
        }
        if image_fname:
            base_pub = (os.environ.get("PUBLIC_BASE_URL") or request.host_url).strip().rstrip("/")
            img_url = f"{base_pub}/api/feedback/image/{image_fname}"
            body += f"\n\n![Capture]({img_url})\n[Ouvrir l'image]({img_url})"
            payload_gotify["message"] = body
            payload_gotify["extras"] = {"client::display": {"contentType": "text/markdown"}}

        try:
            req = urllib.request.Request(
                f"{gotify_url}/message?token={urllib.parse.quote(gotify_token)}",
                data=json.dumps(payload_gotify).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                status = resp.getcode()
            return jsonify({"ok": 200 <= status < 300})
        except Exception:
            return jsonify({"ok": False, "error": "Échec de l'envoi Gotify"}), 502

    def gzip_after_request(self, response):
        try:
            if not response.direct_passthrough and response.status_code == 200 and (response.mimetype or "").lower() == "text/html" and "Content-Encoding" not in response.headers:
                html_txt = response.get_data(as_text=True)
                updated_html = self.apply_boot_asset_tag(html_txt)
                if updated_html != html_txt:
                    response.set_data(updated_html.encode("utf-8"))
                    response.headers.pop("Content-Length", None)
        except Exception:
            pass
        try:
            if response.direct_passthrough or response.status_code < 200 or response.status_code in (204, 304) or "Content-Encoding" in response.headers:
                return response
            if "gzip" not in request.headers.get("Accept-Encoding", "").lower():
                return response
            mime = (response.mimetype or "").lower()
            if not (mime.startswith("text/") or "json" in mime or "javascript" in mime or "xml" in mime):
                return response
            data = response.get_data()
            if not data or len(data) < 500:
                return response
            compressed = gzip.compress(data, compresslevel=6)
            if len(compressed) < len(data):
                response.set_data(compressed)
                response.headers["Content-Encoding"] = "gzip"
                response.headers["Content-Length"] = str(len(compressed))
                vary = response.headers.get("Vary", "")
                if "accept-encoding" not in vary.lower():
                    response.headers["Vary"] = (vary + ", Accept-Encoding").lstrip(", ")
        except Exception:
            pass
        return response

    def register_routes(self) -> None:
        self.app.add_url_rule("/script.js", "serve_script_js", lambda: self.serve_cached_web_asset("script.js", "application/javascript; charset=utf-8", 86400))
        def _style():
            r = self.serve_cached_web_asset("style.css", "text/css", 86400)
            r.headers["Content-Type"] = "text/css; charset=utf-8"
            return r
        self.app.add_url_rule("/style.css", "serve_style_css", _style)
        self.app.add_url_rule("/home-logo.webp", "home_logo", lambda: send_from_directory("/app", "home-logo.webp", mimetype="image/webp"))
        self.app.add_url_rule("/manifest.json", "serve_manifest_json", lambda: self.serve_cached_web_asset("manifest.json", "application/manifest+json; charset=utf-8", 3600))
        self.app.add_url_rule("/sw.js", "serve_sw_js", self.serve_sw_js)
        self.app.add_url_rule("/logo.png", "serve_logo_png", self.serve_logo_png)
        self.app.add_url_rule("/logo.webp", "serve_logo_webp", self.serve_logo_webp)
        self.app.add_url_rule("/api/feedback", "api_feedback", self.feedback_response, methods=["POST"])
        self.app.add_url_rule("/api/feedback/image/<filename>", "api_feedback_image", self.serve_suggestion_image)
        self.app.after_request(self.gzip_after_request)
