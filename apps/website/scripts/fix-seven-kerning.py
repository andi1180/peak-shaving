"""Setzt in den Report-Schriften die Unterschneidung „7" + „."/„,"/„…" (−256/2048) auf 0, sonst nichts.

Aufruf (fontTools nur lokal, keine Abhängigkeit im Repo):
  python3 -m venv /tmp/ft && /tmp/ft/bin/pip install fonttools
  /tmp/ft/bin/python apps/website/scripts/fix-seven-kerning.py apps/website/public/report-fonts/Inter-*.woff
Geprüft werden GPOS Lookup 0 und 1, je Subtable 2 (PairPos Format 2, Klassen nur „seven" bzw. comma/period/ellipsis);
gemessen trägt nur Lookup 1 die −256, Lookup 0 dort schon 0. Jeder andere Wert bricht ab, ohne zu speichern.
"""
import sys

from fontTools.ttLib import TTFont

SEVEN = {"seven"}
PUNCT = {"comma", "period", "ellipsis"}


def classes_of(class_def, glyphs):
    by_class = {}
    for glyph in glyphs:
        by_class.setdefault(class_def.classDefs.get(glyph, 0), set()).add(glyph)
    return by_class


def fix(path):
    font = TTFont(path)
    lookups = font["GPOS"].table.LookupList.Lookup
    changed = 0
    for index in (0, 1):
        sub = lookups[index].SubTable[2]
        if sub.LookupType == 9:
            sub = sub.ExtSubTable
        assert sub.Format == 2, f"{path}: Lookup {index} Subtable 2 ist nicht PairPos Format 2"
        coverage = set(sub.Coverage.glyphs)
        c1 = classes_of(sub.ClassDef1, coverage)
        c2 = classes_of(sub.ClassDef2, font.getGlyphOrder())
        k1 = [k for k, g in c1.items() if g == SEVEN]
        k2 = [k for k, g in c2.items() if g == PUNCT]
        assert len(k1) == 1 and len(k2) == 1, f"{path}: Klassen in Lookup {index} passen nicht"
        record = sub.Class1Record[k1[0]].Class2Record[k2[0]].Value1
        assert record.XAdvance in (-256, 0), f"{path}: Lookup {index} trägt {record.XAdvance}"
        if record.XAdvance == -256:
            record.XAdvance = 0
            changed += 1
    assert changed > 0, f"{path}: kein −256 gefunden (schon korrigiert?)"
    font.save(path)
    print(f"{path}: {changed} Werte auf 0")


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        fix(arg)
