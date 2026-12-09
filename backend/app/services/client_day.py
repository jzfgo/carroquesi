from datetime import UTC, tzinfo
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Depends, Header


def parse_timezone(name: str | None) -> ZoneInfo | None:
    if not name:
        return None
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError, ValueError:
        return None


def resolve_timezone(
    x_client_timezone: Annotated[str | None, Header()] = None,
) -> tzinfo:
    return parse_timezone(x_client_timezone) or UTC


ClientTimezone = Annotated[tzinfo, Depends(resolve_timezone)]
