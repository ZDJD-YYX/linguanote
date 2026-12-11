#!/usr/bin/env python3
"""Import ECDICT CSV into processed JSONL (Chinese glosses, exam tags)."""
import csv
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "scripts" / "dev-data" / "raw" / "ecdict.csv"
OUT = ROOT / "scripts" / "dev-data" / "processed" / "en.jsonl"

WORD_RE = re.compile(r"^[A-Za-z][A-Za-z' -]{0,39}$")
POS_RE = re.compile(
    r"^(n|vt|vi|v|adj|a|adv|ad|prep|conj|pron|num|art|int|interj|aux|abbr)\.\s+",
    re.IGNORECASE,
)

POS_MAP = {
    "n": "名词", "vt": "动词", "vi": "动词", "v": "动词",
    "adj": "形容词", "a": "形容词", "adv": "副词", "ad": "副词",
    "prep": "介词", "conj": "连词", "pron": "代词", "num": "数词",
    "art": "冠词", "int": "感叹词", "interj": "感叹词",
    "aux": "助动词", "abbr": "缩写",
}

TAG_MAP = {
    "zk": "中考", "gk": "高考", "cet4": "四级", "cet6": "六级",
    "ky": "考研", "toefl": "托福", "ielts": "雅思", "gre": "GRE",
}

CATEGORY_RULES = [
    ("名词", "noun"), ("动词", "verb"), ("形容词", "adj"), ("副词", "adv"),
]


def parse_senses(translation: str):
    senses = []
    seen = set()
    translation = translation.replace("\\n", "\n").replace("\\r", " ")
    for raw_line in translation.replace("\r", "\n").split("\n"):
        line = raw_line.strip()
        if not line:
            continue
        pos = ""
        if line.startswith("[网络]"):
            pos = "网络释义"
            line = line.replace("[网络]", "", 1).strip()
        else:
            match = POS_RE.match(line)
            if match:
                pos = POS_MAP.get(match.group(1).lower(), "")
                line = line[match.end():].strip()
        if not line:
            continue
        key = (pos, line)
        if key in seen:
            continue
        seen.add(key)
        senses.append({"pos": pos, "gloss": line[:220]})
        if len(senses) >= 5:
            break
    return senses


def main() -> None:
    if not SRC.exists():
        raise SystemExit(f"missing source: {SRC}")
    OUT.parent.mkdir(parents=True, exist_ok=True)

    ranked = {}
    total = 0
    for row in csv.DictReader(SRC.open(encoding="utf-8")):
        total += 1
        word = (row.get("word") or "").strip()
        translation = (row.get("translation") or "").strip()
        if not translation or not WORD_RE.match(word) or len(word.split()) > 4:
            continue
        tag = (row.get("tag") or "").strip()
        collins = int(row.get("collins") or 0)
        oxford = int(row.get("oxford") or 0)
        frq = int(row.get("frq") or 0)
        bnc = int(row.get("bnc") or 0)
        ranks = [n for n in (frq, bnc) if n > 0]
        rank = min(ranks) if ranks else 999999
        if not tag and collins == 0 and oxford == 0 and rank > 60000:
            continue

        senses = parse_senses(translation)
        if not senses:
            continue
        pos_tags = []
        for sense in senses:
            if sense["pos"] and sense["pos"] not in pos_tags:
                pos_tags.append(sense["pos"])
        pos_cats = [cat for zh, cat in CATEGORY_RULES if zh in pos_tags]
        exam_tags = [label for code, label in TAG_MAP.items() if code in tag.split()]

        key = word.lower()
        item = {
            "lang": "en",
            "headword": word,
            "reading": "",
            "romaji": "",
            "ipa": (row.get("phonetic") or "").strip(),
            "pos_tags": pos_tags,
            "pos_cats": pos_cats or ["other"],
            "exam_tags": exam_tags,
            "freq_rank": rank,
            "source": "ECDICT",
            "senses": [
                {"pos": s["pos"], "gloss": s["gloss"], "lang": "zh"} for s in senses
            ],
            "examples": [],
        }
        current = ranked.get(key)
        if current is None or item["freq_rank"] < current["freq_rank"]:
            ranked[key] = item

    items = sorted(ranked.values(), key=lambda x: (x["freq_rank"], x["headword"]))
    with OUT.open("w", encoding="utf-8") as fh:
        for item in items:
            fh.write(json.dumps(item, ensure_ascii=False) + "\n")
    print(f"ECDICT rows={total} imported={len(items)} -> {OUT}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
