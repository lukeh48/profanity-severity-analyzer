# Curated Profanity Severity Dataset

## Data Sources
1. **Jigsaw Toxic Comment Classification (`train.csv.zip`, 159,571 rows):** Primary text source. Excluded from Git due to file size (27.6 MB). Download from Kaggle (`jigsaw-toxic-comment-classification-challenge`) to reproduce `preprocessing/data_collection_and_preprocessing.ipynb`.
2. **Surge AI English Profanity List (`preprocessing/profanity_en.csv`, 1,598 rows):** Pre-rated English severity lexicon (`Mild`, `Strong`, `Severe`) and category annotations (via Kaggle `mathurinache/the-obscenity-list` / `surge-ai/profanity`), cleaned of Wikipedia false positives and supplemented with common mild terms (`damn`, `hell`, `crap`, `pissed`, etc.).

## Files
- `train.csv` — **4,880 rows** (1,220 per class, 0.86 MB). Balanced, cleaned, auto-labeled training set.
- `test_candidates.csv` — **120 rows** (30 per class, 0.02 MB). Leak-free held-out split (`0` overlapping `source_id` or `text` with `train.csv`) retained with its original automated labels for agreement auditing.
- `test_verified.csv` — **120 rows** (0.02 MB, `100%` `label_verified = True`). Human-audited version of `test_candidates.csv` used as ground truth for unbiased final model evaluation.
- `eda_charts/` — Class balance, word-length distribution, top flagged terms, and context breakdown charts.

## Schema
| Column | Type | Description |
| :--- | :--- | :--- |
| `sample_id` | int | Unique row identifier |
| `text` | str | Cleaned 4–45 word text segment |
| `label` | int | Severity class: `0` (No Profanity), `1` (Mild), `2` (Strong), `3` (Severe) |
| `source` | str | Origin dataset (`jigsaw`, later `whisper`) |
| `source_id` | str | Original record/video ID (used to prevent train/test leakage) |
| `flagged_phrase` | str | Verbatim matched terms in order of occurrence, separated by `; ` |
| `start_seconds` | float | Segment start timestamp (populated for Whisper audio transcripts) |
| `end_seconds` | float | Segment end timestamp (populated for Whisper audio transcripts) |
| `label_verified` | bool | `False` for auto-labeled rows; `True` after human audit |
| `context_type` | str | `none`, `exclamation_or_general`, `directed_at_person`, or `slur_or_hate` |

## Labeling & Context Rules
- **`0` (No Profanity):** No profane words or slurs. Includes ~20% non-profane toxic/insult rows (e.g., *"idiot"*, *"moron"*) as hard negatives so the classifier separates ordinary rudeness from profanity.
- **`1` (Mild):** Mild profanity used casually or as an exclamation.
- **`2` (Strong):** Strong explicit profanity, **or** mild profanity escalated when directed at a person (`insult == 1` or directed-insult phrasing).
- **`3` (Severe):** Slurs, identity-based hate speech, or severe explicit profanity.

## Model API Response Contract
```json
{
  "video_id": "dQw4w9WgXcQ",
  "duration": 487,
  "segments": [
    {
      "start_time": 12.4,
      "end_time": 14.1,
      "text": "oh s*** I forgot to hit record",
      "severity": "mild",
      "confidence": 0.91,
      "context": "exclamation"
    }
  ]
}
```

## Human-Verified Held-Out Test Set (`data/test_verified.csv`)

All 120 held-out rows (`sample_id` 4881–5000, zero overlap with `data/train.csv`) were manually verified (`label_verified = True`) against the project's 4-class severity and context labaeling rules.

* **Final Label Distribution:** `0` (No Profanity): **34** | `1` (Mild): **26** | `2` (Strong): **43** | `3` (Severe): **17**
* **Final Context Distribution:** `directed_at_person`: **43** | `none`: **34** | `exclamation_or_general`: **29** | `slur_or_hate`: **14**

### Auto-Labeler vs. Human Audit Agreement

To validate the weak-supervision pipeline used to label `data/train.csv`, `data/test_candidates.csv` (automated labels) was compared against `data/test_verified.csv` (human ground truth). Reproduce these metrics with:

```bash
python preprocessing/compare_labels.py