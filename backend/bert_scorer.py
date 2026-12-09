"""bert_scorer.py — the DistilBERT upgrade for the worker. It sits NEXT TO profanity.py (nothing there changes).

Why a "hybrid"? The old model (TF-IDF + logistic regression) only looks at single words. DistilBERT was
trained on whole phrases and reads words IN CONTEXT, but it can't say WHICH word in a phrase is the bad one,
and the video page needs exact word times (to censor and to jump to). So the two do different jobs:

    1. FIND   the old model is run on every word with a LOW bar, so it points at anything that could be profane
              (including words like "ass" that it was unsure about before).
    2. JUDGE  for each such word, DistilBERT reads a short phrase around it (the word and ~6 words on each side)
              and gives the severity: none / mild / strong / severe. That is the verdict that counts.
    3. CHECK  "is it THIS word?". A phrase can contain a profane word and a plain neighbour ("hell ... you"). So the
              phrase is judged a second time with the word taken out, and the word is flagged only if the phrase stops
              looking profane without it. To keep two profane words from hiding each other, the OTHER suspected words
              are left out of the phrase while one word is judged.

The output has exactly the same shape as ProfanityScorer.score_words, so the rest of the worker is unchanged:
    {start, end, word, text, severity, confidence}

All the decisions are plain Python on top of `classify(texts) -> probabilities`, so they can be tested without
a GPU or the real model (tests/test_hybrid.py uses a fake classifier).
"""
import json
import os
from pathlib import Path

NONE, MILD, STRONG, SEVERE = 0, 1, 2, 3
RELATIVE_DROP = 0.6        # a word's drop must be at least this share of the biggest drop among the words near it
SEVERITY = {MILD: "mild", STRONG: "strong", SEVERE: "severe"}     # same as profanity.py / the frontend


class BertClassifier:
    """Loads the exported DistilBERT folder (what the notebook's "Step 11" saves) and returns class
    probabilities for a list of texts: one row [p_none, p_mild, p_strong, p_severe] per text."""

    def __init__(self, model_dir, device=None, batch_size=64):
        import torch                                              # imported here so laptops without torch can still use the old model
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        model_dir = Path(model_dir)
        if not (model_dir / "config.json").is_file():
            raise FileNotFoundError(f"No DistilBERT model in {model_dir} (config.json is missing). "
                                    "Unzip profanity_severity_distilbert.zip there.")
        self.torch = torch
        self.device = torch.device(device or ("cuda" if torch.cuda.is_available() else "cpu"))
        self.batch_size = batch_size
        self.tokenizer = AutoTokenizer.from_pretrained(str(model_dir))
        self.model = AutoModelForSequenceClassification.from_pretrained(str(model_dir)).to(self.device).eval()
        if self.model.config.num_labels != 4:
            raise ValueError(f"Expected a 4-class model (none/mild/strong/severe), got {self.model.config.num_labels} classes.")
        self.max_length = 256
        config_file = model_dir / "severity_config.json"
        if config_file.is_file():
            self.max_length = int(json.loads(config_file.read_text()).get("max_length", 256))
        self.use_amp = self.device.type == "cuda"                 # half precision: faster on a T4

    def predict_proba(self, texts):
        torch = self.torch
        texts = list(texts)
        out = [None] * len(texts)
        order = sorted(range(len(texts)), key=lambda i: len(texts[i]))   # similar lengths together = less padding
        with torch.no_grad():
            for start in range(0, len(order), self.batch_size):
                idx = order[start:start + self.batch_size]
                batch = self.tokenizer([texts[i] for i in idx], truncation=True, max_length=self.max_length,
                                       padding=True, return_tensors="pt").to(self.device)
                with torch.autocast(device_type=self.device.type, dtype=torch.float16, enabled=self.use_amp):
                    logits = self.model(**batch).logits
                probs = torch.softmax(logits.float(), dim=1).cpu().tolist()
                for i, row in zip(idx, probs):
                    out[i] = row
        return out


class HybridScorer:
    """tfidf: a ProfanityScorer (the finder).  classify: a function texts -> rows of 4 probabilities (the judge)."""

    def __init__(self, tfidf, classify, min_confidence=0.6, window_words=6,
                 candidate_floor=0.2, min_drop=0.25):
        self.tfidf = tfidf
        self.classify = classify
        self.min_confidence = min_confidence     # DistilBERT must be at least this sure of the severity
        self.window_words = window_words         # words on each side that DistilBERT gets to read
        self.candidate_floor = candidate_floor   # the old model's "could be profane" bar (lower = look at more words)
        self.min_drop = min_drop                 # how much less profane the phrase must look WITHOUT the word

    # -- step 1: which words are worth a closer look? --
    def _candidates(self, words):
        """[(index, matched_word, old_model_would_flag_it)] for every word the old model finds even slightly suspicious."""
        t = self.tfidf
        per_word = [t._candidates(w.text) for w in words]
        unique = sorted({c for cs in per_word for c in cs})
        probs = dict(zip(unique, t.pipeline.predict_proba(unique))) if unique else {}
        found = []
        for i, cands in enumerate(per_word):
            best = None                                          # (p_profane, matched, old_flag)
            for c in cands:
                row = probs[c]
                p_profane = 1.0 - float(row[t.classes.index(NONE)])
                top = int(row.argmax())
                old_flag = t.classes[top] != NONE and row[top] >= t.min_confidence
                if best is None or p_profane > best[0]:
                    best = (p_profane, c, old_flag)
            if best and best[0] >= self.candidate_floor:
                found.append((i, best[1], best[2]))
        return found

    def _window(self, words, i, skip=()):
        """The phrase around word i (about window_words on each side), leaving out the word positions in `skip`."""
        lo, hi = max(0, i - self.window_words), min(len(words), i + self.window_words + 1)
        parts = [w.text.strip() for j, w in enumerate(words[lo:hi], start=lo) if j not in skip]
        return " ".join(p for p in parts if p)

    # -- steps 2 and 3 --
    def score_words(self, words):
        found = self._candidates(words)
        if not found:
            return []
        matched = {i: m for i, m, _ in found}
        suspects = {i for i, _, old_flag in found if old_flag}    # words probably profane: kept OUT of the other words' phrases
        flagged = {}                                              # word position -> (class, confidence)
        pending = [i for i, _, _ in found]

        # A phrase with two profane words in it can't be judged one word at a time ("go fuck yourself": is "yourself"
        # profane too, or just standing next to a profane word?). So each word is judged in a phrase where the OTHER
        # suspected words are left out. Words that get flagged join the suspects, and words near them are judged
        # again (a few rounds at most).
        for _ in range(4):
            texts = {i: (self._window(words, i, suspects - {i}), self._window(words, i, suspects | {i})) for i in pending}
            unique = sorted({t for pair in texts.values() for t in pair if t})
            probs = dict(zip(unique, self.classify(unique))) if unique else {}
            clean = [1.0, 0.0, 0.0, 0.0]                          # an empty phrase is not profane

            verdicts = {}                                         # word position -> (class, confidence, drop)
            for i in pending:
                full, rest = texts[i]
                row = probs.get(full, clean)
                cls = max(range(4), key=lambda k: row[k])
                if cls == NONE or row[cls] < self.min_confidence:
                    continue                                      # the judge says no (this also vetoes old-model false alarms)
                verdicts[i] = (cls, float(row[cls]), probs.get(rest, clean)[NONE] - row[NONE])   # drop: how much cleaner the phrase gets without THIS word

            # A word needs a real drop, and nearly as big a one as the most responsible word beside it. (Otherwise a plain word
            # next to a borderline profane one, e.g. "guy ... ass", can look guilty because removing ANY word changes the phrase.)
            newly = {}
            for i, (cls, confidence, drop) in verdicts.items():
                nearby = max(d for j, (_, _, d) in verdicts.items() if abs(j - i) <= self.window_words)
                if drop >= self.min_drop and drop >= RELATIVE_DROP * nearby:
                    newly[i] = (cls, confidence)
            if not newly:
                break
            flagged.update(newly)
            suspects |= set(newly)
            pending = [i for i in pending if i not in flagged and any(abs(j - i) <= self.window_words for j in newly)]
            if not pending:
                break

        segments = []
        for i in sorted(flagged):
            cls, confidence = flagged[i]
            segments.append({
                "start": round(words[i].start, 2),
                "end": round(words[i].end, 2),
                "word": matched[i],
                "text": self._window(words, i),                   # the phrase as it was said, for display
                "severity": SEVERITY[cls],
                "confidence": round(confidence, 3),
            })
        return segments


def make_scorer(config):
    """Builds the scorer the settings ask for (config.SCORER = "auto" | "hybrid" | "tfidf").
    "auto" uses DistilBERT when its folder is there, and the old model otherwise (so a laptop without it keeps working)."""
    from profanity import ProfanityScorer

    tfidf = ProfanityScorer(config.MODEL_PATH, config.MIN_CONFIDENCE, config.CONTEXT_WORDS)
    have_bert = (Path(config.BERT_MODEL_DIR) / "config.json").is_file()
    choice = config.SCORER
    if choice == "tfidf" or (choice == "auto" and not have_bert):
        return tfidf, "tfidf (old model)"
    classifier = BertClassifier(config.BERT_MODEL_DIR, config.BERT_DEVICE or None, config.BERT_BATCH)
    scorer = HybridScorer(tfidf, classifier.predict_proba, config.BERT_MIN_CONFIDENCE, config.BERT_WINDOW_WORDS,
                          config.BERT_CANDIDATE_FLOOR, config.BERT_MIN_DROP)
    return scorer, f"hybrid (DistilBERT on {classifier.device.type})"
