#!/usr/bin/env python3
"""Import JMdict simplified JSON into processed JSONL (English glosses)."""
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "scripts" / "dev-data" / "raw"
OUT = ROOT / "scripts" / "dev-data" / "processed" / "ja.jsonl"

FULL = RAW / "jmdict-eng-full.json.zip"
COMMON = RAW / "jmdict-eng-common.json.zip"

POS_LABEL = {
    "n": "名詞", "n-adv": "名詞", "n-t": "名詞", "pn": "代名詞", "num": "数詞",
    "vs": "名詞", "vs-i": "動詞", "vs-s": "動詞",
    "adj-i": "形容詞", "adj-na": "形容動詞", "adj-no": "形容詞",
    "adv": "副詞", "adv-to": "副詞", "prt": "助詞", "conj": "接続詞",
    "int": "感動詞", "exp": "表現", "pref": "接頭辞", "suf": "接尾辞",
    "aux": "助動詞", "aux-v": "助動詞", "aux-adj": "助動詞",
}


def pos_label(code: str) -> str:
    if code in POS_LABEL:
        return POS_LABEL[code]
    if code.startswith("v"):
        return "動詞"
    if code.startswith("adj"):
        return "形容詞"
    if code.startswith("n"):
        return "名詞"
    if code.startswith("adv"):
        return "副詞"
    return ""


def pos_cat(label: str) -> str:
    if label in ("名詞", "代名詞", "数詞"):
        return "noun"
    if label in ("動詞", "助動詞"):
        return "verb"
    if label in ("形容詞", "形容動詞"):
        return "adj"
    if label == "副詞":
        return "adv"
    return "other"


def pick(entries):
    if not entries:
        return None
    common = [e for e in entries if e.get("common")]
    return (common or entries)[0]


def main() -> None:
    archive = FULL if FULL.exists() else COMMON
    if not archive.exists():
        raise SystemExit(f"missing source: {FULL} or {COMMON}")
    with zipfile.ZipFile(archive) as zf:
        name = next(n for n in zf.namelist() if n.endswith(".json"))
        with zf.open(name) as fh:
            data = json.load(fh)

    words = data["words"]
    parsed = []
    for index, entry in enumerate(words):
        kanji = entry.get("kanji") or []
        kana = entry.get("kana") or []
        head = pick(kanji)
        reading = pick(kana)
        headword = (head or {}).get("text") or (reading or {}).get("text") or ""
        reading_text = (reading or {}).get("text") or ""
        if not headword:
            continue
        senses = entry.get("sense") or entry.get("senses") or []
        sense_items = []
        pos_tags = []
        pos_codes = []
        for sense in senses[:4]:
            glosses = [
                g.get("text", "").strip()
                for g in (sense.get("gloss") or [])
                if g.get("lang") == "eng" and g.get("text")
            ]
            if not glosses:
                continue
            labels = []
            for code in sense.get("partOfSpeech") or []:
                if code not in pos_codes:
                    pos_codes.append(code)
                label = pos_label(code)
                if label and label not in labels:
                    labels.append(label)
            for label in labels:
                if label not in pos_tags:
                    pos_tags.append(label)
            sense_items.append({
                "pos": labels[0] if labels else "",
                "gloss": "; ".join(glosses[:3])[:220],
                "lang": "en",
            })
        if not sense_items:
            continue
        is_common = any(k.get("common") for k in kanji) or any(k.get("common") for k in kana)
        cats = []
        for label in pos_tags:
            cat = pos_cat(label)
            if cat != "other" and cat not in cats:
                cats.append(cat)
        parsed.append({
            "lang": "ja",
            "headword": headword,
            "reading": reading_text,
            "romaji": "",
            "ipa": "",
            "pos_tags": pos_tags,
            "pos_cats": cats or ["other"],
            "pos_codes": pos_codes,
            "exam_tags": ["常用"] if is_common else [],
            "freq_rank": index,
            "source": "JMdict",
            "senses": sense_items,
            "examples": [],
            "_common": is_common,
        })

    parsed.sort(key=lambda x: (not x["_common"], x["freq_rank"]))
    items = []
    seen = set()
    for item in parsed:
        key = (item["headword"], item["reading"])
        if key in seen:
            continue
        seen.add(key)
        item.pop("_common", None)
        item["freq_rank"] = len(items)
        items.append(item)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with OUT.open("w", encoding="utf-8") as fh:
        for item in items:
            fh.write(json.dumps(item, ensure_ascii=False) + "\n")
    print(f"JMdict source={archive.name} entries={len(words)} imported={len(items)} -> {OUT}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
