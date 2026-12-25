"""python3 -m unittest discover tests"""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))
import build_bank as bb  # noqa: E402


def clue(category, value, date, text, round_="1"):
    return {
        "id": bb.clue_id(text, "x"), "round": round_, "value": str(value), "date": date,
        "category": category, "clue": text, "response": "x", "note": "",
    }


class CategoryKeys(unittest.TestCase):
    def test_near_identical_titles_match(self):
        for a, b in [
            ("U.S. CITIES", "AMERICAN CITIES"),
            ("THE MOVIES", "FAMOUS FILMS"),
            ("CATHEDRALS & CHURCHES", "Churches and Cathedrals"),
        ]:
            self.assertEqual(bb.category_key(a), bb.category_key(b))

    def test_different_subjects_and_wordplay_stay_apart(self):
        self.assertNotEqual(bb.category_key("U.S. CITIES"), bb.category_key("CITIES"))
        self.assertNotEqual(bb.category_key('"B" MOVIES'), bb.category_key("MOVIES"))
        self.assertNotEqual(bb.category_key("4-LETTER WORDS"), bb.category_key("5-LETTER WORDS"))


class Rows(unittest.TestCase):
    def test_same_row_before_and_after_values_doubled(self):
        self.assertEqual(bb.board_row(clue("A", 100, "1999-01-01", "q")), 1)
        self.assertEqual(bb.board_row(clue("A", 200, "2005-01-01", "q")), 1)
        self.assertEqual(bb.board_row(clue("A", 300, "1999-01-01", "q")), 3)

    def test_clues_off_the_board_are_ignored(self):
        self.assertIsNone(bb.board_row(clue("A", 100, "2005-01-01", "q")))
        self.assertIsNone(bb.board_row(clue("A", 400, "2005-01-01", "q", round_="2")))


class Build(unittest.TestCase):
    def test_needs_three_airings(self):
        dates = ["2010-01-01", "2011-01-01", "2012-01-01"]
        kept = [clue("KEPT", 200 * row, d, f"{d} {row}") for d in dates for row in (1, 2, 3)]
        dropped = [clue("DROPPED", 200 * row, d, f"no {d} {row}") for d in dates[:2] for row in (1, 2, 3)]
        files = bb.build(kept + dropped, parts=2, final_parts=1)
        self.assertEqual([entry[1] for entry in files["index.json"]], ["KEPT"])

    def test_picture_clues_are_recognised(self):
        self.assertTrue(bb.NEEDS_MEDIA.search("The bird seen here is one of these"))
        self.assertTrue(bb.NEEDS_MEDIA.search("Here's a look at this bridge"))
        self.assertFalse(bb.NEEDS_MEDIA.search("Where the buffalo roam, there is this state"))


if __name__ == "__main__":
    unittest.main()
