"""Run Whisper + the classifier on a local file, with no server involved.

    python try_local.py clip.mp4            # uses the model from config.py (small.en by default)
    python try_local.py clip.mp4 base.en    # pick a faster Whisper model
    SCORER=tfidf python try_local.py clip.mp4   # the old model only (SCORER=hybrid: DistilBERT; default: DistilBERT if it is installed)
"""
import sys
import time
import warnings

warnings.filterwarnings("ignore")

import config
from bert_scorer import make_scorer
from profanity import pad_segments
from transcribe import Transcriber


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    path = sys.argv[1]
    model = sys.argv[2] if len(sys.argv) > 2 else config.WHISPER_MODEL

    print(f"Loading Whisper '{model}' (first run downloads it)...")
    transcriber = Transcriber(model, config.WHISPER_DEVICE, config.WHISPER_COMPUTE,
                              config.WHISPER_LANGUAGE, config.WHISPER_PROMPT, config.USE_VAD,
                              config.WHISPER_THREADS)
    scorer, scorer_name = make_scorer(config)
    print(f"Scorer: {scorer_name}")

    started = time.time()
    last = [0]

    def show(fraction, message):
        pct = int(fraction * 100)
        if pct >= last[0] + 10:
            last[0] = pct
            print(f"  {message}... {pct}%")

    words, duration = transcriber.words(path, show)
    took = time.time() - started

    print(f"\nTranscript ({len(words)} words):")
    print(" ".join(w.text.strip() for w in words) or "(nothing heard)")

    flagged = scorer.score_words(words)
    segments = pad_segments(flagged, config.BLEEP_PAD_SECONDS, duration)
    print(f"\nFlagged ({len(segments)}), as they would be sent to the server:")
    for s in segments:
        print(f"  {s['start']:7.2f}-{s['end']:7.2f}s  {s['severity']:<6} "
              f"conf {s['confidence']:.2f}  '{s['word']}'  in: {s['text']}")

    print(f"\nAudio length {duration:.1f}s, processed in {took:.1f}s "
          f"({duration / took:.1f}x real time).")


if __name__ == "__main__":
    main()