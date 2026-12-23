"""Vercel Python Serverless Function entrypoint for MIC STORM 2027 Flask API."""
from backend.app import app

# Vercel looks for top-level WSGI `app` object
__all__ = ["app"]
