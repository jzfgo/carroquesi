import logging

import app.main  # noqa: F401


def test_the_app_logs_at_info():
    assert logging.getLogger("app.services.product_category").isEnabledFor(logging.INFO)


def test_libraries_stay_at_warning():
    assert not logging.getLogger("httpx").isEnabledFor(logging.INFO)
    assert not logging.getLogger("google_genai.models").isEnabledFor(logging.INFO)
