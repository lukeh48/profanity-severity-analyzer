"""server_client.py — every call to the rater/v1 API (see "Video Rater & Training API").

  POST /claim                 -> job dict, or null when nothing is waiting
  GET  <audio_url>            -> 16 kHz mono FLAC
  POST /jobs/{key}/update     -> merge fields into the job's result; optional "status"
Auth is the X-Ingest-Token header on every call.
"""
import tempfile
import time
from urllib.parse import urljoin

import requests

import config


class ServerClient:
    def __init__(self):
        if not config.INGEST_TOKEN:
            raise RuntimeError("Set the INGEST_TOKEN environment variable (the site's shared token).")
        self.s = requests.Session()
        self.s.headers["X-Ingest-Token"] = config.INGEST_TOKEN
        if config.PROXY:
            self.s.proxies = {"http": config.PROXY}

    def _request(self, method, url, attempts=4, **kw):
        """Retry network errors and 5xx with growing waits; 4xx errors are real answers, so raise at once."""
        kw.setdefault("timeout", 60)
        for n in range(attempts):
            try:
                r = self.s.request(method, url, **kw)
                if r.status_code < 500:
                    r.raise_for_status()
                    return r
            except (requests.ConnectionError, requests.Timeout):
                pass
            if n == attempts - 1:
                break
            time.sleep(2 ** n)
        raise RuntimeError(f"{method} {url} kept failing.")

    def claim(self):
        """The oldest job whose audio is ready (now marked processing), or None."""
        r = self._request("POST", f"{config.API_BASE}/claim")
        if r.status_code == 204 or not r.text.strip():
            return None                       # WordPress can answer "nothing waiting" with an empty body, not the word null
        try:
            return r.json() or None
        except ValueError:
            raise RuntimeError(f"The server's answer to /claim wasn't JSON (HTTP {r.status_code}): {r.text[:150]!r}")

    def download_audio(self, job) -> str:
        url = urljoin(config.SERVER_ORIGIN + "/", job["audio_url"])
        tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".flac")
        try:
            with self._request("GET", url, stream=True, timeout=600) as r:
                for chunk in r.iter_content(1 << 20):
                    tmp.write(chunk)
        finally:
            tmp.close()
        return tmp.name

    def update(self, key, **fields):
        """Merge fields into the job's result. Pass status="done" / "failed" to finish it."""
        self._request("POST", f"{config.API_BASE}/jobs/{key}/update", json=fields)

    def progress(self, key, fraction, message):
        """Progress is cosmetic: never let a hiccup here kill a job."""
        try:
            self._request("POST", f"{config.API_BASE}/jobs/{key}/update", attempts=1,
                          json={"progress": round(fraction, 3), "message": message})
        except Exception:
            pass
