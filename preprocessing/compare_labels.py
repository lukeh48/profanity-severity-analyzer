"""Compare auto-generated test labels against human-verified ground truth"""

import matplotlib.pyplot as plt
from pathlib import Path
import pandas as pd
from sklearn.metrics import cohen_kappa_score, f1_score


def main() -> None:
    # build file paths relative to this script so it works from any directory
    repo_root = Path(__file__).resolve().parent.parent
    auto_path = repo_root / "data" / "test_candidates.csv"
    human_path = repo_root / "data" / "test_verified.csv"

    # load both CSVs strictly as strings so blank flagged_phrase cells stay "" instead of turning into NaN
    auto = pd.read_csv(auto_path, dtype=str, keep_default_na=False)
    human = pd.read_csv(human_path, dtype=str, keep_default_na=False)

    # join the two files side by side using their unique ids
    merged = auto.merge(
        human,
        on=["sample_id", "source_id"],
        suffixes=("_auto", "_human"),
        validate="one_to_one",
    )

    # confirm all 120 rows matched 1-to-1 across both files and that every row in test_verified.csv was actually reviewed (TRUE)
    assert len(merged) == len(auto) == len(human), (
        f"ID mismatch: auto={len(auto)}, human={len(human)}, merged={len(merged)}"
    )
    assert (merged["label_verified_human"].str.strip().str.upper() == "TRUE").all(), (
        "All rows in data/test_verified.csv must have label_verified == TRUE."
    )

    # flag any row where the text itself changed during google sheets export/editing
    text_diffs = merged[merged["text_auto"] != merged["text_human"]]
    if not text_diffs.empty:
        print(f"WARNING: {len(text_diffs)} row(s) have slightly different text:")
        for _, row in text_diffs.iterrows():
            print(f"  sample_id={row['sample_id']}")
            print(f"    auto : {repr(row['text_auto'])}")
            print(f"    human: {repr(row['text_human'])}")
        print()

    # cast severity labels to integers for numeric comparison and metrics
    y_auto = merged["label_auto"].astype(int)
    y_human = merged["label_human"].astype(int)

    # compute exact-match boolean masks for label, context_type, and flagged_phrase.
    lbl_match = y_auto == y_human
    ctx_match = (
        merged["context_type_auto"].str.strip()
        == merged["context_type_human"].str.strip()
    )
    flg_match = (
        merged["flagged_phrase_auto"].str.strip()
        == merged["flagged_phrase_human"].str.strip()
    )

    # how often the auto labeler matched manual audit
    total = len(merged)
    print(f"Audited rows:       {total}")
    print(f"Label agreement:    {lbl_match.sum()}/{total} ({lbl_match.mean() * 100:.1f}%)")
    print(f"Context agreement:  {ctx_match.sum()}/{total} ({ctx_match.mean() * 100:.1f}%)")
    print(f"Phrase agreement:   {flg_match.sum()}/{total} ({flg_match.mean() * 100:.1f}%)")

    # cohen's kappa: agreement adjusted for random chance (1.0 = perfect, 0.0 = chance).
    # auto Macro F1: unweighted average F1 across classes 0-3 (treats rare class 3 equally)
    print(f"Cohen's kappa:      {cohen_kappa_score(y_human, y_auto):.3f}")
    print(f"Auto Macro F1:      {f1_score(y_human, y_auto, average='macro'):.3f}")

    # 4x4 confusion matrix showing where auto-labels shifted during manual audit
    print("\nLabel Confusion Matrix (rows=Auto, cols=Human):")
    print(pd.crosstab(y_auto.rename("Auto"), y_human.rename("Human"), margins=True))

    # label disagreement into 4 error buckets for report analysis
    fp_cleared = ((y_auto > 0) & (y_human == 0)).sum()     # auto flagged clean text as profane
    fn_missed = ((y_auto == 0) & (y_human > 0)).sum()      # auto missed profanity/slur
    downgraded = ((y_auto > y_human) & (y_human > 0)).sum()  # both profane, auto rated too high
    upgraded = ((y_auto < y_human) & (y_auto > 0)).sum()     # both profane, auto rated too low
    assert fp_cleared + fn_missed + downgraded + upgraded == (~lbl_match).sum()

    print("\nLabel Disagreement Breakdown:")
    print(f"  False positives cleared (>0 -> 0): {fp_cleared}")
    print(f"  Missed profanity/slurs  (0 -> >0): {fn_missed}")
    print(f"  Severity downgraded (>0 -> lower): {downgraded}")
    print(f"  Severity upgraded   (>0 -> higher): {upgraded}")

    # list every individual row whose label changed
    changed = merged[~lbl_match]
    print(f"\nChanged Label Rows ({len(changed)}):")
    cols = [
        "sample_id",
        "label_auto",
        "label_human",
        "context_type_auto",
        "context_type_human",
        "flagged_phrase_auto",
        "flagged_phrase_human",
    ]
    print(changed[cols].to_string(index=False))

# save 4x4 pre-modeling audit heatmap (auto-Labeler vs. human Ground Truth)
    cm = pd.crosstab(y_auto, y_human).reindex(index=range(4), columns=range(4), fill_value=0)
    class_labels = ["0: Clean", "1: Mild", "2: Strong", "3: Severe"]

    fig, ax = plt.subplots(figsize=(6.5, 5.2))
    im = ax.imshow(cm.values, cmap="Blues")

    ax.set_xticks(range(4))
    ax.set_yticks(range(4))
    ax.set_xticklabels(class_labels)
    ax.set_yticklabels(class_labels)
    ax.set_xlabel("Human-Verified Ground Truth (test_verified.csv)")
    ax.set_ylabel("Rule-Based Auto-Labeler (test_candidates.csv)")
    ax.set_title(
        f"Pre-Modeling Auto-Labeler Audit (n = {total})\n"
        f"Exact Agreement: {lbl_match.mean() * 100:.1f}% | Cohen's κ = {cohen_kappa_score(y_human, y_auto):.3f}"
    )

    thresh = cm.values.max() / 2
    for i in range(4):
        for j in range(4):
            val = cm.values[i, j]
            ax.text(
                j, i, str(val), ha="center", va="center",
                fontsize=12, fontweight="bold",
                color="white" if val > thresh else "black"
            )

    plt.colorbar(im, ax=ax, fraction=0.046, pad=0.04, label="Number of Segments")
    plt.tight_layout()
    chart_path = repo_root / "data" / "eda_charts" / "human_audit_heatmap.png"
    chart_path.parent.mkdir(parents=True, exist_ok=True)
    plt.savefig(chart_path, dpi=150)
    plt.close()
    print(f"\nSaved audit chart: {chart_path}")

if __name__ == "__main__":
    main()