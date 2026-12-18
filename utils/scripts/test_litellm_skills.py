import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
SKILLS = ROOT / "src" / "skills"

EXPECTED_SKILLS = {
    "powerlifting-stats",
    "powerlifting-math",
}

KEBAB_CASE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def parse_skill(name):
    path = SKILLS / name / "SKILL.md"
    assert path.exists(), "missing skill " + name
    text = path.read_text(encoding="utf-8")
    assert text.startswith("---\n"), "missing frontmatter start in " + name
    parts = text.split("---\n", 2)
    assert len(parts) == 3, "malformed frontmatter in " + name
    declared = {}
    for line in parts[1].strip().splitlines():
        if ": " in line:
            key, value = line.split(": ", 1)
            declared[key.strip()] = value.strip()
    return declared, parts[2]


class LiteLLMSkillsTest(unittest.TestCase):
    def test_skill_inventory_is_complete(self):
        found = {path.parent.name for path in SKILLS.glob("*/SKILL.md")}
        self.assertEqual(EXPECTED_SKILLS, found)

    def test_every_skill_has_valid_frontmatter_and_bounded_body(self):
        for path in sorted(SKILLS.glob("*/SKILL.md")):
            directory = path.parent.name
            declared, body = parse_skill(directory)
            self.assertEqual(declared.get("name"), directory, str(path))
            self.assertRegex(declared.get("name", ""), KEBAB_CASE, str(path))
            self.assertTrue(declared.get("description", "").strip(), str(path))
            stripped = body.strip()
            self.assertTrue(stripped, str(path) + " has an empty body")
            self.assertLess(len(body.encode("utf-8")), 20_000, str(path))

    def test_powerlifting_stats_anchors(self):
        _, body = parse_skill("powerlifting-stats")
        for anchor in (
            "analytics.weekly",
            "analytics.lifetime",
            "analytics.compare",
            "analyze_progression",
            "analyze_rpe_drift",
            "analyze_powerlifting_stats",
            "powerlifting_ranking_percentile",
            "Theil-Sen",
            "Kendall",
            "MAD",
            "load_type",
            "90th percentile",
            "decoupling_fatigue_dominant",
            "Pearson",
            "Spearman",
            "lift_transfer",
            "MIN_POOL = 10",
        ):
            self.assertIn(anchor, body)

    def test_powerlifting_math_anchors(self):
        _, body = parse_skill("powerlifting-math")
        for anchor in (
            "estimate_1rm",
            "pct_of_max",
            "calculate_dots",
            "lb_to_kg",
            "kg_to_lb",
            "ipf_weight_classes",
            "days_until",
            "calculate_attempts",
            "RoundToEven",
            "IPF GL",
            "Wilks",
            "SR_narrow",
            "SR_broad",
            "INOL",
            "ACWR",
            "Banister",
            "Readiness",
            "PRR",
            "Compliance",
        ):
            self.assertIn(anchor, body)


if __name__ == "__main__":
    unittest.main()
