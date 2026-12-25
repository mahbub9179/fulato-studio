"""The numbers of the badges at the top of the README: python tools/numbers_badges.py FOLDER

Reads the public counters of GitHub (fulato_studio/users.py), adds today's line to FOLDER/numbers.json and writes one small file
for each badge. .github/workflows/numbers.yml does that once a day and keeps the folder in the branch "numbers"."""
import json
import os
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from fulato_studio import update, users  # noqa: E402


def short(n: int) -> str:
    return f"{n:,}" if n < 10_000 else f"{n / 1000:.0f}k" if n < 1_000_000 else f"{n / 1e6:.1f}M"


def a_day(days: list[dict]) -> int | None:
    """Studios used in a day, on average over the last week that was counted."""
    n = total = 0
    for x in reversed(days):
        if n >= 7:
            break
        n, total = n + x["days"], total + x["studios"] * x["days"]
    return round(total / n) if n else None


def badges(r: dict) -> dict[str, dict]:
    used = a_day(r["days"])
    return {"used": {"label": "used per day", "message": "counting" if used is None else f"{short(used)} {'studio' if used == 1 else 'studios'}", "color": "22c55e"},
            "downloads": {"label": "downloads", "message": short(r["downloads"]), "color": "3b82f6"}}


def main(folder: str) -> None:
    to = Path(folder).resolve()
    to.mkdir(parents=True, exist_ok=True)
    if key := os.environ.get("GH_TOKEN"):  # on GitHub's computers many share one address, so the open door is often closed
        def get(path: str):
            r = urllib.request.Request(users.REPO + path, headers={"User-Agent": "fulato-studio", "Accept": "application/vnd.github+json", "Authorization": f"Bearer {key}"})
            with urllib.request.urlopen(r, timeout=30) as x:
                return json.load(x)
        users._get = get
    update.HOME = to / "update"  # the lines are kept beside it, in numbers.json
    for name, x in badges(users.count()).items():
        (to / f"{name}.json").write_text(json.dumps({"schemaVersion": 1, **x}) + "\n", encoding="utf-8")
        print(f"{x['label']}: {x['message']}")


if __name__ == "__main__":
    main(sys.argv[1])
