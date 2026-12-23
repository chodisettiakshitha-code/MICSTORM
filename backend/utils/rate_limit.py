import threading
import time
from collections import defaultdict, deque
from functools import wraps

from flask import jsonify, request

_lock = threading.Lock()
_buckets: dict[str, deque[float]] = defaultdict(deque)


def _client_ip() -> str:
    fwd = request.headers.get("X-Forwarded-For", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.remote_addr or "unknown"


def rate_limit(name: str, max_requests: int, window_seconds: int, message: str):
    """Lightweight sliding-window IP rate limiter (best-effort in serverless)."""

    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            now = time.monotonic()
            key = f"{name}:{_client_ip()}"
            with _lock:
                q = _buckets[key]
                cutoff = now - window_seconds
                while q and q[0] < cutoff:
                    q.popleft()
                if len(q) >= max_requests:
                    return (
                        jsonify({"success": False, "code": "RATE_LIMITED", "message": message}),
                        429,
                    )
                q.append(now)
            return fn(*args, **kwargs)

        return wrapper

    return decorator
