import re
from typing import Literal, Union

from pydantic import BaseModel, Field, field_validator


PLAYER_ID_PATTERN = re.compile(r"^\d{5,15}$")


def validate_player_id_value(raw_id: str) -> str:
    cleaned = raw_id.strip()
    if not PLAYER_ID_PATTERN.match(cleaned):
        raise ValueError(
            "player_id must be a numeric PUBG Mobile UID between 5 and 15 digits."
        )
    return cleaned


class PlayerLookupRequest(BaseModel):
    player_id: str = Field(
        ...,
        description="Numeric PUBG Mobile Player ID (UID).",
        examples=["5123456789"],
    )

    @field_validator("player_id")
    @classmethod
    def check_player_id(cls, value: str) -> str:
        return validate_player_id_value(value)


class PlayerLookupSuccess(BaseModel):
    status: Literal["success"] = "success"
    nickname: str = Field(..., description="Verified in-game PUBG Mobile nickname.")


class PlayerLookupError(BaseModel):
    status: Literal["error"] = "error"
    message: str = Field(..., description="Human-readable failure reason.")


PlayerLookupResponse = Union[PlayerLookupSuccess, PlayerLookupError]
