"""Makes a release: one version number everywhere, all tests, a zip with the finished editor page, its checksum and the notes.

  python tools/release.py --set 1.1.0        write the number into every file that has it (then commit)
  python tools/release.py --make             test, build and pack the version that is committed
  python tools/release.py --check            only look whether all numbers are the same

Nothing is sent anywhere. The last lines say which commands publish it. Copies of the studio take only what is published this way, never a push."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JSON = ["app/package.json", "gemini-extension.json", ".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".cursor-plugin/plugin.json", ".antigravity-plugin/plugin.json"]
OTHER = [("fulato_studio/__init__.py", r'VERSION = "([\d.]+)"'), ("app/package-lock.json", r'"name": "[^"]+",\s*"version": "([\d.]+)"')]


def git(*a: str) -> str:
    r = subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        sys.exit(r.stderr)
    return r.stdout


def numbers() -> dict[str, str]:
    out = {f: json.loads((ROOT / f).read_text(encoding="utf-8"))["version"] for f in JSON}
    for f, pat in OTHER:
        for i, m in enumerate(re.finditer(pat, (ROOT / f).read_text(encoding="utf-8"))):
            if i < (2 if "lock" in f else 1):  # the lock file has it twice: for itself and for its first package
                out[f if not i else f + " (2)"] = m[1]
    return out


def put(v: str) -> None:
    for f, pat in [*((f, r'"version": "([\d.]+)"') for f in JSON), *OTHER]:
        p = ROOT / f
        s = p.read_bytes().decode("utf-8")
        p.write_bytes(re.sub(pat, lambda m: m[0].replace(m[1], v), s, count=2 if "lock" in f else 1).encode("utf-8"))


def notes(v: str) -> str:
    m = re.search(rf"^## {re.escape(v)}\b[^\n]*\n(.*?)(?=^## |\Z)", (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.S | re.M)
    if not m or not m[1].strip():
        sys.exit(f"CHANGELOG.md has no notes for {v}.")
    return m[1].strip()


def tests() -> None:
    """Every file by itself: a test must not lean on another one."""
    for f in sorted((ROOT / "tests").glob("test_*.py")):
        t = time.time()
        r = subprocess.run([sys.executable, "-m", "unittest", f"tests.{f.stem}"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
        print(f"  {f.stem}: {'ok' if not r.returncode else 'FAILED'}, {time.time() - t:.0f} s", flush=True)
        if r.returncode:
            sys.exit(r.stderr[-3000:] + "\nNo release: a test failed.")


def pack(v: str, out: Path) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    name = f"fulato-studio-{v}.zip"
    files = [f for f in git("ls-files", "-z").split("\0") if f]
    page = [f.relative_to(ROOT).as_posix() for f in sorted((ROOT / "app" / "dist").rglob("*")) if f.is_file()]
    modes = {x.split("\t")[1]: x[:6] for x in git("ls-files", "-s").splitlines()}
    raw = subprocess.run(["git", "-c", "core.autocrlf=false", "archive", "--format=zip", "HEAD"], cwd=ROOT, capture_output=True, check=True).stdout  # as committed, not as this computer writes line ends
    with zipfile.ZipFile(io.BytesIO(raw)) as src, zipfile.ZipFile(out / name, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in [*files, *page]:
            i = zipfile.ZipInfo(f, (2020, 1, 1, 0, 0, 0))
            i.compress_type, i.create_system = zipfile.ZIP_DEFLATED, 3
            i.external_attr = (0o100755 if modes.get(f) == "100755" else 0o100644) << 16
            z.writestr(i, src.read(f) if f in modes else (ROOT / f).read_bytes())
    data = (out / name).read_bytes()
    x = {"version": v, "file": name, "sha256": hashlib.sha256(data).hexdigest(), "size": len(data), "commit": git("rev-parse", "HEAD").strip(), "date": time.strftime("%Y-%m-%d"), "notes": notes(v)}
    (out / "release.json").write_text(json.dumps(x, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (out / (name + ".sha256")).write_text(f"{x['sha256']}  {name}\n", encoding="utf-8")
    (out / "notes.md").write_text(x["notes"] + f"\n\nSHA-256 of `{name}`: `{x['sha256']}`\n", encoding="utf-8")
    return x


def main() -> None:
    ap = argparse.ArgumentParser(description="Makes a release of Fulato Studio on this computer.")
    ap.add_argument("--set", metavar="VERSION")
    ap.add_argument("--make", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--out", type=Path)
    a = ap.parse_args()
    if a.set:
        if not re.fullmatch(r"\d+\.\d+\.\d+", a.set):
            sys.exit("A version looks like 1.2.0.")
        put(a.set)
    n = numbers()
    for f, v in n.items():
        print(f"  {v}  {f}")
    if len(set(n.values())) != 1:
        sys.exit("The numbers are not the same.")
    if not a.make:
        return
    v = n["app/package.json"]
    if git("status", "--porcelain", "--untracked-files=no").strip():
        sys.exit("Commit your changes first: a release is made from a commit.")
    notes(v)
    print("Tests")
    tests()
    print("Editor page")
    shutil.rmtree(ROOT / "app" / "dist", ignore_errors=True)
    subprocess.run([shutil.which("npm") or "npm", "run", "build"], cwd=ROOT / "app", check=True, capture_output=True)
    sys.path.insert(0, str(ROOT))
    import install
    (ROOT / "app" / "dist" / "built.txt").write_text(install.page_stamp()[1])
    out = a.out or ROOT / "logs" / "release" / v
    x = pack(v, out)
    print(f"Ready in {out}: {x['size'] / 1e6:.1f} MB, sha256 {x['sha256']}\n\nTo publish it:\n  git tag -a v{v} -m \"Fulato Studio {v}\"\n  git push origin v{v}\n"
          f"  gh release create v{v} --title \"Fulato Studio {v}\" --notes-file \"{out / 'notes.md'}\" \"{out / x['file']}\" \"{out / 'release.json'}\" \"{out / (x['file'] + '.sha256')}\"")


if __name__ == "__main__":
    main()
