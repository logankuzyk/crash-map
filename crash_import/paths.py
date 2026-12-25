"""Where the data is kept: outside the repo, so git and worktree clean-ups can't touch it."""

import os
import subprocess
from pathlib import Path


def data_dir() -> Path:
    """`crash-map-data` beside the main checkout, whichever worktree this runs in."""
    chosen = os.environ.get("CRASH_MAP_DATA")
    if chosen:
        return Path(chosen).expanduser().resolve()
    git_dir = subprocess.run(
        ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
        cwd=Path(__file__).parent,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    return Path(git_dir).parent.parent / "crash-map-data"
