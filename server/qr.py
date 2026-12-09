"""SVG QR code generator for pairing URLs."""

from __future__ import annotations

import re

import qrcode
import qrcode.image.svg


def generate_qr_svg(url: str) -> str:
    """Generate a clean inline-ready SVG QR code for the given pairing URL."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(url)
    qr.make(fit=True)

    img = qr.make_image(image_factory=qrcode.image.svg.SvgPathImage)
    svg = img.to_string(encoding="unicode")

    # Strip XML declaration so the SVG embeds cleanly into HTML DOM
    svg = re.sub(r"<\?xml[^>]*\?>\s*", "", svg).strip()
    # Ensure dark module color matches design token ink
    svg = svg.replace('fill="#000000"', 'fill="#0A0B0D"')
    if "role=" not in svg:
        svg = svg.replace("<svg ", '<svg role="img" aria-label="QR pairing code" ', 1)
    return svg
