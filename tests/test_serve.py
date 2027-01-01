"""HTTP-level tests for serve.py: routing, loopback guards, and /save safety."""

import http.client
import json
import threading
from pathlib import Path

import pytest

import http.server

import serve


@pytest.fixture()
def server(tmp_path, monkeypatch):
    monkeypatch.setenv("EYEGAZE_DATA_DIR", str(tmp_path / "data"))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), serve.Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield httpd, tmp_path / "data"
    httpd.shutdown()
    httpd.server_close()


def request(port, method, path, headers=None, body=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request(method, path, body=body, headers=headers or {})
        resp = conn.getresponse()
        data = resp.read()
        return resp.status, data
    finally:
        conn.close()


def test_root_redirects_to_app(server):
    httpd, _ = server
    status, _ = request(httpd.server_address[1], "GET", "/")
    assert status == 302


def test_env_json_requires_loopback_host(server):
    httpd, _ = server
    port = httpd.server_address[1]
    status, _ = request(port, "GET", "/env.json", headers={"Host": "evil.example.com"})
    assert status == 403
    status, body = request(port, "GET", "/env.json", headers={"Host": "127.0.0.1"})
    assert status == 200
    assert json.loads(body) == {}


def test_env_json_rejects_foreign_origin(server):
    httpd, _ = server
    status, _ = request(httpd.server_address[1], "GET", "/env.json",
                        headers={"Host": "127.0.0.1", "Origin": "http://evil.example.com"})
    assert status == 403


def test_save_config_loopback_only(server):
    httpd, _ = server
    port = httpd.server_address[1]
    status, _ = request(port, "GET", "/save-config", headers={"Host": "rebound.example.com"})
    assert status == 403
    status, body = request(port, "GET", "/save-config", headers={"Host": "127.0.0.1"})
    assert status == 200
    payload = json.loads(body)
    assert payload["base"].endswith("data")
    assert "stimulus" in payload


def test_dotenv_file_never_served(server):
    httpd, _ = server
    status, _ = request(httpd.server_address[1], "GET", "/.env")
    assert status == 404


def test_open_folder_session_rejects_traversal(server):
    httpd, data_dir = server
    port = httpd.server_address[1]
    status, body = request(port, "GET",
                           "/open-folder?which=session&session=..%2F..%2Felsewhere",
                           headers={"Host": "127.0.0.1"})
    assert status == 404, "nonexistent sanitized session must not be opened"
    payload = json.loads(body)
    assert payload["ok"] is False


def test_save_requires_token(server):
    httpd, _ = server
    status, _ = request(httpd.server_address[1], "POST",
                        "/save?session=s1&name=a.txt",
                        headers={"Host": "127.0.0.1"}, body=b"hello")
    assert status == 403


def test_save_requires_loopback_host(server):
    httpd, _ = server
    headers = {"Host": "evil.example.com", "X-EyeGaze-Save": "1",
               "Content-Length": "5"}
    status, _ = request(httpd.server_address[1], "POST",
                        "/save?session=s1&name=a.txt", headers=headers, body=b"hello")
    assert status == 403


def test_save_writes_session_file(server):
    httpd, data_dir = server
    headers = {"Host": "127.0.0.1", "X-EyeGaze-Save": "1",
               "Content-Type": "application/octet-stream", "Content-Length": "5"}
    status, body = request(httpd.server_address[1], "POST",
                           "/save?session=stu_1&name=notes.csv", headers=headers,
                           body=b"hello")
    assert status == 200
    payload = json.loads(body)
    assert payload["ok"] is True and payload["file"] == "notes.csv"
    target = data_dir / "stu_1" / "notes.csv"
    assert target.read_bytes() == b"hello"
    assert (data_dir / "stu_1" / "README.md").is_file(), "session README written"


def test_save_routes_videos_and_images(server):
    httpd, data_dir = server
    headers = {"Host": "127.0.0.1", "X-EyeGaze-Save": "1",
               "Content-Type": "application/octet-stream"}
    for name, sub in (("clip.webm", "videos"), ("shot.png", "images"),
                      ("data.json", "")):
        h = dict(headers)
        h["Content-Length"] = "4"
        status, _ = request(httpd.server_address[1], "POST",
                            f"/save?session=s2&name={name}", headers=h, body=b"data")
        assert status == 200
        expected = data_dir / "s2" / sub / name if sub else data_dir / "s2" / name
        assert expected.is_file(), f"{name} should land in {sub or 'session root'}"


def test_save_sanitizes_path_traversal(server):
    httpd, data_dir = server
    headers = {"Host": "127.0.0.1", "X-EyeGaze-Save": "1",
               "Content-Type": "application/octet-stream", "Content-Length": "4"}
    status, body = request(httpd.server_address[1], "POST",
                           "/save?session=..%2Fescape&name=..%2F..%2Fevil.txt",
                           headers=headers, body=b"data")
    assert status == 200
    payload = json.loads(body)
    assert payload["file"] == "evil.txt"
    assert ".." not in payload["dir"]
    written = Path(payload["dir"]) / "evil.txt"
    assert written.is_file()
    assert data_dir.resolve() in written.resolve().parents, "file stays inside the data dir"
    assert not Path(data_dir).parent.joinpath("evil.txt").exists()


def test_save_rejects_empty_body(server):
    httpd, _ = server
    headers = {"Host": "127.0.0.1", "X-EyeGaze-Save": "1", "Content-Length": "0"}
    status, _ = request(httpd.server_address[1], "POST",
                        "/save?session=s&name=a.txt", headers=headers, body=b"")
    assert status == 400


def test_save_rejects_oversized(server):
    httpd, _ = server
    headers = {"Host": "127.0.0.1", "X-EyeGaze-Save": "1",
               "Content-Length": str(serve.MAX_SAVE_BYTES + 1)}
    status, _ = request(httpd.server_address[1], "POST",
                        "/save?session=s&name=a.txt", headers=headers, body=b"x")
    assert status == 400


def test_sanitize_component():
    for raw in ("../../etc/passwd", "..", ".", "a/b/c"):
        out = serve.sanitize_component(raw)
        assert "/" not in out and "\\" not in out
        assert out not in {".", ".."}
    assert serve.sanitize_component("student one!").startswith("student_one")
    assert serve.sanitize_component("...hidden...") == "hidden"
    assert serve.sanitize_component("a" * 500) == "a" * 120
    assert serve.sanitize_component("") == ""


def test_llm_proxy_requires_known_provider(server):
    httpd, _ = server
    headers = {"Host": "127.0.0.1", "Content-Type": "application/json"}
    status, body = request(httpd.server_address[1], "POST", "/llm",
                           headers=headers, body=json.dumps({"provider": "bogus", "op": "probe"}).encode())
    assert status == 400


def test_llm_proxy_loopback_only(server):
    httpd, _ = server
    headers = {"Host": "evil.example.com", "Content-Type": "application/json"}
    status, _ = request(httpd.server_address[1], "POST", "/llm",
                        headers=headers, body=json.dumps({"provider": "openrouter"}).encode())
    assert status == 403


def test_llm_proxy_reports_missing_key_without_calling_out(server, monkeypatch):
    httpd, _ = server
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    headers = {"Host": "127.0.0.1", "Content-Type": "application/json"}
    status, body = request(httpd.server_address[1], "POST", "/llm",
                           headers=headers,
                           body=json.dumps({"provider": "openrouter", "op": "call",
                                            "model": "m", "prompt": "p"}).encode())
    assert status == 200
    payload = json.loads(body)
    assert payload["ok"] is False
    assert "No openrouter API key" in payload["error"]


def test_llm_proxy_rejects_bad_json(server):
    httpd, _ = server
    headers = {"Host": "127.0.0.1", "Content-Type": "application/json", "Content-Length": "7"}
    status, body = request(httpd.server_address[1], "POST", "/llm",
                           headers=headers, body=b"notjson")
    assert status == 400
