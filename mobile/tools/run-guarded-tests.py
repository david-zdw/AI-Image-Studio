"""Windows checkout runner: one explicit file per external hard-limited Job. No fallback or retries."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

MOBILE = Path(__file__).resolve().parents[1]
FIELDS = ('tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo')

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--evidence', type=Path, required=True, help='fresh directory, one log per suite')
    p.add_argument('files', nargs='*', help='explicit test basenames; default: every *.test.mjs in mobile/test')
    args = p.parse_args()
    testdir = MOBILE / 'test'
    files = sorted(testdir.glob('*.test.mjs')) if not args.files else [testdir / f for f in args.files]
    guard = Path(os.environ.get('STUDIO_NODE_TEST_GUARD', ''))
    if (sys.platform != 'win32' or not guard.is_absolute() or not guard.is_file() or not files or len(set(files)) != len(files) or
            any(not f.is_file() or f.resolve().parent != testdir or not f.name.endswith('.test.mjs') for f in files)):
        print('Refusing to run: Windows guard or explicit local test file unavailable.', file=sys.stderr); return 125
    folder = args.evidence.resolve()
    folder.mkdir(parents=True, exist_ok=False)
    env = dict(os.environ, NODE_OPTIONS='--max-old-space-size=2048', NO_COLOR='1', PYTHONUTF8='1')
    # javac/java fixtures also execute inside the Job. Avoid the JDK reserving a heap based on host RAM.
    env.setdefault('JAVA_TOOL_OPTIONS', '-Xms16m -Xmx256m')
    env.pop('FORCE_COLOR', None)
    rows = []
    for f in files:
        log = folder / (f.name + '.log')
        start = time.monotonic()
        with log.open('xb') as out:
            rc = subprocess.run([sys.executable, str(guard), str(f.relative_to(MOBILE))], cwd=MOBILE, env=env,
                                stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, check=False).returncode
        raw = log.read_bytes(); text = raw.decode('utf-8', errors='replace')
        # Node versions may use spec or TAP. Retain raw evidence, require ALL six counters, never synthesize TAP.
        plain = re.sub(r'\x1b\[[0-9;]*m', '', text)
        counts = {}
        for field in FIELDS:
            hits = re.findall(r'(?m)^\s*(?:#|ℹ\ufe0f?)\s+' + field + r'\s+(\d+)\s*$', plain)
            if len(hits) == 1: counts[field] = int(hits[0])
        ok = (rc == 0 and len(counts) == len(FIELDS) and counts['tests'] > 0 and counts['tests'] == counts['pass'] and
              not any(counts[k] for k in FIELDS[2:]))
        rows.append(dict(file=f.name, log=log.name, sha256=hashlib.sha256(raw).hexdigest(), exitCode=rc,
                         seconds=round(time.monotonic() - start, 2), counts=counts, passed=ok))
        record = {'guard':guard.name,'guardSha256':hashlib.sha256(guard.read_bytes()).hexdigest(),
                  'nodeOptions':env['NODE_OPTIONS'],'limitBytes':2_000_000_000,'wallSeconds':60,'planned':len(files),'suites':rows}
        (folder / 'index.json').write_text(json.dumps(record, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
        print(f"{f.name}: {'PASS' if ok else 'FAIL'} ({counts.get('pass','?')}/{counts.get('tests','?')}, exit {rc})", flush=True)
        if rc in (124,125,137,130): return rc  # Do not restart after hitting a safety boundary.
    return 0 if all(r['passed'] for r in rows) else 1

if __name__ == '__main__':
    sys.exit(main())
