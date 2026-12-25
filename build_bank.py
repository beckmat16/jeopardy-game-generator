"""Turn a clue dataset into the small JSON files the page reads.

    python3 build_bank.py CLUES.tsv OUTPUT_DIR [--parts 16] [--final-parts 4] [--sample]

The TSV needs these columns: round, clue_value, category, comments, answer, question, air_date.
"answer" is the clue as read out and "question" is the correct response, as on the show.

A category is kept if it aired on three or more dates, counting near-identical titles as one.
Only the top three rows of the first round are kept, because those are the rows the game uses.
"""

import argparse
import collections
import csv
import hashlib
import json
import re
from pathlib import Path

# Clue values doubled on this date, so the $100 row became the $200 row.
VALUES_DOUBLED = "2001-11-26"

# Words that don't change what a category is about.
STOP_WORDS = set("the a an of in on and or for to at by from s with its some more all about little bit".split())
SOFT_WORDS = set("famous notable general miscellaneous assorted".split())
SYNONYMS = {
    "american": "us", "america": "us", "usa": "us",
    "movie": "film", "cinema": "film", "motion": "film", "picture": "film",
    "tv": "television", "sport": "sports", "author": "writer", "doctor": "dr",
    "geographic": "geography", "historic": "history", "historical": "history",
    "literary": "literature", "scientific": "science", "musical": "music",
    "president": "presidential", "bible": "biblical",
}

# Clues that relied on something shown or played on the air make no sense as text.
NEEDS_MEDIA = re.compile(
    r"""\b(?:seen|shown|heard)\ here | clue\ crew | \bpictured\b
      | \bhere\ (?:are|is)\ (?:these|this|one|a)\b | \bhere's\ an?\  | \bhere\s*[:.]?\s*$
      | \bthis\ (?:photo|picture|image|clip)\b | depiction\ of\ this
      | \byou(?:'re|\ are)?\ (?:see|seeing|looking\ at)\b
      | \[(?:audio|video|image|photo) | < | https?:
      | \(\w+\ (?:gives|presents|delivers|reads|reports|stands|shows)
      | on\ the\ monitor | seen\ on\ the\ map | plays?\s+in\ the\ background
      | (?:listen|hear)\s+(?:to\ this|the\ following)
      | ^\(?(?:Hi|Hello)[,!]?\ I'm""",
    re.IGNORECASE | re.VERBOSE,
)


def clean(text):
    text = text.replace('\\"', '"').replace("\\'", "'").replace("\\", "")
    return re.sub(r"\s+", " ", text).strip()


def singular(word):
    if word == "movies":
        return "movie"
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 4 and re.search(r"(ch|sh|x|ss)es$", word):
        return word[:-2]
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def category_key(title):
    """The same key for titles that mean the same thing, such as U.S. CITIES and AMERICAN CITIES."""
    title = title.upper()
    # Wordplay titles ("B" MOVIES, 5-LETTER WORDS) only match themselves, not lookalikes.
    if re.search(r'["_]|\d', title):
        return "x:" + re.sub(r'[^A-Z0-9"_ ]', "", title).strip()
    words = re.findall(r"[a-z0-9]+", re.sub(r"['’.]", "", title).lower())
    words = [SYNONYMS.get(w) or SYNONYMS.get(singular(w)) or singular(w) for w in words if w not in STOP_WORDS]
    words = [w for w in words if w not in SOFT_WORDS] or words
    return " ".join(sorted(set(words))) or "x:" + title


def short_hash(text, length):
    return hashlib.sha1(text.encode()).hexdigest()[:length]


def clue_id(clue, response):
    """Based on the wording, so a used clue stays used after the bank is rebuilt."""
    return short_hash(re.sub(r"[^a-z0-9]", "", (clue + response).lower()), 10)


def read_clues(path):
    with open(path, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f, delimiter="\t", quoting=csv.QUOTE_NONE):
            category, clue, response, note = (clean(row[k]) for k in ("category", "answer", "question", "comments"))
            if clue and response and not NEEDS_MEDIA.search(clue) and not NEEDS_MEDIA.search(note):
                yield {
                    "id": clue_id(clue, response), "round": row["round"], "value": row["clue_value"],
                    "date": row["air_date"], "category": category, "clue": clue, "response": response, "note": note,
                }


def board_row(clue):
    """1 for the top row of the first round and so on, or None for a clue that isn't on that board."""
    if clue["round"] != "1" or not clue["value"].isdigit():
        return None
    unit = 100 if clue["date"] < VALUES_DOUBLED else 200
    row, remainder = divmod(int(clue["value"]), unit)
    return row if remainder == 0 and 1 <= row <= 5 else None


def group_categories(clues):
    groups = collections.defaultdict(dict)
    seen = set()
    for clue in clues:
        row = board_row(clue)
        if row in (1, 2, 3) and clue["id"] not in seen:
            seen.add(clue["id"])
            groups[category_key(clue["category"])][clue["id"]] = {**clue, "row": row}
    return {key: list(group.values()) for key, group in groups.items()}


def top_row_airings(clues, since=""):
    """How many dates could supply a top-row clue, or 0 if the other rows can't be filled."""
    clues = [c for c in clues if c["date"] >= since]
    if not {2, 3} <= {c["row"] for c in clues}:
        return 0
    return len({c["date"] for c in clues if c["row"] == 1})


def build(clues, parts, final_parts):
    clues = list(clues)
    index = []
    files = {f"s{n}.json": [] for n in range(parts)}
    for key, group in group_categories(clues).items():
        titles = [title for title, _ in collections.Counter(c["category"] for c in group).most_common()]
        # "Take these in order" categories only work as a complete set.
        if top_row_airings(group) < 3 or any("IN ORDER" in t.upper() for t in titles):
            continue
        group.sort(key=lambda c: c["date"])
        group_id = short_hash(key, 8)
        dates = {c["date"] for c in group}
        index.append([
            group_id, titles[0], len(dates), int(max(dates)[:4]), titles[1:6],
            top_row_airings(group, VALUES_DOUBLED), top_row_airings(group, "2015"),
        ])
        rows = [
            [c["id"], c["row"], c["date"], c["clue"], c["response"], titles.index(c["category"])]
            + ([c["note"]] if c["note"] else [])
            for c in group
        ]
        files[f"s{int(group_id, 16) % parts}.json"].append([group_id, titles, rows])
    index.sort(key=lambda entry: -entry[2])
    files["index.json"] = index

    # Final Jeopardy categories rarely repeat, so any final can be picked.
    finals = {
        c["id"]: [c["id"], c["date"], c["category"], c["clue"], c["response"]] for c in clues if c["round"] == "3"
    }
    for n in range(final_parts):
        files[f"f{n}.json"] = [f for f in finals.values() if int(f[0][:4], 16) % final_parts == n]
    return files


def write_rows(path, rows):
    lines = (json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows)
    path.write_text("[\n" + ",\n".join(lines) + "\n]\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Turn a clue dataset into the files the page reads.")
    parser.add_argument("clues", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--parts", type=int, default=16, help="files to split the categories into")
    parser.add_argument("--final-parts", type=int, default=4, help="files to split the finals into")
    parser.add_argument("--sample", action="store_true", help="mark this as the sample set")
    args = parser.parse_args()

    files = build(read_clues(args.clues), args.parts, args.final_parts)
    args.output.mkdir(parents=True, exist_ok=True)
    for name, rows in files.items():
        write_rows(args.output / name, rows)
    meta = {"parts": args.parts, "finalParts": args.final_parts, "sample": args.sample}
    (args.output / "meta.json").write_text(json.dumps(meta) + "\n", encoding="utf-8")
    print(f"{len(files['index.json'])} categories written to {args.output}")


if __name__ == "__main__":
    main()
