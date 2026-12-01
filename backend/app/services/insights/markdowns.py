from app.services.insights.data import Window
from app.services.insights.schemas import Markdowns

__all__ = ["markdowns"]


def markdowns(w: Window, month: str) -> Markdowns:
    lines = [
        line
        for line in w.lines
        if line.month == month and line.amount is not None and line.amount_before is not None
    ]
    paid = round(sum(line.amount or 0.0 for line in lines), 2)
    before = round(sum(line.amount_before or 0.0 for line in lines), 2)
    return Markdowns(
        list_id=w.list_id,
        period=month,
        lines=len(lines),
        paid=paid,
        before=before,
        saved=round(before - paid, 2),
    )
