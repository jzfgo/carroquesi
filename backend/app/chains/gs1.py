from urllib.parse import parse_qsl, urlsplit

from app.chains.base import LabelDecoder
from app.schemas.chains import DecodedLabel


def is_digits(text: str) -> bool:
    return text.isascii() and text.isdigit()


def digital_link(code: str) -> tuple[str, dict[str, str]] | None:
    try:
        parts = urlsplit(code.strip())
        host = parts.hostname
    except ValueError:
        return None
    if parts.scheme != "https" or not host:
        return None
    segments = [s for s in parts.path.split("/") if s]
    if "01" not in segments:
        return None
    keyed = segments[segments.index("01") :]
    if len(keyed) % 2:
        return None
    ais = dict(parse_qsl(parts.query))
    ais.update(zip(keyed[::2], keyed[1::2], strict=True))
    if not is_digits(ais["01"]):
        return None
    return host, ais


def check_digit_ok(digits: str) -> bool:
    *body, check = (int(d) for d in digits)
    total = sum(d * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


def ean13_price(prefix: str) -> LabelDecoder:

    def decode(digits: str) -> DecodedLabel | None:
        if len(digits) != 13 or not is_digits(digits) or not digits.startswith(prefix):
            return None
        if not check_digit_ok(digits):
            return None
        return DecodedLabel(
            format="ean13-price",
            article=digits[2:7],
            total_cents=int(digits[7:12]),
        )

    return decode
