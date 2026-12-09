from collections.abc import Callable
from dataclasses import dataclass, field

from app.schemas.chains import DecodedLabel
from app.services.store_key import store_key

LabelDecoder = Callable[[str], DecodedLabel | None]


@dataclass(frozen=True)
class ChainProfile:
    name: str
    extra_store_keys: tuple[str, ...] = ()
    own_brands: tuple[str, ...] = ()
    decoders: tuple[LabelDecoder, ...] = field(default=(), repr=False)
    reads_label_weight: bool = False

    @property
    def key(self) -> str:
        return store_key(self.name)

    @property
    def store_keys(self) -> tuple[str, ...]:
        return (self.key, *self.extra_store_keys)

    def decode_label(self, code: str) -> DecodedLabel | None:
        for decoder in self.decoders:
            decoded = decoder(code)
            if decoded is not None:
                return decoded
        return None
