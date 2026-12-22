"""Builds data/connectivity.json: for every project, the distance to each major road and the drive to
five Mumbai destinations.

Road positions come from OpenStreetMap (pass the Overpass JSON of motorway and trunk ways with centres).
Drives come from the public OSRM routing service, which uses OpenStreetMap and knows nothing about traffic,
so its times are off-peak figures. Re-run this whenever projects.json changes.

    python3 scripts/make_connectivity.py <roads.json>
"""
import json, math, subprocess, sys, time

def km(a, b):
    p = math.pi / 180
    x = math.sin((b[0] - a[0]) * p / 2) ** 2 + math.cos(a[0] * p) * math.cos(b[0] * p) * math.sin((b[1] - a[1]) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))

# Which OpenStreetMap ways belong to which road.
def road_key(tags):
    refs = [r.strip() for r in tags.get('ref', '').split(';')]
    name = tags.get('name', '')
    if 'SPH' in refs or 'Sion' in name: return 'sion-panvel'
    if 'MPE' in refs: return 'expressway'
    if 'NH348A' in refs: return 'amra-marg'
    if 'NH48' in refs: return 'nh48'
    if 'NH348' in refs: return 'jnpt-road'
    return None

# Where a car joins Atal Setu on the Navi Mumbai side (ramp positions from OpenStreetMap).
ATAL_SETU_RAMPS = [(18.9374, 73.0324), (18.9449, 73.0248)]

# Mumbai destinations. Approximate points; the router snaps each to the nearest road.
DESTINATIONS = [
    ('csmt', 'CSMT and Fort', 18.9398, 72.8355),
    ('lower-parel', 'Lower Parel', 18.9953, 72.8302),
    ('dadar', 'Dadar', 19.0186, 72.8436),
    ('bkc', 'Bandra Kurla Complex', 19.0653, 72.8684),
    ('mumbai-airport', 'Mumbai airport, Terminal 2', 19.0979, 72.8742),
]

def crossing(coords, lon=72.975):
    """Latitude at which the route crosses Thane Creek, which tells us the bridge it used."""
    for (x1, y1), (x2, y2) in zip(coords, coords[1:]):
        if (x1 - lon) * (x2 - lon) <= 0 and x1 != x2:
            return y1 + (y2 - y1) * (lon - x1) / (x2 - x1)
    return None

def via(lat):
    if lat is None: return ''
    if lat < 19.02: return 'Atal Setu'
    if lat < 19.11: return 'Vashi bridge'
    return 'Airoli bridge'

def drive(a, b):
    url = f'https://router.project-osrm.org/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}?overview=full&geometries=geojson'
    for attempt in range(3):
        try:
            # curl rather than urllib: the python.org build on macOS ships without root certificates.
            raw = subprocess.run(['curl', '-s', '-m', '40', '-A', 'prototype-data-build', url], capture_output=True, text=True).stdout
            d = json.loads(raw)
            if d.get('code') == 'Ok':
                rt = d['routes'][0]
                return {'km': round(rt['distance'] / 1000, 1), 'min': int(round(rt['duration'] / 60 / 5) * 5),
                        'via': via(crossing(rt['geometry']['coordinates']))}
        except Exception as e:
            print('  retry', attempt, e, file=sys.stderr)
        time.sleep(3)
    return None

roads = {}
for e in json.load(open(sys.argv[1]))['elements']:
    k = road_key(e['tags'])
    if k and 'center' in e:
        roads.setdefault(k, []).append((e['center']['lat'], e['center']['lon']))
print({k: len(v) for k, v in roads.items()})

out = {}
for p in json.load(open('data/projects.json')):
    here = (p['lat'], p['lon'])
    r = {k: round(min(km(here, pt) for pt in pts), 1) for k, pts in roads.items()}
    r['atal-setu'] = round(min(km(here, pt) for pt in ATAL_SETU_RAMPS), 1)
    drives = []
    for key, name, lat, lon in DESTINATIONS:
        d = drive(here, (lat, lon))
        if d: drives.append({'to': key, 'name': name, **d})
        time.sleep(1.1)
    out[p['slug']] = {'roads': r, 'drives': drives}
    print(p['slug'], r, [(d['to'], d['km'], d['min'], d['via']) for d in drives])
json.dump({'built': time.strftime('%Y-%m-%d'), 'projects': out}, open('data/connectivity.json', 'w'), indent=1)
