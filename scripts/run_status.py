"""Write status/last-run.json so every run leaves a readable trace in the repository."""

import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

outcome = sys.argv[1] if len(sys.argv) > 1 else "unknown"
log = Path("pipeline.log").read_text(errors="replace") if Path("pipeline.log").exists() else ""
log = re.sub(r"sk-or-[A-Za-z0-9_-]+", "[redacted]", log)
meta = {}
mp = Path("web/public/data/meta.json")
if mp.exists():
    try:
        meta = json.loads(mp.read_text())
    except json.JSONDecodeError:
        pass
status = {
    "finished_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    "pipeline": outcome,
    "as_of": meta.get("as_of"),
    "synthetic": meta.get("synthetic"),
    "sources": meta.get("sources"),
    "notes": meta.get("notes"),
    "run": f"{os.environ.get('GITHUB_SERVER_URL', '')}/{os.environ.get('GITHUB_REPOSITORY', '')}/actions/runs/{os.environ.get('GITHUB_RUN_ID', '')}",
    "log_tail": log.splitlines()[-40:],
}
Path("status").mkdir(exist_ok=True)
Path("status/last-run.json").write_text(json.dumps(status, indent=2) + "\n")
print(json.dumps({k: v for k, v in status.items() if k != "log_tail"}, indent=2))
