def public_name(display_name: str | None, email: str) -> str:
    return display_name or email.split("@")[0]
