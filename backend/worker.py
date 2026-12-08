"""worker.py — the bridge. Claim a job, run Whisper on its audio, classify each word,
send the flagged words back.

    cd backend
    export INGEST_TOKEN=...        # the site's shared token
    python worker.py
"""
import logging
import os
import time

import config
from profanity import ProfanityScorer, pad_segments

log = logging.getLogger("bridge")
RATING_ORDER = ["mild", "strong", "severe"]


def process_job(job, client, transcriber, scorer):
    key = job["key"]
    client.progress(key, 0.0, "Downloading audio")
    path = client.download_audio(job)
    try:
        last = [0.0]

        def on_progress(fraction, message):          # at most one update every 2 s
            if time.time() - last[0] > 2:
                last[0] = time.time()
                client.progress(key, fraction * 0.95, message)

        words, duration = transcriber.words(path, on_progress)
        client.progress(key, 0.97, "Checking for profanity")
        flagged = scorer.score_words(words)
        segments = pad_segments(flagged, config.BLEEP_PAD_SECONDS, duration)

        worst = max((s["severity"] for s in flagged), key=RATING_ORDER.index, default=None)
        client.update(
            key, status="done",
            duration=duration,                        # the page reads this, so it needn't ask the video player
            rating=worst.capitalize() if worst else "Clean",
            text=f"{len(segments)} flagged word{'s' if len(segments) != 1 else ''}",
            segments=segments,                        # the server bleeps exactly these spans
        )
        log.info("job %s done: %d words, %d flags", key, len(words), len(segments))
    finally:
        os.unlink(path)


def main():
    from server_client import ServerClient
    from transcribe import Transcriber

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
    scorer = ProfanityScorer(config.MODEL_PATH, config.MIN_CONFIDENCE, config.CONTEXT_WORDS)
    transcriber = Transcriber(config.WHISPER_MODEL, config.WHISPER_DEVICE, config.WHISPER_COMPUTE,
                              config.WHISPER_LANGUAGE, config.WHISPER_PROMPT, config.USE_VAD,
                              config.WHISPER_THREADS)
    client = ServerClient()
    log.info("worker ready (whisper=%s on %s)", config.WHISPER_MODEL, config.WHISPER_DEVICE)

    while True:
        try:
            job = client.claim()
        except Exception as err:                      # server unreachable: wait and retry
            log.warning("can't reach server: %s", err)
            time.sleep(config.POLL_SECONDS * 2)
            continue
        if not job:
            time.sleep(config.POLL_SECONDS)           # each claim also tells the site we're online
            continue
        try:
            process_job(job, client, transcriber, scorer)
        except Exception as err:                      # one bad video must not kill the worker
            log.exception("job %s failed", job.get("key"))
            try:
                client.update(job["key"], status="failed", error=repr(err)[:500])
            except Exception:
                pass


if __name__ == "__main__":
    main()
