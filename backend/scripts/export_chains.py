#!/usr/bin/env python3

import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

os.environ.setdefault("DATABASE_URL", "sqlite://")
os.environ.setdefault("FIREBASE_CREDENTIALS_PATH", "firebase-credentials.json")

from app.chains.registry import chain_table

OUT = Path(__file__).parent.parent.parent / "frontend" / "src" / "lib" / "chains.generated.json"


def main() -> None:
    table = [chain.model_dump() for chain in chain_table()]
    OUT.write_text(json.dumps(table, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
