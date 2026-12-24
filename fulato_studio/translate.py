"""Translating caption lines with the local model (Ollama). Shared code asks for these four functions."""
import json
import re

_CODE = re.compile(r"[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*")


def _valid_code(code: object, allow_auto: bool = False) -> str:
    s = str(code or "").strip()
    if allow_auto and s.lower() == "auto":
        return "auto"
    if len(s) > 20 or not _CODE.fullmatch(s):
        return ""
    parts = s.split("-")
    parts[0] = parts[0].lower()
    if len(parts) > 1 and len(parts[-1]) == 2:
        parts[-1] = parts[-1].upper()
    return "-".join(parts)


def translate_with_argos(_text: str, _source: str, _target: str) -> None:
    """The assistant's offline word packs are not part of the studio."""
    return None


def _run_chat(app, model: str, msgs: list[dict]) -> str:
    client = app.brain.client
    if not client or not model:
        raise ValueError("This needs a local AI model. Install Ollama and a model, or ask your connected AI app to translate the captions.")
    with app._lock:
        r = client.chat(model=model, messages=msgs, think=False, keep_alive="10m", options={"temperature": 0.1, "num_ctx": 8192})
    return r.message.content or ""


def _parse_json_reply(raw: str, fallback_key: str = "translation") -> dict:
    text = re.sub(r"<think>.*?</think>", "", raw or "", flags=re.S).strip()
    a, b = text.find("{"), text.rfind("}")
    if 0 <= a < b:
        try:
            got = json.loads(text[a:b + 1])
            if isinstance(got, dict):
                return got
        except ValueError:
            pass
    return {fallback_key: text}
