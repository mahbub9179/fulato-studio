"""xxHash64, the fast checksum card copy tools write. Written from the public description of the algorithm; compiled by numba."""
from __future__ import annotations

import numba as nb
import numpy as np

_P1, _P2, _P3, _P4, _P5 = (np.uint64(x) for x in (
    0x9E3779B185EBCA87, 0xC2B2AE3D27D4EB4F, 0x165667B19E3779F9, 0x85EBCA77C2B2AE63, 0x27D4EB2F165667C5))


@nb.njit(inline="always")
def _rot(x, r):
    return (x << np.uint64(r)) | (x >> np.uint64(64 - r))


@nb.njit(inline="always")
def _round(acc, v):
    return _rot(acc + v * _P2, 31) * _P1


@nb.njit(nogil=True)
def _stripes(s, w):
    """32 bytes at a time: four sums side by side."""
    a, b, c, d = s[0], s[1], s[2], s[3]
    for i in range(0, len(w), 4):
        a = _round(a, w[i])
        b = _round(b, w[i + 1])
        c = _round(c, w[i + 2])
        d = _round(d, w[i + 3])
    s[0], s[1], s[2], s[3] = a, b, c, d


@nb.njit(nogil=True)
def _finish(s, total, long, tail):
    if long:
        h = _rot(s[0], 1) + _rot(s[1], 7) + _rot(s[2], 12) + _rot(s[3], 18)
        for i in range(4):
            h = (h ^ _round(np.uint64(0), s[i])) * _P1 + _P4
    else:
        h = _P5
    h = h + total
    i, n = 0, len(tail)
    while i + 8 <= n:
        v = np.uint64(0)
        for k in range(8):
            v |= np.uint64(tail[i + k]) << np.uint64(8 * k)
        h = _rot(h ^ _round(np.uint64(0), v), 27) * _P1 + _P4
        i += 8
    if i + 4 <= n:
        v = np.uint64(0)
        for k in range(4):
            v |= np.uint64(tail[i + k]) << np.uint64(8 * k)
        h = _rot(h ^ (v * _P1), 23) * _P2 + _P3
        i += 4
    while i < n:
        h = _rot(h ^ (np.uint64(tail[i]) * _P5), 11) * _P1
        i += 1
    h = (h ^ (h >> np.uint64(33))) * _P2
    h = (h ^ (h >> np.uint64(29))) * _P3
    return h ^ (h >> np.uint64(32))


class Xxh64:
    """Used like the hashes of hashlib: update() any number of times, then hexdigest()."""

    def __init__(self, data: bytes = b"") -> None:
        with np.errstate(over="ignore"):
            self._s = np.array([_P1 + _P2, _P2, np.uint64(0), np.uint64(0) - _P1], dtype=np.uint64)
        self._rest, self._n, self._long = b"", 0, False
        self.update(data)

    def update(self, data: bytes) -> None:
        self._n += len(data)
        if self._rest:
            data = self._rest + data
        cut = len(data) // 32 * 32
        if cut:
            _stripes(self._s, np.frombuffer(data, dtype="<u8", count=cut // 8))
            self._long = True
        self._rest = data[cut:]

    def hexdigest(self) -> str:
        return f"{int(_finish(self._s, np.uint64(self._n), self._long, np.frombuffer(self._rest, dtype=np.uint8))):016x}"
