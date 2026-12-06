"""Runs prathamk11/amazon-settlement-reviewer (cloned at /tmp/ext, commit recorded in the output) over every settlement file under the given dirs.
Resumable cache keyed by sha256 of the file bytes. Local only: the reviewer has no network code; this script does not touch the network.
usage: python3 run_settlement_reviewer.py OUT.json TIMEBUDGET_SECONDS DIR [DIR ...]"""
import sys, json, time, hashlib, os, glob, subprocess, logging
sys.path.insert(0, '/tmp/ext/amazon-settlement-reviewer'); logging.disable(logging.CRITICAL)
from src.parser import load_settlement
from src.analyzer import analyze
out, budget, dirs = sys.argv[1], float(sys.argv[2]), sys.argv[3:]
cache = json.load(open(out)) if os.path.exists(out) else {'repo': 'prathamk11/amazon-settlement-reviewer', 'commit': subprocess.check_output(['git', '-C', '/tmp/ext/amazon-settlement-reviewer', 'rev-parse', 'HEAD']).decode().strip(), 'files': {}}
t0 = time.time(); todo = 0
for d in dirs:
    for p in sorted(glob.glob(d + '/**/*.tsv', recursive=True)):
        if p.endswith('preview.tsv'): continue
        h = hashlib.sha256(open(p, 'rb').read()).hexdigest()
        if h in cache['files']: continue
        if time.time() - t0 > budget: todo += 1; continue
        try:
            parsed = load_settlement(__import__('pathlib').Path(p)); res = analyze(parsed)
            cache['files'][h] = {'ok': True, 'problems': [str(x) for x in parsed.problems], 'findings': [f.to_dict() for f in res.findings]}
        except Exception as e:
            cache['files'][h] = {'ok': False, 'error': str(e)[:200], 'problems': [], 'findings': []}
json.dump(cache, open(out, 'w')); print('cached', len(cache['files']), 'remaining', todo)
