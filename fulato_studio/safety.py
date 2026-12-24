"""The pause switch: while it is on, no AI app may change anything and no code runs."""
import time

from .config import DATA

FLAG = DATA / "ai_paused.flag"


def halted() -> bool:
    return FLAG.exists()


def halt(on: bool) -> None:
    if on:
        DATA.mkdir(parents=True, exist_ok=True)
        FLAG.write_text(str(time.time()), encoding="utf-8")
    else:
        FLAG.unlink(missing_ok=True)
