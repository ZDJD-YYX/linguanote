#!/usr/bin/env python3
"""Run dictionary importers. Korean data is curated seed loaded by build-db.mjs."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts" / "import"

for name in ("en_ecdict.py", "ja_jmdict.py"):
    print(f"--- running {name} ---")
    subprocess.run([sys.executable, str(SCRIPTS / name)], check=True, cwd=ROOT)

print("Done. Next: npm run db:build")
