"""Keeps a promise: the studio sends no usage statistics.

MediaPipe, which finds faces, reports every use to Google and has no switch for it. On Windows it does so through WinINet, which
nothing else in the studio uses. So this process, and only this process, gets a proxy for WinINet that does not exist.
"""
import ctypes
import sys


class _Proxy(ctypes.Structure):
    _fields_ = [("kind", ctypes.c_uint32), ("proxy", ctypes.c_char_p), ("around", ctypes.c_char_p)]


def hush() -> bool:
    """True when the reports can't leave any more. It has to run before MediaPipe is loaded."""
    if sys.platform != "win32":
        return False
    try:
        nowhere = _Proxy(3, b"http=0.0.0.0:9 https=0.0.0.0:9", None)  # 3: use this proxy; 38: the proxy of this process. 0.0.0.0 fails at once, a closed port only after two seconds
        f = ctypes.WinDLL("wininet").InternetSetOptionA
        f.argtypes, f.restype = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p, ctypes.c_uint32], ctypes.c_int
        return bool(f(None, 38, ctypes.byref(nowhere), ctypes.sizeof(nowhere)))
    except (OSError, AttributeError):
        return False
