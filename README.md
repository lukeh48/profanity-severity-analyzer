# Profanity Severity Analyzer
Classifies text and transcript segments into four profanity severity levels (`0`–`3`) using a supervised ML model and an interactive web player.

**[Live Interactive UI Demo](https://lukeh48.github.io/profanity-severity-analyzer/?job=demo)**

## Project Structure
- `data/` — Curated training/test CSVs and EDA charts
- `preprocessing/` — Data collection notebook, profanity lexicon, and label-validation script
- `model/` — Model training notebook (`model_training.ipynb`), saved classifier (`profanity_severity_model.joblib`), and evaluation charts (`charts/`)
- `frontend/` — Web UI, playback controls, visualizations, and frontend checks
- `backend/` — Audio transcription (`transcribe.py`), TF-IDF & hybrid DistilBERT scorers (`profanity.py`, `bert_scorer.py`), local CLI (`try_local.py`), and polling worker (`worker.py`)
- `deployment/` — GPU inference worker notebook (`colab_worker_setup.ipynb`) for running `worker.py` with Whisper + DistilBERT over Tailscale
- `wordpress/` — Custom WordPress plugins (`vulgarity-rating`, `vulgarity-analyzer`) for chunked video uploads, link importing, and job queue endpoints

## Dataset & Preprocessing

### Data Sources
1. **Jigsaw Toxic Comment Classification (`train.csv.zip`, 159,571 rows):** Primary text source, excluded from Git due to size (27.6 MB). Download from Kaggle (`jigsaw-toxic-comment-classification-challenge`) to reproduce `preprocessing/data_collection_and_preprocessing.ipynb`.
2. **Surge AI English Profanity List (`preprocessing/profanity_en.csv`, 1,598 rows):** Pre-rated English severity lexicon (`Mild`, `Strong`, `Severe`) via Kaggle (`mathurinache/the-obscenity-list` / `surge-ai/profanity`), cleaned of false positives and supplemented with common mild terms (`damn`, `hell`, `crap`, `pissed`, etc.).

### Data Files
- `data/train.csv` — **4,880 rows** (1,220 per class, 0.86 MB). Balanced, cleaned, auto-labeled training set.
- `data/test_candidates.csv` — **120 rows** (30 per class, 0.02 MB). Held-out split (`0` overlapping `source_id` or `text` with `data/train.csv`) retaining original automated labels.
- `data/test_verified.csv` — **120 rows** (0.02 MB, `100%` `label_verified = True`). Human-verified version of `data/test_candidates.csv` used for unbiased final model evaluation.
- `data/eda_charts/` — Before/after class balancing, word-length distribution, top flagged terms, context breakdown, and pre-modeling human-audit heatmap charts.

### Labeling & Context Rules
- **`0` (No Profanity):** No profane words or slurs. Includes ~20% non-profane insults (e.g., *"idiot"*, *"moron"*) as hard negatives so the classifier separates rudeness from profanity.
- **`1` (Mild):** Mild profanity used casually or as an exclamation.
- **`2` (Strong):** Strong explicit profanity, or mild profanity directed at a person (`insult == 1` or directed-insult phrasing).
- **`3` (Severe):** Slurs, identity-based hate speech, or severe explicit profanity.

### Schema
| Column | Type | Description |
| :--- | :--- | :--- |
| `sample_id` | int | Unique row identifier |
| `text` | str | Cleaned 4–45 word text segment |
| `label` | int | Severity class: `0` (No Profanity), `1` (Mild), `2` (Strong), `3` (Severe) |
| `source` | str | Origin dataset (`jigsaw`) |
| `source_id` | str | Original record/video ID (prevents train/test leakage) |
| `flagged_phrase` | str | Verbatim matched terms in order, separated by `; ` |
| `start_seconds` | float | Segment start timestamp (for audio transcripts) |
| `end_seconds` | float | Segment end timestamp (for audio transcripts) |
| `label_verified` | bool | `False` for auto-labeled rows; `True` after human audit |
| `context_type` | str | `none`, `exclamation_or_general`, `directed_at_person`, or `slur_or_hate` |

### Human-Verified Test Set & Label Audit
All 120 held-out rows (`sample_id` 4881–5000, zero overlap with `data/train.csv`) were manually verified against the labeling rules above.

- **Label Distribution:** `0`: **34** | `1`: **26** | `2`: **43** | `3`: **17**
- **Context Distribution:** `directed_at_person`: **43** | `none`: **34** | `exclamation_or_general`: **29** | `slur_or_hate`: **14**

Comparing data/test_candidates.csv (auto-labeled) against data/test_verified.csv (human ground truth):

| Metric | Result |
| :--- | :--- |
| Exact Label Agreement | 98 / 120 (81.7%) |
| Context Agreement | 89 / 120 (74.2%) |
| Flagged Phrase Agreement | 106 / 120 (88.3%) |
| Cohen's Kappa (κ) | 0.756 |
| Auto-Labeler Macro F1 | 0.807 |

Of the 22 changed labels: `4` false positives were cleared (`>0 -> 0`), `0` profane comments were missed (`0 -> >0`), `15` were downgraded (`13` from `3 -> 2`, separating non-slur profanity from `slur_or_hate`), and `3` were upgraded.

Reproduce these metrics and regenerate `data/eda_charts/human_audit_heatmap.png`:
```bash
python preprocessing/compare_labels.py
```

### Baseline Model (`model/model_training.ipynb`)

### Approach & Features
- **Input:** Raw text only (`flagged_phrase` and `context_type` are excluded to prevent leakage)
- **Vectorization:** `TfidfVectorizer` (unigrams + bigrams, `max_features=10000`, `sublinear_tf=True`, `max_df=0.95`)
- **Validation Split:** Stratified 80/20 split on `data/train.csv` (`3,904` train / `976` test), plus blind final evaluation on `data/test_verified.csv` (`120` human-verified rows)

### Internal Split Model Comparison (`n = 976`)
| Model | Accuracy | Macro Precision | Macro Recall | Macro F1 |
| :--- | :---: | :---: | :---: | :---: |
| **Logistic Regression** *(selected)* | **73.7%** | **0.746** | **0.737** | **0.738** |
| Linear SVC | 73.2% | 0.736 | 0.732 | 0.733 |
| Multinomial Naive Bayes | 64.9% | 0.655 | 0.649 | 0.649 |

### Human-Verified Benchmark (`data/test_verified.csv`, `n = 120`)
- **Logistic Regression:** Accuracy `72.5%` | Macro Precision `0.702` | Macro Recall `0.711` | Macro F1 `0.697`
- **Evaluation Charts (`model/charts/`):** Learning curve (`logreg_learning_curve.png`) and confusion matrices for both splits (`logreg_confusion_matrix_internal.png` `logreg_confusion_matrix_verified.png`).

### Contextual Upgrade: Hybrid TF-IDF + DistilBERT Scorer (`backend/bert_scorer.py`)
While TF-IDF + Logistic Regression runs in milliseconds on CPU, bag-of-words features cannot disambiguate surrounding sentence context. `HybridScorer` pairs both models:
1. **Candidate Recall (`ProfanityScorer`):** Flags any word above a low probability floor (`0.20`) to catch borderline terms.
2. **Contextual Verification (`BertClassifier`):** Fine-tuned `distilbert-base-uncased` (`model/distilbert_training.ipynb`) evaluates a `±6`-word window around each candidate word to assign final severity (`0`–`3`).
3. **Leave-One-Out Attribution:** Re-scores the window with the candidate word removed (`min_drop >= 0.25`) so neutral neighbors next to profanity are not falsely flagged.

*(The ~250 MB fine-tuned DistilBERT weights are excluded from Git; `backend/config.py` defaults to `SCORER="auto"`, using DistilBERT when present and falling back to the lightweight `.joblib` model on CPU.)*

## System Architecture & Deployment
1. **Interactive Web Player (`frontend/`):** HTML5/JavaScript interface with clickable timeline markers, per-minute Chart.js breakdowns, audience suitability ratings (`Kids`, `Teens`, `Workplace`, `Adults`), and real-time mute/skip playback controls.
2. **WordPress Integration (`wordpress/`):** Custom plugins (`vulgarity-rating`, `vulgarity-analyzer`) providing chunked video uploads, direct/YouTube link importing, and REST job queue endpoints.
3. **Private Mesh Networking (Tailscale):** Connects the WordPress web host to a decoupled Python compute worker without exposing raw ports or requiring continuous cloud GPU hosting.
4. **Async ML Worker (`backend/worker.py` & `deployment/colab_worker_setup.ipynb`):** Polls for queued uploads, extracts 16 kHz mono audio via FFmpeg, transcribes word-level timestamps with `faster-whisper`, scores severity, and returns bleep spans to the player.

## Setup & Run

## Local Audio & Video Inference (Standalone)
Requires Python 3.12 (recommended for prebuilt audio/ML wheels). Create a virtual environment, install dependencies from `backend/requirements.txt`, and run `try_local.py` on any audio or video file:
```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python try_local.py <path-to-audio-or-video> base.en