import json
import os
from pathlib import Path

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

GITHUB_TOKEN = os.environ["GITHUB_TOKEN"]
GITHUB_REPO = os.environ.get("GITHUB_REPO", "Marctie/Script-My-Nails-Professional")
GITHUB_BRANCH = os.environ.get("GITHUB_BRANCH", "master")

headers = {"Authorization": f"token {GITHUB_TOKEN}", "Accept": "application/vnd.github+json"}
url = f"https://api.github.com/repos/{GITHUB_REPO}/contents/queue"
r = requests.get(url, headers=headers, params={"ref": GITHUB_BRANCH}, timeout=20)
if r.status_code == 404:
    print("Coda vuota (cartella queue/ non esiste).")
else:
    r.raise_for_status()
    files = [f for f in r.json() if f["name"].endswith(".json")]
    print(f"Voci in coda ora: {len(files)}")
    for f in files:
        print(" -", f["name"])
