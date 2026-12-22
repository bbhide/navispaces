"""Builds the sample catalogue in data/. Every project here is invented.
Replace data/projects.json with real projects (same fields) before any public use.
Places come from OpenStreetMap (ODbL); coordinates of stations, schools and hospitals are real."""
import json, math, sys
raw = json.load(open(sys.argv[1]))['elements'] if len(sys.argv) > 1 else None

HARBOUR = {'Panvel', 'Khandeshwar', 'Mansarovar', 'Kharghar', 'CBD Belapur', 'Seawoods', 'Nerul', 'Juinagar', 'Sanpada', 'Vashi'}
URAN = {'Targhar', 'Baman-Dongri', 'Kharkopar'}

def pt(e):
    c = e.get('center') or e
    return round(c['lat'], 5), round(c['lon'], 5)

if raw:
    places, seen = [], set()
    for e in raw:
        t = e['tags']
        kind = t.get('amenity') if t.get('amenity') in ('school', 'college', 'hospital') else None
        mode = line = None
        if t.get('railway') == 'station':
            kind = 'station'
            # OpenStreetMap tags a few suburban stations as light rail, so the line is set by name instead.
            nm = t['name'].strip()
            if t.get('station') == 'subway':
                mode, line = 'metro', 'metro1'
            elif nm in HARBOUR:
                mode, line = 'rail', 'harbour'
            elif nm in URAN:
                mode, line = 'rail', 'uran'
            else:
                mode, line = 'rail', 'other'
        if t.get('shop') == 'mall':
            kind = 'mall'
        if not kind:
            continue
        name = t['name'].strip()
        if 'veterinar' in name.lower() or t.get('healthcare') == 'veterinary':
            continue  # tagged as hospitals in the source, but not for people
        if name == 'Panvel (Suburban)':
            continue
        lat, lon = pt(e)
        key = (kind, name.lower(), round(lat, 3), round(lon, 3))
        if key in seen or (kind, name.lower(), mode) in seen and kind == 'station':
            continue
        seen.add(key); seen.add((kind, name.lower(), mode))
        p = {'name': name, 'kind': kind, 'lat': lat, 'lon': lon}
        if mode: p['mode'] = mode; p['line'] = line
        places.append(p)
    json.dump(places, open('data/places.json', 'w'), ensure_ascii=False, indent=0)
    print(len(places), 'places')

R = dict(under='under-construction', ready='ready', new='new-launch')
# slug, name, developer, node, lat, lon, status, possession, towers, floors, rate, bhks, launch
rows = [
 ('sahyadri-greens-panvel','Sahyadri Greens','Kalinga Realty','panvel',18.9915,73.1262,'under','2028-06',4,22,11800,[1,2],'2024-06'),
 ('gadhi-riverside-panvel','Gadhi Riverside','Northbay Developers','panvel',18.9925,73.1118,'ready','2026-03',2,14,10400,[1,2],'2022-06'),
 ('karnala-heights-panvel','Karnala Heights','Tarang Group','panvel',19.0012,73.1210,'under','2027-12',3,27,12600,[2,3],'2024-01'),
 ('orion-parkside-panvel','Orion Parkside','Aarohan Spaces','panvel',19.0060,73.0990,'new','2029-12',5,34,13400,[2,3],'2026-06'),
 ('matheran-view-panvel','Matheran View Residences','Meridian Habitat','panvel',18.9865,73.1085,'under','2027-06',2,18,9800,[1,2],'2023-12'),
 ('parkline-residences-kharghar','Parkline Residences','Northbay Developers','kharghar',19.0528,73.0748,'under','2028-03',3,30,17800,[2,3],'2024-06'),
 ('hillcrest-kharghar','Hillcrest','Tarang Group','kharghar',19.0650,73.0760,'under','2027-09',4,24,15200,[1,2,3],'2023-12'),
 ('pandavkada-terraces-kharghar','Pandavkada Terraces','Kalinga Realty','kharghar',19.0390,73.0722,'ready','2025-11',2,16,16400,[2,3],'2022-01'),
 ('utsav-skyline-kharghar','Utsav Skyline','Aarohan Spaces','kharghar',19.0335,73.0635,'new','2030-03',2,42,19200,[2,3],'2026-09'),
 ('golf-meadow-kharghar','Golf Meadow Towers','Meridian Habitat','kharghar',19.0440,73.0795,'under','2028-09',3,21,14600,[1,2],'2025-01'),
 ('harbour-crest-ulwe','Harbour Crest','Savli Homes','ulwe',18.9788,73.0285,'under','2027-12',3,20,12900,[1,2],'2024-03'),
 ('runway-vista-ulwe','Runway Vista','Northbay Developers','ulwe',18.9742,73.0275,'new','2029-06',4,28,14200,[2,3],'2026-06'),
 ('setu-skyline-ulwe','Setu Skyline','Kalinga Realty','ulwe',18.9612,73.0168,'under','2028-03',2,24,13600,[2,3],'2024-09'),
 ('mangrove-court-ulwe','Mangrove Court','Tarang Group','ulwe',18.9885,73.0325,'ready','2026-06',2,13,11200,[1,2],'2022-09'),
 ('junction-homes-ulwe','Junction Homes','Savli Homes','ulwe',18.9690,73.0235,'under','2027-03',3,16,10900,[1,2],'2023-09'),
]
# Listings whose builder pays for the 3D building explorer.
TOUR3D = {'sahyadri-greens-panvel', 'orion-parkside-panvel', 'parkline-residences-kharghar',
          'pandavkada-terraces-kharghar', 'setu-skyline-ulwe'}
CARPET = {1: [418, 452], 2: [628, 702], 3: [934, 1068]}
AMEN = ['Clubhouse', 'Swimming pool', 'Gym', "Children's play area", 'Jogging track', 'Multipurpose hall',
        'Indoor games', 'Landscaped podium', 'Co-working lounge', 'EV charging', 'Rooftop deck', 'Senior citizens corner']
CHECKED = ['2026-12-18', '2026-12-15', '2026-12-19', '2026-12-11', '2026-11-06', '2026-12-17', '2026-12-09', '2026-12-16',
           '2026-12-20', '2026-12-12', '2026-12-18', '2026-12-14', '2026-12-10', '2026-12-19', '2026-12-13']

def months(a, b):
    ay, am = map(int, a.split('-')); by, bm = map(int, b.split('-'))
    out = []
    while (ay, am) <= (by, bm):
        out.append('%04d-%02d' % (ay, am)); am += 6
        if am > 12: ay += 1; am -= 12
    return out

projects = []
for i, (slug, name, dev, node, lat, lon, st, poss, towers, floors, rate, bhks, launch) in enumerate(rows):
    configs = []
    for b in bhks:
        for j, carpet in enumerate(CARPET[b][: (2 if b == 2 else 1 + (i % 2))]):
            c = carpet + (i * 7) % 23
            configs.append({'bhk': b, 'carpet': c, 'price': int(round(c * rate, -3)),
                            'rent': int(round(c * rate * (0.030 + 0.002 * (i % 4)) / 12, -2))})
    pts = months(launch, '2026-12')
    n = len(pts)
    growth = 0.07 + 0.01 * (i % 4)  # yearly, sample
    hist = [{'date': d, 'rate': int(round(rate / ((1 + growth) ** ((n - 1 - k) / 2)), -1))} for k, d in enumerate(pts)]
    projects.append({
        'slug': slug, 'name': name, 'developer': dev, 'node': node, 'lat': lat, 'lon': lon,
        'status': R[st], 'possession': poss, 'towers': towers, 'floors': floors,
        'units': towers * floors * (4 + i % 3), 'ratePerSqft': rate, 'configs': configs,
        'floorRise': 40 + 10 * (i % 4), 'floorRiseFrom': 5, 'parking': 300000 + 50000 * (i % 5),
        'otherCharges': 180000 + 30000 * (i % 6), 'maintenancePerSqft': 4 + (i % 3),
        'amenities': [AMEN[(i * 3 + k) % len(AMEN)] for k in range(6 + i % 3)],
        'reraNo': 'SAMPLE-P520000%05d' % (10417 + i * 631), 'priceHistory': hist,
        'priceSource': 'Sample data', 'lastChecked': CHECKED[i], 'sample': True,
        **({'tour3d': True} if slug in TOUR3D else {}),
    })
json.dump(projects, open('data/projects.json', 'w'), ensure_ascii=False, indent=1)

trend = {}
for node, (a, b) in {'panvel': (5600, 11400), 'kharghar': (8900, 16600), 'ulwe': (5200, 12800)}.items():
    g = (b / a) ** (1 / 9)
    trend[node] = [{'year': 2017 + k, 'rate': int(round(a * g ** k, -1))} for k in range(10)]
json.dump({'label': 'Sample series. Replace with ready-reckoner rates for the zone.', 'nodes': trend},
          open('data/locality-trend.json', 'w'), indent=1)
print(len(projects), 'projects;', sum(len(p['configs']) for p in projects), 'configs')
print([(p['name'], p['configs'][0]['price'], p['configs'][-1]['price']) for p in projects][:6])
