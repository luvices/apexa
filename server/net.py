"""LAN IPv4 interface detection and ranking for Windows."""

from __future__ import annotations

from dataclasses import asdict, dataclass
import ipaddress
import re
import socket
import subprocess

_VIRTUAL_KEYWORDS = (
    "vethernet",
    "wsl",
    "hyper-v",
    "virtualbox",
    "vmware",
    "docker",
    "tailscale",
    "zerotier",
    "loopback",
    "hamachi",
    "openvpn",
    "wireguard",
    "teredo",
    "isatap",
)

_PREFERRED_KEYWORDS = ("wi-fi", "wifi", "wireless", "wlan", "ethernet")


@dataclass(slots=True)
class NetworkInterface:
    """Detected local IPv4 network interface."""

    name: str
    ip: str
    is_primary: bool = False

    def to_dict(self) -> dict[str, object]:
        return asdict(self)


def _probe_default_outbound_ip() -> str | None:
    """Determine the primary local IPv4 used for outbound LAN/internet traffic."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        if ip and not ip.startswith("127."):
            return ip
    except OSError:
        return None
    finally:
        sock.close()
    return None


def _is_usable_ipv4(ip: str) -> bool:
    try:
        addr = ipaddress.IPv4Address(ip)
    except ipaddress.AddressValueError:
        return False
    if addr.is_loopback or addr.is_link_local or addr.is_unspecified or addr.is_multicast:
        return False
    return True


def _parse_windows_ipconfig() -> list[tuple[str, str]]:
    """Parse adapter names and IPv4 addresses using Windows ipconfig."""
    try:
        proc = subprocess.run(
            ["ipconfig"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=3,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return []

    results: list[tuple[str, str]] = []
    current_adapter = "Network Adapter"
    adapter_re = re.compile(r"^[^\s].*adapter\s+(.+?):\s*$", re.IGNORECASE)
    ipv4_re = re.compile(r"IPv4 Address[^:]*:\s*([0-9]+\.[0-9]+\.[0-9]+\.[0-9]+)")

    for raw_line in proc.stdout.splitlines():
        line = raw_line.rstrip()
        adapter_match = adapter_re.match(line)
        if adapter_match:
            current_adapter = adapter_match.group(1).strip()
            continue
        ip_match = ipv4_re.search(line)
        if ip_match:
            ip = ip_match.group(1).strip()
            if _is_usable_ipv4(ip):
                results.append((current_adapter, ip))
    return results


def _fallback_socket_ips() -> list[tuple[str, str]]:
    """Enumerate local IPv4 addresses via hostname lookup."""
    ips: list[tuple[str, str]] = []
    seen: set[str] = set()
    try:
        infos = socket.getaddrinfo(socket.gethostname(), None, family=socket.AF_INET)
    except OSError:
        infos = []

    for info in infos:
        ip = str(info[4][0])
        if ip not in seen and _is_usable_ipv4(ip):
            seen.add(ip)
            ips.append(("LAN Adapter", ip))
    return ips


def _rank_interface(name: str, ip: str, outbound_ip: str | None) -> tuple[int, int, int, int]:
    """Lower tuple sorts first: primary outbound > non-virtual > private RFC1918 > preferred name."""
    lower_name = name.lower()
    is_outbound = 0 if (outbound_ip and ip == outbound_ip) else 1
    is_virtual = 1 if any(kw in lower_name for kw in _VIRTUAL_KEYWORDS) else 0
    addr = ipaddress.IPv4Address(ip)
    is_private = 0 if addr.is_private else 1
    is_preferred_name = 0 if any(kw in lower_name for kw in _PREFERRED_KEYWORDS) else 1
    return (is_outbound, is_virtual, is_private, is_preferred_name)


def detect_lan_interfaces() -> list[NetworkInterface]:
    """Detect and rank usable LAN IPv4 interfaces, prioritizing Wi-Fi/Ethernet."""
    outbound_ip = _probe_default_outbound_ip()
    raw_pairs = _parse_windows_ipconfig()

    dedup: dict[str, str] = {}
    for name, ip in raw_pairs:
        if ip not in dedup:
            dedup[ip] = name

    for name, ip in _fallback_socket_ips():
        if ip not in dedup:
            dedup[ip] = name

    if outbound_ip and _is_usable_ipv4(outbound_ip) and outbound_ip not in dedup:
        dedup[outbound_ip] = "Primary LAN"

    if not dedup:
        return []

    ordered = sorted(
        dedup.items(),
        key=lambda item: _rank_interface(item[1], item[0], outbound_ip),
    )

    return [
        NetworkInterface(name=name, ip=ip, is_primary=(idx == 0))
        for idx, (ip, name) in enumerate(ordered)
    ]


def get_primary_lan_ip(interfaces: list[NetworkInterface]) -> str:
    """Return the top-ranked LAN IPv4 address, falling back to loopback."""
    for iface in interfaces:
        if iface.is_primary:
            return iface.ip
    return interfaces[0].ip if interfaces else "127.0.0.1"
