"""What people install: the plugins for each AI app, the skill, and the setup. No studio needs to run."""
import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MANIFESTS = (".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".cursor-plugin/plugin.json", ".antigravity-plugin/plugin.json", "gemini-extension.json")


def read(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


class Package(unittest.TestCase):
    def test_every_manifest_has_the_apps_name_and_version(self):
        version = read("app/package.json")["version"]
        for rel in MANIFESTS:
            with self.subTest(rel):
                m = read(rel)
                self.assertEqual((m["name"], m["version"]), ("fulato-studio", version))
        self.assertIn(f'VERSION = "{version}"', (ROOT / "fulato_studio" / "__init__.py").read_text(encoding="utf-8"))

    def test_every_connection_starts_the_bridge_that_is_here(self):
        servers = [read(".claude-plugin/plugin.json")["mcpServers"], read(".cursor-plugin/plugin.json")["mcpServers"], read("connect/codex.mcp.json")["mcpServers"],
                   read("mcp_config.json")["mcpServers"], read("gemini-extension.json")["mcpServers"]]
        for s in servers:
            one = s["fulato-studio"]
            self.assertEqual(one["command"], "node")
            rel = re.sub(r"^(\$\{[A-Za-z_]+\}|\.)", "", one["args"][0].replace("${/}", "/")).lstrip("/")
            self.assertTrue((ROOT / rel).is_file(), one["args"][0])
        self.assertTrue((ROOT / read(".codex-plugin/plugin.json")["mcpServers"]).is_file())

    def test_marketplaces_point_at_this_folder(self):
        self.assertEqual(read(".claude-plugin/marketplace.json")["plugins"][0]["source"], "./")
        self.assertEqual(read(".agents/plugins/marketplace.json")["plugins"][0]["source"]["path"], "./")

    def test_no_file_that_other_apps_load_by_accident(self):
        self.assertFalse((ROOT / ".mcp.json").exists())

    def test_the_skill_names_only_tools_that_exist(self):
        from fulato_studio import ai_edit, ai_tools, scenes
        tools = {t["name"] for t in ai_tools.TOOLS} | set(ai_edit.OPS) | set(scenes.topics()) | {"studio_setup"}
        for f in (ROOT / "skills" / "fulato-studio").rglob("*.md"):
            t = f.read_text(encoding="utf-8")
            for name in re.findall(r"`([a-z]+(?:_[a-z]+)+)`", t):
                if name not in ("fade_out", "fade_in", "text_effect", "not_used"):
                    self.assertIn(name, tools, f.name)
        head = (ROOT / "skills" / "fulato-studio" / "SKILL.md").read_text(encoding="utf-8").split("---")[1]
        self.assertIn("name: fulato-studio", head)
        self.assertLess(len(re.search(r"description: (.+)", head)[1]), 1024)

    def test_every_link_and_picture_in_the_guides_is_there(self):
        slug = lambda h: re.sub(r"[^\w\- ]", "", re.sub(r"[*`]|\[([^\]]*)\]\([^)]*\)", r"\1", h).strip().lower()).replace(" ", "-")
        guides = [*ROOT.glob("*.md"), *(ROOT / "docs").glob("*.md")]
        heads = {f: {slug(h) for h in re.findall(r"^#+ (.+)$", f.read_text(encoding="utf-8"), re.M)} for f in guides}
        for f in guides:
            t = f.read_text(encoding="utf-8")
            for to in [*re.findall(r"\]\(([^)\s]+)\)", t), *re.findall(r'(?:src|href)="([^"]+)"', re.sub(r"```.*?```", "", t, flags=re.S))]:
                if to.startswith("http"):
                    continue
                rel, _, part = to.partition("#")
                there = (f.parent / rel).resolve() if rel else f
                self.assertTrue(there.exists(), f"{f.name}: {to}")
                if part:
                    self.assertIn(part, heads[there], f"{f.name}: {to}")

    def test_the_guides_give_the_right_numbers(self):
        from fulato_studio import ai_tools
        own = lambda name: [k for k in read(f"fulato_studio/{name}.json") if not k.startswith("_")]
        self.assertEqual(sorted(re.findall(r"^\| `(\w+)` \|", (ROOT / "docs" / "tools.md").read_text(encoding="utf-8"), re.M)), sorted(t["name"] for t in ai_tools.TOOLS))
        motion, sounds = read("fulato_studio/motion.json"), read("fulato_studio/studio_sounds.json")
        made = lambda kind: sum(len(s["items"]) for s in sounds if s["kind"] == kind)
        page, names = ((ROOT / f).read_text(encoding="utf-8") for f in ("README.md", "docs/catalog.md"))
        for title, n in (("Text designs", len(own("textdesign"))), ("Transitions", len(own("transitions"))), ("Clip effects", len(own("effects"))), ("Effect nodes", len(read("fulato_studio/gfx.json")["kinds"])),
                         ("Filters", len(own("filters"))), ("Animations", sum(len(motion[k]) for k in ("in", "out", "loop", "combo"))), ("Music", made("music")), ("Sound effects", made("sounds")), ("Templates", len(own("studio_templates")))):
            self.assertRegex(page, rf"\| \*\*{title}\*\* \| {n}\b")
            self.assertRegex(names, rf"## {title}\n\n{n}\b")
        self.assertIn(f"{len(ai_tools.TOOLS)} tools", page)

    def test_setup_lists_packages_with_versions(self):
        for rel in ("requirements.txt", "requirements-ai.txt", "requirements-gpu.txt"):
            for line in (ROOT / rel).read_text(encoding="utf-8").splitlines():
                if line and not line.startswith("#"):
                    self.assertRegex(line, r"^[A-Za-z0-9_.-]+(\[[a-z]+\])?==[0-9][0-9.]*$")

    def test_nothing_personal_is_in_the_package(self):
        bad = re.compile(r"[A-Za-z]:[\\/]+Users[\\/]+(?!you\b|me\b|name\b)\w+|[\w.]+@gmail\.com|\bmahbub\b|\bjarvis\b", re.I)
        made = ROOT / ".shared.json"  # the list of a build; a repository has git instead
        for rel in json.loads(made.read_text(encoding="utf-8")) if made.exists() and not (ROOT / ".git").exists() else subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True, text=True).stdout.split("\n")[:-1]:
            if Path(rel).suffix in (".png", ".cube", ".bin", ".webp", ".webm", ".mp4", ".woff2", ".jpg", ".ico", ".wav", ".mp3"):
                continue
            t = (ROOT / rel).read_text(encoding="utf-8", errors="ignore")
            if rel == "app/src/studio/maker.ts":  # the About window says who makes the studio
                t = re.sub(r"\bmahbub\b", "", t, flags=re.I)
            hit = bad.search(t)
            self.assertIsNone(hit, f"{rel}: {hit and hit[0]}")
            self.assertIsNone(re.search("[\u0980-\u09ff]", t), f"{rel}: the words of the package are English")


if __name__ == "__main__":
    unittest.main()
