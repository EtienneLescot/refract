"""Refract's synchronous prepare and cleanup hooks. The owner is run.py."""

import json
import os
from pathlib import Path
import sys
import time
import uuid


def main(action):
    session = os.getenv("REFRACT_DESKTOP_RUN")
    if not session:
        raise SystemExit("Start this example with examples/capture-desktop/run.py")
    folder = Path(session)
    ticket = folder / uuid.uuid4().hex
    request = {"action": action, "id": os.environ["REFRACT_STATE_ID"]}
    if action == "prepare":
        source = Path(os.environ["REFRACT_STATE_FILE"])
        request["state"] = json.loads(source.read_text(encoding="utf-8-sig"))

    # Rename only after the payload is complete. Each call waits on its own reply.
    ticket.write_text(json.dumps(request), encoding="utf-8")
    ticket.replace(ticket.with_suffix(".request"))
    reply = ticket.with_suffix(".reply")
    deadline = time.monotonic() + 10
    while not reply.exists():
        if not folder.exists() or time.monotonic() >= deadline:
            raise SystemExit(f"The test window did not acknowledge {action}")
        time.sleep(0.02)
    if action == "prepare":
        target = int(reply.read_text(encoding="ascii"))
        if target <= 0:
            raise SystemExit("Expected a mapped test window")
        Path(os.environ["REFRACT_TARGET_FILE"]).write_text(str(target), encoding="ascii")


if __name__ == "__main__":
    main(sys.argv[1])
