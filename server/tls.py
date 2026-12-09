"""Self-signed TLS certificate generation and SAN verification."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import ipaddress
from pathlib import Path
import ssl
from typing import Iterable

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID

DEFAULT_CERT_DIR = Path(__file__).resolve().parent.parent / ".apexa" / "certs"


def _normalize_ips(lan_ips: Iterable[str]) -> list[ipaddress.IPv4Address]:
    """Deduplicate and parse IPv4 addresses, always including 127.0.0.1."""
    seen: set[ipaddress.IPv4Address] = {ipaddress.IPv4Address("127.0.0.1")}
    ordered: list[ipaddress.IPv4Address] = [ipaddress.IPv4Address("127.0.0.1")]
    for raw in lan_ips:
        try:
            addr = ipaddress.IPv4Address(raw.strip())
        except ipaddress.AddressValueError:
            continue
        if addr not in seen:
            seen.add(addr)
            ordered.append(addr)
    return ordered


def _cert_matches_requirements(
    cert_path: Path,
    key_path: Path,
    expected_ips: list[ipaddress.IPv4Address],
) -> bool:
    """Return True if cert/key exist, are valid >= 7 days, and contain all SANs."""
    if not cert_path.is_file() or not key_path.is_file():
        return False

    try:
        cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
        serialization.load_pem_private_key(key_path.read_bytes(), password=None)
    except Exception:
        return False

    now = datetime.now(timezone.utc)
    if cert.not_valid_before_utc > now:
        return False
    if cert.not_valid_after_utc < now + timedelta(days=7):
        return False

    try:
        san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    except x509.ExtensionNotFound:
        return False

    dns_names = set(san.get_values_for_type(x509.DNSName))
    ip_addrs = set(san.get_values_for_type(x509.IPAddress))

    if "localhost" not in dns_names:
        return False
    return all(ip in ip_addrs for ip in expected_ips)


def ensure_tls_cert(
    lan_ips: Iterable[str],
    cert_dir: Path | None = None,
) -> tuple[Path, Path]:
    """Ensure a valid self-signed cert/key pair exists for localhost + all LAN IPs."""
    target_dir = cert_dir or DEFAULT_CERT_DIR
    target_dir.mkdir(parents=True, exist_ok=True)
    cert_path = target_dir / "cert.pem"
    key_path = target_dir / "key.pem"

    expected_ips = _normalize_ips(lan_ips)
    if _cert_matches_requirements(cert_path, key_path, expected_ips):
        return cert_path, key_path

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    subject = issuer = x509.Name(
        [
            x509.NameAttribute(NameOID.COMMON_NAME, "Apexa Local"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Apexa"),
        ]
    )

    san_entries: list[x509.GeneralName] = [x509.DNSName("localhost")]
    san_entries.extend(x509.IPAddress(ip) for ip in expected_ips)

    now = datetime.now(timezone.utc)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=365))
        .add_extension(x509.SubjectAlternativeName(san_entries), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                key_encipherment=True,
                content_commitment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=False,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(
            x509.ExtendedKeyUsage([x509.oid.ExtendedKeyUsageOID.SERVER_AUTH]),
            critical=False,
        )
        .sign(private_key, hashes.SHA256())
    )

    key_bytes = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    cert_bytes = cert.public_bytes(serialization.Encoding.PEM)

    key_path.write_bytes(key_bytes)
    cert_path.write_bytes(cert_bytes)
    return cert_path, key_path


def create_ssl_context(
    lan_ips: Iterable[str],
    cert_dir: Path | None = None,
) -> ssl.SSLContext:
    """Create an asyncio-compatible TLS server SSLContext."""
    cert_path, key_path = ensure_tls_cert(lan_ips=lan_ips, cert_dir=cert_dir)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(certfile=str(cert_path), keyfile=str(key_path))
    return ctx
