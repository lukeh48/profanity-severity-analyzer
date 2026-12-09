"""Tests for the hybrid scorer's decisions, with a fake judge instead of the real DistilBERT.
Run:  cd backend && python tests/test_hybrid.py     (or: pytest tests/test_hybrid.py)
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from bert_scorer import HybridScorer
from profanity import Word


class FakeTfidf:
    """Stands in for ProfanityScorer: a few words with fixed [none, mild, strong, severe] probabilities."""
    classes = [0, 1, 2, 3]
    min_confidence = 0.6
    TABLE = {
        "hell": [0.35, 0.60, 0.05, 0.0],      # sure it is not clean, but not confident enough for the old rule
        "fuck": [0.02, 0.05, 0.90, 0.03],     # the old model flags this itself
        "ass":  [0.40, 0.30, 0.25, 0.05],     # borderline: the old model missed these
        "you":  [0.45, 0.10, 0.45, 0.0],      # looks suspicious on its own (a known quirk)
        "yourself": [0.18, 0.09, 0.06, 0.66], # the old model flags this on its own (a false alarm)
        "hello": [0.97, 0.01, 0.01, 0.01],    # clean
    }

    def __init__(self):
        self.pipeline = self
    def _candidates(self, raw):
        w = raw.lower().strip(" ,.!?")
        return [w] if w in self.TABLE else []
    def predict_proba(self, texts):
        import numpy as np
        return np.array([self.TABLE[t] for t in texts])


def fake_judge(texts):
    """A phrase's class depends on which profane words it has (a stand-in for DistilBERT reading it)."""
    rows = []
    for t in texts:
        words = set(t.lower().replace(",", "").replace(".", "").split())
        if "fuck" in words and "hell" in words: rows.append([0.02, 0.03, 0.15, 0.80])        # worse together
        elif "fuck" in words:  rows.append([0.03, 0.07, 0.88, 0.02])
        elif "hell" in words:  rows.append([0.10, 0.85, 0.04, 0.01])
        elif "ass" in words:   rows.append([0.15, 0.10, 0.70, 0.05])
        else:                  rows.append([0.95, 0.03, 0.01, 0.01])                          # nothing profane: clean
    return rows


def words(text):
    return [Word(float(i), i + 0.4, f" {w}") for i, w in enumerate(text.split())]


def scorer(**kw):
    return HybridScorer(FakeTfidf(), fake_judge, **kw)


def flags(text, **kw):
    return [(s["word"], s["severity"]) for s in scorer(**kw).score_words(words(text))]


def test_clean_speech_flags_nothing():
    assert flags("hello there how are you today") == []          # "you" looks suspicious alone, the judge says clean

def test_context_decides_severity():
    assert flags("what the hell is going on") == [("hell", "mild")]

def test_old_model_misses_are_recovered():
    # "ass" is below the old 0.6 bar (so it was never flagged before); the judge and the leave-one-out check catch it
    assert flags("you are an ass today") == [("ass", "strong")]

def test_plain_neighbour_is_not_flagged():
    # the phrase is profane because of "hell", but "you" next to it must not be flagged
    assert flags("hell no you should not") == [("hell", "mild")]

def test_two_profane_words_are_both_flagged_each_with_its_own_severity():
    # each word is judged with the other left out, so "hell" stays mild even though "fuck" is in the same sentence
    assert flags("fuck this hell hole") == [("fuck", "strong"), ("hell", "mild")]

def test_word_next_to_profanity_is_not_flagged():
    # the old model is (wrongly) sure of "yourself", but without "fuck" the phrase is clean, so it is not flagged
    assert flags("go fuck yourself now") == [("fuck", "strong")]

def test_judge_can_veto_an_old_model_flag():
    s = HybridScorer(FakeTfidf(), lambda texts: [[0.9, 0.05, 0.03, 0.02] for _ in texts])   # judge: always clean
    assert s.score_words(words("fuck this")) == []

def test_confidence_bar():
    low = lambda texts: [[0.30, 0.55, 0.10, 0.05] for _ in texts]     # profane, but only 55% sure
    assert HybridScorer(FakeTfidf(), low).score_words(words("fuck")) == []
    assert len(HybridScorer(FakeTfidf(), low, min_confidence=0.5).score_words(words("fuck"))) == 1

def test_output_shape_and_timing():
    seg = scorer().score_words(words("what the hell is this"))[0]
    assert set(seg) == {"start", "end", "word", "text", "severity", "confidence"}
    assert (seg["start"], seg["end"]) == (2.0, 2.4)
    assert seg["text"] == "what the hell is this" and seg["confidence"] == 0.85

def test_window_is_limited():
    long = " ".join(["blah"] * 30) + " hell " + " ".join(["blah"] * 30)
    seg = scorer(window_words=3).score_words(words(long))[0]
    assert seg["text"] == "blah blah blah hell blah blah blah"

def test_no_words_and_no_candidates():
    assert scorer().score_words([]) == []
    assert scorer().score_words(words("just plain words")) == []

def test_batches_unique_texts_once():
    calls = []
    def judge(texts): calls.append(list(texts)); return fake_judge(texts)
    HybridScorer(FakeTfidf(), judge).score_words(words("hell hell hell"))
    assert len(calls) == 1                                        # ONE call for the whole video, not one per word


if __name__ == "__main__":
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_")]
    for name, fn in tests:
        fn(); print("ok  ", name)
    print(f"{len(tests)} tests passed")
