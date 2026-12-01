from datetime import date, timedelta

PLAUSIBLE_PAST_DAYS = 90


def plausible_day(read: date, today: date) -> date | None:
    earliest = today - timedelta(days=PLAUSIBLE_PAST_DAYS)
    if earliest <= read <= today:
        return read
    for year in (today.year, today.year - 1):
        try:
            candidate = read.replace(year=year)
        except ValueError:
            continue
        if earliest <= candidate <= today:
            return candidate
    return None
