"""The running engine: who gets in, what an AI app may do, and that a person's work is never lost. Runs in a throw-away copy."""
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Engine(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        cls.addClassCleanup(shutil.rmtree, cls.dir, True)
        for d in ("fulato_studio", "connect"):
            shutil.copytree(ROOT / d, cls.dir / "app" / d, ignore=shutil.ignore_patterns("__pycache__"))
        cls.home = cls.dir / "home"
        (cls.home / ".cursor").mkdir(parents=True)
        cls.port = free_port()
        cls.env = {**os.environ, "FULATO_STUDIO_HOME": str(cls.home / ".fulato-studio"), "USERPROFILE": str(cls.home), "HOME": str(cls.home), "APPDATA": str(cls.home / "AppData"), "PYTHONUTF8": "1", "FULATO_UPDATE_FROM": "http://127.0.0.1:1"}
        cls.p = subprocess.Popen([sys.executable, "-m", "fulato_studio", "--port", str(cls.port)], cwd=cls.dir / "app", env=cls.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                 creationflags=0x08000000 if os.name == "nt" else 0)
        cls.addClassCleanup(cls.stop)
        for _ in range(150):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cls.port}/api/ping", timeout=1).read()
                break
            except OSError:
                time.sleep(0.2)
        for _ in range(50):
            f = cls.dir / "app" / "data" / "ai" / "local.key"
            if f.exists() and (cls.home / ".fulato-studio" / "app.json").exists():
                break
            time.sleep(0.1)
        cls.key = f.read_text(encoding="utf-8")

    @classmethod
    def stop(cls):
        if os.name == "nt":  # a virtual environment starts the real program as a child
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(cls.p.pid)], capture_output=True, creationflags=0x08000000)
        else:
            cls.p.terminate()
        cls.p.wait(10)

    def ask(self, path, body=None, raw=None, method=None, **head):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", raw if raw is not None else None if body is None else json.dumps(body).encode(), method=method,
                                   headers={"Content-Type": "application/json", **{k.replace("_", "-"): v for k, v in head.items()}})
        try:
            with urllib.request.urlopen(r, timeout=60) as x:
                t = x.read()
                return x.status, json.loads(t) if t[:1] in (b"{", b"[") else t
        except urllib.error.HTTPError as e:
            t = e.read()
            return e.code, json.loads(t) if t[:1] in (b"{", b"[") else t

    def mcp(self, method, params=None, key=None, **head):
        return self.ask("/mcp", {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}, Authorization=f"Bearer {key or self.key}", **{"X_AI_App": "claude-code", **head})

    def tool(self, tool, key=None, **a):
        s, r = self.mcp("tools/call", {"name": tool, "arguments": a}, key)
        self.assertEqual(s, 200, r)
        r = r["result"]
        t = r["content"][0]["text"]
        return (t if r.get("isError") else json.loads(t) if t[:1] in "{[" else t), bool(r.get("isError"))

    # ── who gets in ──
    def test_this_computer_needs_no_sign_in_and_others_get_nothing(self):
        for p in ("/api/auth/me", "/api/connect", "/api/video/studio/projects", "/api/video/studio/media", "/api/watch/abc"):
            for head in ({"Host": "evil.example"}, {"Sec_Fetch_Site": "cross-site"}, {"Origin": "https://evil.example"}, {"X_Forwarded_For": "1.2.3.4"}, {"Origin": "null"}):
                with self.subTest(p=p, head=head):
                    self.assertIn(self.ask(p, **head)[0], (401, 403, 429))
        s, me = self.ask("/api/auth/me")
        self.assertEqual((s, me["user"]["role"]), (200, "admin"))

    def test_a_website_can_not_lock_the_real_apps_out(self):
        for _ in range(15):
            self.ask("/api/status", Origin="https://evil.example")
            self.mcp("ping", key="fsk_wrong")
        self.assertEqual(self.mcp("ping")[0], 200)

    def test_the_ai_address_needs_its_key(self):
        self.assertEqual(self.mcp("tools/list")[0], 200)
        self.assertEqual(self.mcp("tools/list", key="fsk_wrong")[0], 401)
        self.assertEqual(self.mcp("tools/list", key="x")[0], 401)
        self.assertEqual(self.mcp("tools/list", Origin=f"http://localhost:{self.port}")[0], 403)
        self.assertIn(self.mcp("tools/list", Host="evil.example")[0], (401, 429))  # the computer's own key does not work through a tunnel
        self.assertEqual(self.ask("/mcp", method="GET")[0], 405)
        self.assertEqual(self.ask("/mcp", raw=b"{no", Authorization=f"Bearer {self.key}")[0], 400)
        self.assertEqual(self.ask("/mcp", raw=b"[]", Authorization=f"Bearer {self.key}")[0], 400)
        self.assertEqual(self.ask("/mcp", raw=b" " * (4 * 1024 ** 2 + 9), Authorization=f"Bearer {self.key}")[0], 413)
        self.assertEqual(self.mcp("nope")[1]["error"]["code"], -32601)

    def test_a_key_is_shown_once_and_can_be_taken_back(self):
        s, r = self.ask("/api/connect/key", {"name": "My agent"})
        key, row = r["key"], next(k for k in r["keys"] if k["name"] == "My agent")
        self.assertEqual(self.mcp("tools/list", key=key)[0], 200)
        self.assertNotIn(key, json.dumps(self.ask("/api/connect")[1]))
        self.assertNotIn(key, (self.dir / "app/data/ai/keys.json").read_text(encoding="utf-8"))
        self.ask("/api/connect/unkey", {"id": row["id"]})
        self.assertEqual(self.mcp("tools/list", key=key)[0], 401)

    # ── what an AI app may do ──
    def test_tools_are_described(self):
        for t in self.mcp("tools/list")[1]["result"]["tools"]:
            with self.subTest(t=t["name"]):
                self.assertGreater(len(t["description"]), 20)
                self.assertEqual(t["inputSchema"]["type"], "object")
                self.assertLessEqual(set(t["inputSchema"].get("required", [])), set(t["inputSchema"]["properties"]))

    def test_pause_and_switch_off_stop_every_change(self):
        pid = self.new("Pause")
        for on, off in ((("pause", {"on": True}), ("pause", {"on": False})), (("block", {"name": "Claude Code", "on": True}), ("block", {"name": "Claude Code", "on": False}))):
            with self.subTest(on=on):
                self.ask(f"/api/connect/{on[0]}", on[1])
                try:
                    t, bad = self.tool("edit_project", project=pid, summary="x", steps=[{"op": "add_text", "text": "x", "start": 0}])
                    self.assertTrue(bad, t)
                    self.assertTrue(self.tool("create_project", name="No")[1])
                finally:
                    self.ask(f"/api/connect/{off[0]}", off[1])
                self.assertFalse(self.tool("get_project", project=pid)[1])

    def new(self, name):
        t, bad = self.tool("create_project", name=name, aspect="16:9")
        self.assertFalse(bad, t)
        return t["timeline"]["id"]

    def test_all_steps_or_none_and_undo(self):
        pid = self.new("Undo")
        self.assertFalse(self.tool("edit_project", project=pid, summary="Title", steps=[{"op": "add_text", "text": "One", "start": 0}])[1])
        t, bad = self.tool("edit_project", project=pid, summary="Bad", steps=[{"op": "add_text", "text": "Two", "start": 3}, {"op": "set", "id": "zz", "x": 1}])
        self.assertTrue(bad and "Step 2" in t and "Nothing was changed" in t, t)
        texts = lambda: [x["text"] for x in self.tool("get_project", project=pid)[0].get("texts", [])]  # noqa: E731
        self.assertEqual(texts(), ["One"])
        self.tool("edit_project", project=pid, summary="More", steps=[{"op": "add_text", "text": "Three", "start": 3}])
        self.tool("undo", project=pid)
        self.assertEqual(texts(), ["One"])

    def test_the_editor_can_not_save_over_a_change_it_has_not_seen(self):
        pid = self.new("Both")
        url = f"/api/video/studio/projects/{pid}"
        pr = self.ask(url)[1]
        pr = pr.get("project", pr)
        self.tool("edit_project", project=pid, summary="Title", steps=[{"op": "add_text", "text": "From the AI", "start": 0}])
        s, r = self.ask(url, {**pr, "seen": pr.get("ai_at") or 0})
        self.assertIn(s, (400, 409), r)
        now = self.ask(url)[1]
        now = now.get("project", now)
        self.assertEqual([t["text"] for t in now["texts"]], ["From the AI"])
        self.assertEqual(self.ask(url, {**now, "seen": now["ai_at"]})[0], 200)

    def test_files_outside_media_are_not_read(self):
        for f in ("app/data/ai/local.key", "app/fulato_studio/server.py"):
            t, bad = self.tool("import_media", paths=[str(self.dir / f)])
            self.assertTrue(bad or not t["media"], t)
        for p in ("/api/watch/..%2F..%2Fai/file", "/..%2Fdata%2Fai%2Flocal.key", "/data/ai/local.key"):
            self.assertNotIn(self.key.encode(), json.dumps(str(self.ask(p)[1])).encode())

    # ── connecting an app ──
    def test_one_click_changes_only_our_own_entry(self):
        f = self.home / ".cursor" / "mcp.json"
        f.write_text('{"mcpServers": {"other": {"command": "x"}}, "keep": 1}', encoding="utf-8")
        s, r = self.ask("/api/connect/link", {"id": "cursor", "on": True})
        if not r.get("node", True) or s != 200:
            self.skipTest("Node.js is not installed")
        j = json.loads(f.read_text(encoding="utf-8"))
        self.assertEqual((j["keep"], sorted(j["mcpServers"])), (1, ["fulato-studio", "other"]))
        self.assertTrue(next(c for c in r["clients"] if c["id"] == "cursor")["connected"])
        self.ask("/api/connect/link", {"id": "cursor", "on": False})
        self.assertEqual(json.loads(f.read_text(encoding="utf-8")), {"mcpServers": {"other": {"command": "x"}}, "keep": 1})
        f.write_text('{"mcpServers": {} // mine\n}', encoding="utf-8")
        self.assertEqual(self.ask("/api/connect/link", {"id": "cursor", "on": True})[0], 400)
        self.assertIn("// mine", f.read_text(encoding="utf-8"))

    def test_the_bridge(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("Node.js is not installed")
        say = "".join(json.dumps(m) + "\n" for m in (
            {"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "codex-mcp-client", "version": "1"}}},
            {"jsonrpc": "2.0", "method": "notifications/initialized"}, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}))
        r = subprocess.run([node, str(self.dir / "app/connect/bridge.mjs")], input=say, capture_output=True, text=True, encoding="utf-8", env=self.env, timeout=60)
        a = {m["id"]: m for m in map(json.loads, r.stdout.splitlines())}
        self.assertEqual(a[1]["result"]["serverInfo"]["name"], "fulato-studio")
        self.assertGreater(len(a[2]["result"]["tools"]), 15)
        self.assertIn("Codex", [x["name"] for x in self.ask("/api/connect")[1]["apps"]])
        empty = {**self.env, "FULATO_STUDIO_HOME": str(self.dir / "none")}  # not installed: it still answers and says so
        (self.dir / "alone").mkdir(exist_ok=True)
        shutil.copy(self.dir / "app/connect/bridge.mjs", self.dir / "alone")
        r = subprocess.run([node, str(self.dir / "alone/bridge.mjs")], input=say, capture_output=True, text=True, encoding="utf-8", env=empty, timeout=60)
        self.assertIn("studio_setup", r.stdout)

    def test_quit_needs_the_owner_and_no_running_work(self):
        self.assertEqual(self.ask("/api/quit", {}, Origin="https://example.com")[0], 403)
        self.assertEqual(self.ask("/api/ping")[0], 200)

    def test_a_refusal_arrives_while_the_request_is_still_being_sent(self):
        """A server that answers and shuts the door too early loses its answer: the sender only sees a broken connection."""
        body = b"5000\r\n" + b"y" * 0x5000 + b"\r\n"
        for head, want in ((f"POST /review/{'x' * 32}/answer HTTP/1.1\r\nX-Forwarded-For: 203.0.113.77\r\n", 413), ("POST /api/studio/projects HTTP/1.1\r\nX-Forwarded-For: 203.0.113.77\r\n", 401),
                           ("POST /mcp HTTP/1.1\r\nOrigin: https://evil.example\r\n", 403)):
            with socket.create_connection(("127.0.0.1", self.port), timeout=20) as s:
                s.sendall(f"{head}Host: 127.0.0.1:{self.port}\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n".encode())
                for _ in range(4):
                    time.sleep(0.1)
                    s.sendall(body)
                s.sendall(b"0\r\n\r\n")
                self.assertEqual(int(s.recv(4096).split(b" ")[1]), want, head)

    def test_somebody_with_a_review_link_reaches_nothing_else(self):
        out = {"X-Forwarded-For": "203.0.113.9"}
        self.assertEqual(self.ask("/review/" + "x" * 32, **out)[0], 404)
        self.assertEqual(self.ask("/api/review/aabbccddee/links", **out)[0], 401)
        self.assertEqual(self.ask("/review/" + "x" * 32 + "/answer", {"notes": [{"text": "y" * 200_000}]}, **out)[0], 413)
        self.assertEqual(self.ask("/review/" + "x" * 32 + "/answer", raw=iter([b"{}"]), **out)[0], 413)  # no length told
        self.assertEqual(self.ask("/review/" + "x" * 32 + "/answer", {}, Origin="https://evil.example")[0], 403)
        self.assertEqual([self.ask("/review/" + "y" * 32, **out)[0] for _ in range(25)][-1], 429)


if __name__ == "__main__":
    unittest.main()
