import json
from pathlib import Path

from app.main import app


def test_openapi_snapshot_is_fresh():
    snapshot_path = Path(__file__).parent.parent / "openapi.json"
    assert snapshot_path.exists(), "backend/openapi.json is missing — run `just openapi`"

    snapshot = json.loads(snapshot_path.read_text())
    assert snapshot == app.openapi(), (
        "backend/openapi.json is stale — run `just openapi` and commit both "
        "it and frontend/src/apiSchema.generated.ts"
    )
