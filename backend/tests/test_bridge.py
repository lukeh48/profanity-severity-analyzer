"""Run from the backend folder:  python tests/test_bridge.py
Needs the model file (default ../model/...; or set PROFANITY_MODEL)."""
import json, os, sys, threading, warnings
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
warnings.filterwarnings("ignore")
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# ---- a fake server that follows the "Video Rater & Training API" document ----
TOKEN = "secret"
state = {"jobs": [{"key": "a" * 32, "filename": "v.mp4", "size": 1, "audio_size": 4}], "updates": [], "flaky": 1}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _send(self, code, body, ctype="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
    def _auth(self):
        if self.headers.get("X-Ingest-Token") != TOKEN:
            self._send(401, {"code": "rest_forbidden", "message": "bad token"}); return False
        return True
    def do_GET(self):
        if self.path.endswith("/audio.flac"): self._send(200, b"fLaC-fake", "audio/flac")
        else: self._send(404, {})
    def do_POST(self):
        if not self._auth(): return
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)) or 0)
        if self.path.endswith("/rater/v1/claim"):
            if not state["jobs"]: return self._send(200, b"null")
            j = dict(state["jobs"].pop()); j["audio_url"] = f"http://127.0.0.1:{PORT}/wp-content/audio.flac"
            return self._send(200, j)
        if "/jobs/" in self.path and self.path.endswith("/update"):
            if state["flaky"] > 0:                       # first progress call fails: must be tolerated/retried
                state["flaky"] -= 1; return self._send(503, {"code": "busy"})
            state["updates"].append(json.loads(body)); return self._send(200, {"ok": True})
        self._send(404, {})

server = HTTPServer(("127.0.0.1", 0), Handler); PORT = server.server_port
threading.Thread(target=server.serve_forever, daemon=True).start()

os.environ.update(INGEST_TOKEN=TOKEN, RATER_ORIGIN=f"http://127.0.0.1:{PORT}")
import config, worker
from profanity import ProfanityScorer, Word, pad_segments
from server_client import ServerClient

scorer = ProfanityScorer(config.MODEL_PATH, config.MIN_CONFIDENCE, config.CONTEXT_WORDS)
def words(sentence, t0=10.0):
    return [Word(t0 + i * .4, t0 + i * .4 + .3, " " + w) for i, w in enumerate(sentence.split())]

# 1) scoring: real profanity flagged, plain words not, masks and punctuation handled
segs = scorer.score_words(words("Well damn, that was a fucking close one you know"))
got = {s["word"]: s["severity"] for s in segs}
assert got == {"damn": "mild", "fucking": "strong"}, got
assert scorer.score_words(words("hello how are you today the class was fun")) == []
assert any(s["word"] == "fucking" for s in scorer.score_words([Word(1, 1.4, " F***ing,")]))

# 2) padding: widened, clamped to the video, neighbours never overlap
p = pad_segments([{"start": 0.05, "end": 0.3}, {"start": 0.35, "end": 0.6}, {"start": 9.95, "end": 10}], 0.1, 10)
assert p[0]["start"] == 0 and p[2]["end"] == 10 and p[0]["end"] <= p[1]["start"], p

# 3) the real ServerClient against the fake server
client = ServerClient()
assert client.claim()["key"] == "a" * 32
assert client.claim() is None                              # empty queue -> null -> None
client.progress("a" * 32, 0.5, "x")                        # hits the 503 once; must not raise
try:
    ServerClient.__init__  # token check
    os.environ["INGEST_TOKEN"] = "wrong"; config.INGEST_TOKEN = "wrong"
    bad = ServerClient(); bad.claim(); raise SystemExit("bad token should have failed")
except Exception as e:
    assert "401" in str(e) or "Unauthorized" in str(e) or isinstance(e, __import__("requests").HTTPError), e
config.INGEST_TOKEN = TOKEN

# 4) the whole job flow
state["jobs"].append({"key": "b" * 32}); state["updates"].clear()
class FakeT:
    def words(self, path, on_progress=None):
        assert open(path, "rb").read() == b"fLaC-fake"     # audio was really downloaded
        return words("this is complete bullshit damn it"), 37.5
client = ServerClient(); job = client.claim()
worker.process_job(job, client, FakeT(), scorer)
final = state["updates"][-1]
assert final["status"] == "done" and final["duration"] == 37.5 and final["rating"] == "Mild"
assert all({"start", "end", "word", "text", "severity", "confidence"} <= set(s) for s in final["segments"])
assert final["segments"][0]["start"] < 10.0 + 4 * .4, final   # padded but sensible
print("all tests passed. final update:", json.dumps(final)[:200])
