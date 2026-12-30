from fastapi.testclient import TestClient

KEYS = {"items": "id", "purchases": "id", "stores": "store_key", "members": "user_id"}


class ListMirror:
    def __init__(self, client: TestClient, list_id: str) -> None:
        self._client = client
        self._url = f"/lists/{list_id}/changes"
        self._cursor: str | None = None
        self.header: dict = {}
        self.rows: dict[str, dict[str, dict]] = {kind: {} for kind in KEYS}

    def sync(self) -> dict:
        params = {"since": self._cursor} if self._cursor else {}
        answer = self._client.get(self._url, params=params).raise_for_status().json()
        if answer["full"]:
            self.rows = {kind: {} for kind in KEYS}
        if answer["header"]:
            self.header = answer["header"]
        for kind, key in KEYS.items():
            for gone in answer["deleted"].get(kind, []):
                self.rows[kind].pop(gone, None)
            for row in answer[kind]:
                self.rows[kind][row[key]] = row
        self._cursor = answer["cursor"]
        return answer

    def assert_in_step(self) -> dict:
        answer = self.sync()
        assert not answer["full"]
        whole = self._client.get(self._url).raise_for_status().json()
        assert self.header == whole["header"]
        for kind, key in KEYS.items():
            assert self.rows[kind] == {row[key]: row for row in whole[kind]}, kind
        return answer
