# Profanity Severity Analyzer

Classifies text and transcript segments into four profanity severity levels (`0`–`3`) using a supervised ML model and an interactive web player.

## Project Structure
- `data/` — Curated training/test CSVs and EDA charts
- `preprocessing/` — Data collection notebook, profanity lexicon, and label-validation script
- `model/` — Model training notebook (`model_training.ipynb`) and saved classifier (`profanity_severity_model.joblib`)
- `frontend/` — Web UI, playback controls, visualizations, and frontend checks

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

## Model
addMoreStuff