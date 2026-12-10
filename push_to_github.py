"""
Carica su GitHub (docs/assets/<categoria>/original/<id>.jpg) le foto gia'
scaricate/ridimensionate in frontend_photos/, via Contents API diretta.
Usa lo stesso GITHUB_TOKEN gia' configurato in .env per live_server.py.
"""
import base64
import os
import sys
from pathlib import Path

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

GITHUB_TOKEN = os.environ["GITHUB_TOKEN"]
GITHUB_REPO = os.environ.get("GITHUB_REPO", "Marctie/Script-My-Nails-Professional")
GITHUB_BRANCH = os.environ.get("GITHUB_BRANCH", "master")

PHOTOS_DIR = ROOT / "frontend_photos"


def gh_headers():
    return {"Authorization": f"token {GITHUB_TOKEN}", "Accept": "application/vnd.github+json"}


def get_current_sha(path):
    url = f"https://api.github.com/repos/{GITHUB_REPO}/contents/{path}"
    r = requests.get(url, headers=gh_headers(), params={"ref": GITHUB_BRANCH}, timeout=20)
    if r.status_code == 404:
        return None
    r.raise_for_status()
    return r.json()["sha"]


def put_file(path, content_bytes, message, sha=None):
    url = f"https://api.github.com/repos/{GITHUB_REPO}/contents/{path}"
    payload = {
        "message": message,
        "content": base64.b64encode(content_bytes).decode("ascii"),
        "branch": GITHUB_BRANCH,
    }
    if sha:
        payload["sha"] = sha
    r = requests.put(url, headers=gh_headers(), json=payload, timeout=30)
    r.raise_for_status()
    return r.json()


results = []
for f in sorted(PHOTOS_DIR.glob("*.jpg")):
    category, pid = f.stem.split("__")
    gh_path = f"docs/assets/{category}/original/{pid}.jpg"
    content = f.read_bytes()
    sha = get_current_sha(gh_path)
    put_file(gh_path, content, f"Aggiorna foto {category} prodotto {pid} (foto cliente pubblicata)", sha)
    results.append((category, pid, "OK"))
    print(f"[{category}] {pid} -> {gh_path} aggiornato su GitHub")

print("\n=== RIEPILOGO ===")
for r in results:
    print(r)
print(f"\nTotale aggiornate: {len(results)}")
