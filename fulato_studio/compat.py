"""Small fixes for third-party packages, applied before they are imported.

pkg_resources: setuptools 81+ no longer ships it, but `perth` (the watermarker the Bengali Chatterbox voice needs)
still does `from pkg_resources import resource_filename`. Without it perth sets PerthImplicitWatermarker = None and
the Bengali voice fails with "'NoneType' object is not callable". This adds the one function perth uses.
"""
from __future__ import annotations

import importlib.util
import sys
import types
from pathlib import Path


def _resource_filename(package: str, name: str) -> str:
    spec = importlib.util.find_spec(package)
    if spec is None:
        raise ImportError(package)
    base = Path(next(iter(spec.submodule_search_locations or []), "") or Path(spec.origin or "").parent)
    return str(base / name)


def apply() -> None:
    try:
        import pkg_resources  # noqa: F401
        return
    except Exception:
        pass
    mod = types.ModuleType("pkg_resources")
    mod.resource_filename = _resource_filename  # type: ignore[attr-defined]
    sys.modules["pkg_resources"] = mod
    p = sys.modules.get("perth")
    if p is not None and getattr(p, "PerthImplicitWatermarker", None) is None:  # imported too early: load it now
        try:
            from perth.perth_net.perth_net_implicit.perth_watermarker import PerthImplicitWatermarker
            p.PerthImplicitWatermarker = PerthImplicitWatermarker
        except Exception:
            pass


apply()
