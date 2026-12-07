#!/usr/bin/env python3
import re
import pathlib

p = pathlib.Path("CHANGELOG.md")
t = p.read_text()
t = re.sub(r"\n## \[Unreleased\].*?(?=\n## \[)", "", t, flags=re.DOTALL)
p.write_text(t)
