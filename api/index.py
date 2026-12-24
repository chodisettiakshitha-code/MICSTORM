"""Vercel Python Serverless Function entrypoint for MIC STORM 2027 Flask API."""
import os
import sys

# Ensure project root is always importable in Vercel Python serverless runtime
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from backend.app import app  # noqa: E402

# Vercel looks for top-level WSGI `app` object
__all__ = ["app"]
