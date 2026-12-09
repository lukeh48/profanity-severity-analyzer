"""All settings in one place. Override any of them with environment variables."""
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent

# --- server (rater/v1 API) ---
SERVER_ORIGIN = os.getenv("RATER_ORIGIN", "http://100.104.49.87")
API_BASE = f"{SERVER_ORIGIN}/wp-json/rater/v1"
INGEST_TOKEN = os.getenv("INGEST_TOKEN", "")          # sent as the X-Ingest-Token header. Never commit it.
# Only needed if this machine reaches the site through Tailscale's userspace proxy (as Colab does),
# e.g. RATER_PROXY=http://localhost:1055. Leave empty on a machine that can reach the site directly.
PROXY = os.getenv("RATER_PROXY", "")
POLL_SECONDS = float(os.getenv("RATER_POLL_SECONDS", "5"))   # the API doc says poll about every 5 s

# --- Whisper (CPU-friendly defaults; English only) ---
# tiny.en < base.en < small.en < medium.en: slower but more accurate as you go right.
WHISPER_MODEL = os.getenv("WHISPER_MODEL", "small.en")
WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
WHISPER_COMPUTE = os.getenv("WHISPER_COMPUTE", "int8")      # int8 is the fast, low-memory choice on CPU
WHISPER_THREADS = int(os.getenv("WHISPER_THREADS", "0"))    # 0 = let the library choose
WHISPER_LANGUAGE = "en"
# Whisper sometimes "cleans up" swearing. A prompt containing the real thing nudges it to transcribe literally.
WHISPER_PROMPT = os.getenv("WHISPER_PROMPT", "Transcribe exactly as spoken, including profanity and slang.")
USE_VAD = os.getenv("WHISPER_VAD", "0") == "1"

# --- classifier ---
# The model lives in ../model/ in the repo; the worker only reads it, never copies it.
MODEL_PATH = Path(os.getenv("PROFANITY_MODEL", HERE.parent / "model" / "profanity_severity_model.joblib"))
# Words are scored one at a time, and a plain word like "you" can score ~0.50 for Strong.
# Real profanity scores 0.8+. Raise this to cut false alarms, lower it to catch more.
MIN_CONFIDENCE = float(os.getenv("MIN_CONFIDENCE", "0.6"))
CONTEXT_WORDS = 4   # words on each side shown as the flag's surrounding phrase

# --- DistilBERT (the hybrid scorer in bert_scorer.py) ---
# SCORER: "auto" = use DistilBERT if its folder exists, otherwise the old model above; "hybrid" = require DistilBERT;
#         "tfidf" = the old model only (handy for comparing the two on the same clip).
SCORER = os.getenv("SCORER", "auto")
# The folder made by unzipping profanity_severity_distilbert.zip (config.json, model.safetensors, tokenizer files).
# It is ~250 MB, so it is NOT in git (see .gitignore); put it here, or point BERT_MODEL somewhere else.
BERT_MODEL_DIR = Path(os.getenv("BERT_MODEL", HERE.parent / "model" / "profanity_severity_distilbert"))
BERT_DEVICE = os.getenv("BERT_DEVICE", "")                              # "" = the GPU if there is one, else the CPU
BERT_BATCH = int(os.getenv("BERT_BATCH", "64"))
BERT_MIN_CONFIDENCE = float(os.getenv("BERT_MIN_CONFIDENCE", "0.6"))    # how sure DistilBERT must be of a flag
BERT_WINDOW_WORDS = int(os.getenv("BERT_WINDOW_WORDS", "8"))            # words it reads on each side of the word
BERT_CANDIDATE_FLOOR = float(os.getenv("BERT_CANDIDATE_FLOOR", "0.2"))  # the old model's "worth a look" bar (lower = more words checked)
BERT_MIN_DROP = float(os.getenv("BERT_MIN_DROP", "0.25"))               # how much cleaner the phrase must get without the word

# The server bleeps EXACTLY start..end, and Whisper's word times run tight (API doc).
BLEEP_PAD_SECONDS = float(os.getenv("BLEEP_PAD_SECONDS", "0.1"))
