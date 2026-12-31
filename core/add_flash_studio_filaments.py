"""Adds Creator 5 / 5 Pro filaments that Flash Studio has but OrcaSlicer's own repository doesn't (Generic PETG…)
to core/profiles.json. Run it after build_profiles.py. Filaments already in profiles.json are left alone.

Usage: python core/add_flash_studio_filaments.py SYSTEM_DIR
  SYSTEM_DIR  Flash Studio's presets: %APPDATA%\\Orca-Flashforge\\system (or a copy of it)
"""
import json, os, sys
if len(sys.argv) < 2: sys.exit(__doc__)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'profiles.json')
WANT = ['Generic PETG', 'Generic HS PETG', 'Generic PETG-CF', 'Generic ABS', 'Generic ASA', 'Generic HS PLA', 'Generic PLA-CF',
        'Flashforge PETG Basic', 'Flashforge PLA Sparkle', 'Flashforge PLA LW', 'Flashforge Elastic']
META = {'name', 'inherits', 'from', 'setting_id', 'instantiation', 'type', 'compatible_printers', 'compatible_printers_condition', 'compatible_prints', 'compatible_prints_condition', 'renamed_from', 'description', 'version', 'is_custom_defined', 'filament_id', 'base_id', 'include'}
# The two folders use some of the same names (fdm_filament_pet), so a preset's parents are looked for in its own folder first.
idx = {}
for v in ('Flashforge', 'OrcaFilamentLibrary'):
    idx[v] = {}
    for root, _, files in os.walk(os.path.join(sys.argv[1], v, 'filament')):
        for f in files:
            if not f.endswith('.json'): continue
            d = json.load(open(os.path.join(root, f), encoding='utf-8'), strict=False); idx[v][d['name']] = d
def resolve(name, v):
    if name not in idx[v]: v = 'OrcaFilamentLibrary'
    d = idx[v][name]; r = dict(resolve(d['inherits'], v)) if d.get('inherits') else {}
    r.update(d); return r
P = json.load(open(OUT)); base = P['filament_base']
full = {n: {**base, **d} for n, d in P['filament'].items()}
added = []
for end in ('C5', 'C5P'):
    for w in WANT:
        n = f'{w} @FF {end}'
        if n in full: continue
        r = resolve(n, 'Flashforge'); full[n] = {k: v for k, v in r.items() if k not in META}
        full[n]['filament_ids'] = [r.get('filament_id', '')]
        for p in P['printers']:
            if p['machine'] in r['compatible_printers'] and n not in p['filaments']: p['filaments'] = sorted(p['filaments'] + [n])
        added.append(n)
keep = {k: v for k, v in base.items() if all(k in d and d[k] == v for d in full.values())}
P['filament_base'] = keep
P['filament'] = {n: {k: v for k, v in d.items() if k not in keep} for n, d in full.items()}
open(OUT, 'w').write(json.dumps(P, separators=(',', ':')))
print(len(added), 'added:', ', '.join(added))
