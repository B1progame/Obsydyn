"""Puts the translations in feed/tr/<language>.json into sentences.json.

To add sentences: add {"en": "..."} entries to sentences.json, add their translations to the files in
tr/ (English sentence -> translation), run `python feed/merge.py`, and push. Obsydyn fetches the file
once a day and keeps every sentence it has seen, so the collection on each PC only grows.
"""
import json, pathlib

here = pathlib.Path(__file__).parent
feed = json.loads((here / 'sentences.json').read_text(encoding='utf-8'))
for f in sorted((here / 'tr').glob('*.json')):
    lang, tr = f.stem, json.loads(f.read_text(encoding='utf-8'))
    for e in feed['sentences']:
        if e['en'] in tr:
            e[lang] = tr[e['en']]
(here / 'sentences.json').write_text(json.dumps(feed, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
missing = {l: sum(1 for e in feed['sentences'] if l not in e) for l in (f.stem for f in (here / 'tr').glob('*.json'))}
print(len(feed['sentences']), 'sentences; missing per language:', missing)
