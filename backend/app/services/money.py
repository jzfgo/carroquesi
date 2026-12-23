import math

from fastapi import HTTPException, status


def reject_bad_amount(value: float | None, what: str, *, positive: bool = False) -> None:
    if value is None:
        return
    if not math.isfinite(value):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{what} must be a finite number",
        )
    if positive and value <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{what} must be greater than 0",
        )
    if value < 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{what} must not be negative",
        )


def reject_bad_price(price: float | None, price_per: str | None, where: str) -> None:
    reject_bad_amount(price, f"{where}.price")
    if price_per is not None and price is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{where}.price_per requires {where}.price",
        )


def reject_bad_reduction(
    price: float | None, reduced: bool | None, price_before: float | None, where: str
) -> None:
    if price_before is None:
        return
    reject_bad_amount(price_before, f"{where}.price_before")
    if not reduced or price is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{where}.price_before requires a reduced {where}.price",
        )
    if price_before <= price:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"{where}.price_before must be higher than {where}.price",
        )
