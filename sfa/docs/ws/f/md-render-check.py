# Manual check (needs python3 markdown_it): render mdText output for hostile inputs in CommonMark mode and fail on any live link, image or tag.
# Usage: node -e "import('./src/report/text.js').then(m=>console.log(JSON.stringify(INPUTS.map(x=>m.mdText(x,400)))))" > /tmp/md.json ; python3 docs/ws/f/md-render-check.py /tmp/md.json
import json, re, sys
from markdown_it import MarkdownIt
outs = json.load(open(sys.argv[1])); md = MarkdownIt('commonmark'); bad = 0
for o in outs:
    h = md.render(o)
    if re.search(r'<(a|img|script|svg|iframe)\b|<!--', h): bad += 1; print('LIVE', repr(o), '->', h.strip()[:100])
print('checked', len(outs), 'live constructs:', bad); sys.exit(1 if bad else 0)
