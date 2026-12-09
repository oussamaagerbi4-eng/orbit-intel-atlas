"""Refresh the offline history snapshot from saved Git commits; never read file contents."""
import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path


def git(*args):
    return subprocess.check_output(['git', *args], text=True).strip()


entries = []
for commit in git('rev-list', '--date-order', 'HEAD').splitlines():
    fields = git('show', '-s', '--format=%h%x00%cI%x00%s%x00%P', commit).split('\0')
    short, date, subject, parents = fields
    if parents:
        files = git('diff', '--name-only', parents.split()[0], commit).splitlines()
    else:
        files = git('ls-tree', '-r', '--name-only', commit).splitlines()
    entries.append({'id': commit, 'shortId': short, 'date': date, 'subject': subject,
                    'merge': len(parents.split()) > 1, 'files': files})
entries.sort(key=lambda entry: entry['date'] and datetime.fromisoformat(entry['date']), reverse=True)
Path('src/lib/change-history.json').write_text(json.dumps({
    'capturedAt': datetime.now(timezone.utc).isoformat(), 'entries': entries,
}, ensure_ascii=False, indent=2) + '\n')
