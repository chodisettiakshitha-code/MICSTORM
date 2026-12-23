from datetime import datetime, timezone
from typing import Any
from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.database import Database


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso_utc(dt: Any) -> str | None:
    if dt is None:
        return None
    if isinstance(dt, datetime):
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.isoformat().replace("+00:00", "Z")
    return str(dt)


def serialize_doc(doc: dict | None) -> dict | None:
    """Convert MongoDB ObjectId and datetime fields cleanly to JSON-safe dicts."""
    if doc is None:
        return None
    result: dict[str, Any] = {}
    for key, value in doc.items():
        if isinstance(value, ObjectId):
            result[key] = str(value)
        elif isinstance(value, datetime):
            result[key] = iso_utc(value)
        elif isinstance(value, dict):
            result[key] = serialize_doc(value)
        elif isinstance(value, list):
            result[key] = [
                serialize_doc(item)
                if isinstance(item, dict)
                else str(item)
                if isinstance(item, ObjectId)
                else iso_utc(item)
                if isinstance(item, datetime)
                else item
                for item in value
            ]
        else:
            result[key] = value
    return result


def parse_object_id(value: str | None) -> ObjectId | None:
    if not value or not isinstance(value, str):
        return None
    if ObjectId.is_valid(value):
        return ObjectId(value)
    return None


def next_sequence(db: Database, name: str = "registration_ms27") -> int:
    doc = db["counters"].find_one_and_update(
        {"name": name},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return int(doc.get("seq", 1))
