"""Fulato Studio uses no online AI provider and stores no API keys. The shared voice code asks here."""


def _load() -> dict:
    return {"providers": [], "apis": []}


def is_api_model(_model: str) -> bool:
    return False


def _save(_data: dict) -> None:
    raise ValueError("Fulato Studio does not keep provider keys.")
