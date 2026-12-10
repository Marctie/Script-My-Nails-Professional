import base64
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "app"))

import live_server as ls  # noqa: E402

QUEUE_DIR = ROOT / "recovered_queue"

files = sorted(QUEUE_DIR.glob("*.json"), key=lambda p: int(p.stem.rsplit("_", 1)[1]))

# Keep only the LAST submission per (category, product_id) — a later resubmission
# by the client supersedes an earlier one for the same product.
latest = {}
for f in files:
    payload = json.loads(f.read_text(encoding="utf-8"))
    key = (payload["category"], str(payload["product_id"]))
    latest[key] = (f, payload)

print(f"Voci totali recuperate: {len(files)} -> uniche da pubblicare: {len(latest)}")

results = []
for (category, product_id), (f, payload) in sorted(latest.items(), key=lambda kv: int(kv[1][0].stem.rsplit("_", 1)[1])):
    status = payload.get("status")
    image_bytes = None
    if payload.get("image_base64"):
        image_bytes = base64.b64decode(payload["image_base64"])
    print(f"--- Elaboro {f.name} (category={category}, product_id={product_id}, status={status}) ---")
    ok = ls.process_choice(category, product_id, status, image_bytes, payload.get("image_mime", ""))
    results.append((f.name, ok))
    time.sleep(1)

print("\n=== RISULTATI ===")
for name, ok in results:
    print(name, "OK" if ok else "FALLITO")

failed = [n for n, ok in results if not ok]
if failed:
    print(f"\n{len(failed)} FALLITE:", failed)
else:
    print("\nTutte pubblicate con successo.")
