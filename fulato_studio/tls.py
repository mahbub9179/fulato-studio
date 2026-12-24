"""Local TLS certificates and SHA-256 pinning helpers for the Wi-Fi link."""
from __future__ import annotations

import ipaddress
import os
import re
import socket
import ssl
import sys
import threading
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

from . import secure
from .config import DATA

TLS_DIR = DATA / "tls"
CERT_DAYS = 825
RENEW_DAYS = 30
_LOCK = threading.Lock()
_HEX64 = re.compile(r"[0-9a-f]{64}")


@dataclass
class CertInfo:
    """Metadata for the active local TLS certificate."""

    cert_path: Path
    key_path: Path
    fingerprint: str
    fingerprint_hex: str
    expires: str
    sans: list[str]


def normalize_fingerprint(fp: str) -> str:
    """Normalize a SHA-256 fingerprint into 64 lowercase hex characters."""
    s = (fp or "").strip()
    if s.lower().startswith("sha256:"):
        s = s[7:]
    s = re.sub(r"[\s:-]+", "", s).lower()
    if not _HEX64.fullmatch(s):
        raise ValueError("Invalid SHA-256 certificate fingerprint.")
    return s


def format_fingerprint(fp: str) -> str:
    """Format a SHA-256 fingerprint as colon-separated uppercase hex pairs."""
    hex64 = normalize_fingerprint(fp)
    return ":".join(hex64[i:i + 2].upper() for i in range(0, 64, 2))


def cert_fingerprint(cert_bytes: bytes) -> tuple[str, str]:
    """Return (formatted, hex64) SHA-256 fingerprint for a PEM or DER certificate."""
    if b"-----BEGIN CERTIFICATE-----" in cert_bytes:
        cert = x509.load_pem_x509_certificate(cert_bytes)
    else:
        cert = x509.load_der_x509_certificate(cert_bytes)
    hex64 = cert.fingerprint(hashes.SHA256()).hex()
    return format_fingerprint(hex64), hex64


def _parse_ips(ips: list[str] | None) -> set[str]:
    parsed = {"127.0.0.1", "::1"}
    for raw in ips or []:
        try:
            parsed.add(str(ipaddress.ip_address(str(raw).strip())))
        except ValueError:
            continue
    return parsed


def _san_entries(cert: x509.Certificate) -> tuple[set[str], list[str]]:
    try:
        san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    except x509.ExtensionNotFound:
        return set(), []
    san_ips = {str(ip) for ip in san.get_values_for_type(x509.IPAddress)}
    san_dns = list(san.get_values_for_type(x509.DNSName))
    sans = sorted(san_dns) + sorted(san_ips)
    return san_ips, sans


def _valid_existing(cert_path: Path, key_path: Path, required_ips: set[str]) -> CertInfo | None:
    if not cert_path.is_file() or not key_path.is_file():
        return None
    try:
        cert_bytes = cert_path.read_bytes()
        key_bytes = key_path.read_bytes()
        cert = x509.load_pem_x509_certificate(cert_bytes)
        key = serialization.load_pem_private_key(key_bytes, password=None)
        cert_pub = cert.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
        )
        key_pub = key.public_key().public_bytes(
            serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo
        )
        if cert_pub != key_pub:
            return None
        cutoff = datetime.now(timezone.utc) + timedelta(days=RENEW_DAYS)
        if cert.not_valid_after_utc <= cutoff:
            return None
        san_ips, sans = _san_entries(cert)
        if not required_ips.issubset(san_ips):
            return None
        formatted, hex64 = cert_fingerprint(cert_bytes)
        expires = cert.not_valid_after_utc.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        return CertInfo(
            cert_path=cert_path,
            key_path=key_path,
            fingerprint=formatted,
            fingerprint_hex=hex64,
            expires=expires,
            sans=sans,
        )
    except Exception:
        return None


def _write_atomic(path: Path, data: bytes) -> None:
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def _dns_names() -> list[x509.DNSName]:
    names = [x509.DNSName("localhost")]
    try:
        host = socket.gethostname().strip()
        if host and host.lower() != "localhost" and host.isascii() and re.fullmatch(r"[A-Za-z0-9.-]+", host):
            names.append(x509.DNSName(host))
    except Exception:
        pass
    return names


def ensure_cert(ips: list[str] | None = None, force: bool = False, tls_dir: Path | None = None,
                required: list[str] | None = None) -> CertInfo:
    """Return a valid local ECDSA P-256 TLS certificate, generating or renewing it if needed.

    A new certificate lists every address in ips. The current one is kept while it has every address in required
    (default: all of ips)."""
    d = Path(tls_dir) if tls_dir is not None else TLS_DIR
    cert_path = d / "server.crt"
    key_path = d / "server.key"
    required_ips = _parse_ips(ips)

    with _LOCK:
        if not force:
            existing = _valid_existing(cert_path, key_path, required_ips if required is None else _parse_ips(required))
            if existing is not None:
                return existing

        d.mkdir(parents=True, exist_ok=True)
        key = ec.generate_private_key(ec.SECP256R1())
        now = datetime.now(timezone.utc)
        not_before = now - timedelta(minutes=5)
        not_after = now + timedelta(days=CERT_DAYS)

        subject = x509.Name([
            x509.NameAttribute(NameOID.COMMON_NAME, "Fulato Studio Local Server"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Fulato Studio"),
        ])
        san_list: list[x509.GeneralName] = _dns_names()
        for ip in sorted(required_ips):
            san_list.append(x509.IPAddress(ipaddress.ip_address(ip)))

        cert = (
            x509.CertificateBuilder()
            .subject_name(subject)
            .issuer_name(subject)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(not_before)
            .not_valid_after(not_after)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(
                x509.KeyUsage(
                    digital_signature=True,
                    content_commitment=False,
                    key_encipherment=False,
                    data_encipherment=False,
                    key_agreement=False,
                    key_cert_sign=False,
                    crl_sign=False,
                    encipher_only=False,
                    decipher_only=False,
                ),
                critical=True,
            )
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .add_extension(x509.SubjectAlternativeName(san_list), critical=False)
            .sign(key, hashes.SHA256())
        )

        key_pem = key.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
        cert_pem = cert.public_bytes(serialization.Encoding.PEM)

        _write_atomic(key_path, key_pem)
        _write_atomic(cert_path, cert_pem)
        secure.lock_down(d)
        if sys.platform != "win32":
            os.chmod(key_path, 0o600)

        formatted, hex64 = cert_fingerprint(cert_pem)
        _, sans = _san_entries(cert)
        expires = cert.not_valid_after_utc.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
        return CertInfo(
            cert_path=cert_path,
            key_path=key_path,
            fingerprint=formatted,
            fingerprint_hex=hex64,
            expires=expires,
            sans=sans,
        )


def build_ssl_context(cert_path: Path, key_path: Path) -> ssl.SSLContext:
    """Build a TLS 1.2+ server SSLContext for the given certificate and private key."""
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(certfile=str(cert_path), keyfile=str(key_path))
    return ctx
