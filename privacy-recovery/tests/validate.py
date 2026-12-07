import json
from pathlib import Path
from jsonschema import Draft7Validator, FormatChecker
root = Path(__file__).resolve().parents[1]
schema = json.loads((root/'schemas/incident.json').read_text())
Draft7Validator.check_schema(schema)
v = Draft7Validator(schema, format_checker=FormatChecker())
rows = json.loads((root/'data/seed_incidents.json').read_text())
assert len({r['slug'] for r in rows}) == len(rows)
for r in rows:
    v.validate(r)
    assert r['is_published'] is False and r['review_status'] == 'NEEDS_REVIEW'
    ids = {x['id'] for x in r['sources']}
    assert len(ids) == len(r['sources'])
    for claim in r['claims'] + r['leaked_items'] + r['legal_actions'] + r['change_logs'] + [r['estimated_scale']]:
        assert set(claim['source_ids']) <= ids
    unsafe = dict(r, is_published=True)
    assert not v.is_valid(unsafe), 'Unapproved publication accepted'
print(f'PASS: {len(rows)} draft incidents, schema, references, publication guard')
