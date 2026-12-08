"""profanity.py — words in, flagged segments out. No Whisper, no network: easy to test.

The model is a TF-IDF + logistic-regression text classifier with 4 classes
(0 none, 1 mild, 2 strong, 3 severe). It is sharpest on single words, and a
whole sentence dilutes the signal, so we score each word on its own and keep the
surrounding phrase only as display text.
"""
import re
from dataclasses import dataclass

import joblib

SEVERITY = {1: "mild", 2: "strong", 3: "severe"}      # matches frontend constants.js SEVERITY_ORDER
_KEEP = re.compile(r"[^\w*']+")                       # keep letters, digits, ' and * (masked words)


@dataclass
class Word:
    start: float
    end: float
    text: str            # exactly as Whisper wrote it, e.g. " fucking,"


class ProfanityScorer:
    def __init__(self, model_path, min_confidence=0.6, context_words=4):
        bundle = joblib.load(model_path)
        self.pipeline = bundle["pipeline"]
        self.min_confidence = min_confidence
        self.context_words = context_words
        self.classes = list(self.pipeline.classes_)
        self.vocab = self.pipeline.named_steps["tfidf"].vocabulary_
        self._unigrams = [w for w in self.vocab if " " not in w]   # for un-masking "f***ing"

    @staticmethod
    def normalize(raw: str) -> str:
        return _KEEP.sub("", raw.lower()).strip("'")

    def _candidates(self, raw: str) -> list[str]:
        w = self.normalize(raw)
        if not w:
            return []
        if "*" in w:
            # A masked word: match vocabulary words of the same shape ("f***ing" -> "fucking").
            pattern = re.compile("^" + re.escape(w).replace(r"\*", r"\w") + "$")
            return [u for u in self._unigrams if pattern.match(u)]
        # A word the model never saw in training gets an arbitrary score, so skip it.
        return [w] if w in self.vocab else []

    def score_words(self, words: list[Word]) -> list[dict]:
        """-> flagged segments: {start, end, word, text, severity, confidence}."""
        cand_for = [self._candidates(w.text) for w in words]
        unique = sorted({c for cs in cand_for for c in cs})
        probs = {}
        if unique:
            for text, row in zip(unique, self.pipeline.predict_proba(unique)):
                probs[text] = row

        segments = []
        for i, (word, cands) in enumerate(zip(words, cand_for)):
            best = None   # (confidence, class_id, matched_text)
            for c in cands:
                row = probs[c]
                k = int(row.argmax())
                cls = self.classes[k]
                if cls != 0 and row[k] >= self.min_confidence and (best is None or row[k] > best[0]):
                    best = (float(row[k]), cls, c)
            if best is None:
                continue
            confidence, cls, matched = best
            lo, hi = max(0, i - self.context_words), min(len(words), i + self.context_words + 1)
            segments.append({
                "start": round(word.start, 2),
                "end": round(word.end, 2),
                "word": matched,
                "text": " ".join(w.text.strip() for w in words[lo:hi]),
                "severity": SEVERITY[cls],
                "confidence": round(confidence, 3),
            })
        return segments


def pad_segments(segments, pad=0.1, duration=None):
    """Widen each span a little (the server bleeps exactly start..end and Whisper runs tight),
    without letting neighbours overlap or leaving the video."""
    out = [dict(s) for s in sorted(segments, key=lambda s: s["start"])]
    for s in out:
        s["start"] = max(0.0, s["start"] - pad)
        s["end"] = s["end"] + pad if duration is None else min(duration, s["end"] + pad)
    for a, b in zip(out, out[1:]):
        if a["end"] > b["start"]:
            a["end"] = b["start"] = (a["end"] + b["start"]) / 2
    for s in out:
        s["start"], s["end"] = round(s["start"], 2), round(s["end"], 2)
    return out
