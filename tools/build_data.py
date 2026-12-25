"""Build data/*.json from OpenStreetMap. Needs shapely.
usage: build_data.py [port_arthur_raw.json groves_raw.json context_raw.json]   (downloads from Overpass if omitted)
"""
import json, math, re, sys, urllib.parse, urllib.request
from collections import defaultdict
from pathlib import Path
from shapely.geometry import LineString, Polygon, MultiLineString, box, mapping, shape
from shapely.ops import polygonize, unary_union, linemerge

OUT = Path(__file__).resolve().parent.parent / "data"
BB = (29.60, -94.20, 30.06, -93.75)
b = ",".join(map(str, BB))
CITIES = {"port-arthur": "Port Arthur", "groves": "Groves"}
q_streets = lambda name: f'''[out:json][timeout:120];
area["name"="{name}"]["boundary"="administrative"]["admin_level"="8"]["wikipedia"~"Texas"]->.a;
rel["name"="{name}"]["boundary"="administrative"]["admin_level"="8"]["wikipedia"~"Texas"];out geom;
way["highway"]["name"](area.a);out tags geom;
way["highway"~"^(motorway|trunk|primary|secondary)$"]["ref"][!"name"](area.a);out tags geom;'''
Q_CONTEXT = f'''[out:json][timeout:120];
(way["natural"="water"]({b});rel["natural"="water"]({b});
way["leisure"~"^(park|golf_course|nature_reserve)$"]({b});rel["leisure"~"^(park|golf_course|nature_reserve)$"]({b});
way["natural"="coastline"](29.55,-94.25,30.10,-93.70););out geom;'''

def overpass(q):
    req = urllib.request.Request("https://overpass-api.de/api/interpreter",
        urllib.parse.urlencode({"data": q}).encode(), {"User-Agent": "street-quiz/1.0"})
    return json.load(urllib.request.urlopen(req, timeout=180))

if len(sys.argv) == 4:
    *raws, ctx = (json.load(open(p))["elements"] for p in sys.argv[1:])
else:
    raws, ctx = [overpass(q_streets(n))["elements"] for n in CITIES.values()], overpass(Q_CONTEXT)["elements"]

pts = lambda g: [(p["lon"], p["lat"]) for p in g if p]
def area_of(el):
    if el["type"] == "way":
        c = pts(el["geometry"])
        return Polygon(c).buffer(0) if len(c) > 3 else Polygon()
    def ring(inner):
        ls = [LineString(pts(m["geometry"])) for m in el["members"]
              if m["type"] == "way" and m.get("geometry") and (m["role"] == "inner") == inner]
        return unary_union(list(polygonize(unary_union(ls)))) if ls else Polygon()
    return ring(False).difference(ring(True)).buffer(0)

def miles(g):
    t = 0
    for l in getattr(g, "geoms", [g]):
        for (x1, y1), (x2, y2) in zip(l.coords, l.coords[1:]):
            k = math.cos(math.radians((y1 + y2) / 2))
            t += math.hypot((x2 - x1) * k, y2 - y1) * 69.0934
    return t

ABBR = dict(AVENUE="AVE", STREET="ST", DRIVE="DR", LANE="LN", ROAD="RD", BOULEVARD="BLVD", COURT="CT",
            PLACE="PL", CIRCLE="CIR", HIGHWAY="HWY", FREEWAY="FWY", PARKWAY="PKWY", TRAIL="TRL", COVE="CV",
            WAY="WAY", CAUSEWAY="CAUSEWAY", EXTENSION="EXT", TRIANGLE="TRIANGLE", CIRCUIT="CIRCUIT")
# Clear misspellings in the source data
FIX = {"LOUISANA": "LOUISIANA", "MISSISIPPI": "MISSISSIPPI", "CHAMPIONNS": "CHAMPIONS",
       "RIOGRANDE": "RIO GRANDE", "MARION ANDERSON": "MARIAN ANDERSON"}
# Extra spellings people will type, by clean key
ALSO = {"PROCTER": ["PROCTOR"], "MARIANANDERSON": ["MARIONANDERSON"], "BREKENRIDGE": ["BRECKENRIDGE"],
        "PICADILLY": ["PICCADILLY"], "SALSBURY": ["SALISBURY"], "AYESHIRE": ["AYRSHIRE"],
        "MARTINLUTHERKINGJR": ["MLK", "MLKJR", "MARTINLUTHERKING", "MARTINLUTHERKINGJUNIOR"],
        "REVERENDDOCTORRANSOMHOWARD": ["RANSOMHOWARD", "REVRANSOMHOWARD", "REVDRRANSOMHOWARD", "DRRANSOMHOWARD",
                                       "DOCTORRANSOMHOWARD", "REVERENDRANSOMHOWARD", "REVERENDDRRANSOMHOWARD"],
        "SGTLUCIENADAMS": ["LUCIENADAMS", "SERGEANTLUCIENADAMS"], "TBELLISON": ["ELLISON"], "HOMILLS": ["HOMILLS"],
        "DDLEVEE": [], "GULFSTATESUTILITIES": ["GULFSTATES"], "JOELOUIS": [], "STILWELL": ["STILLWELL"]}
squash = lambda s: re.sub(r"[^0-9A-Z]", "", s.upper())
DIRS = ("NORTH ", "SOUTH ", "EAST ", "WEST ")

def names(raw):
    """-> (display, clean, clean-with-direction or None)"""
    n = raw.upper().replace(".", "").replace("'", "")
    for a, z in FIX.items(): n = re.sub(rf"\b{a}\b", z, n)
    w = n.split()
    hw = re.search(r"\b(?:HIGHWAY|FM|FARM ROAD) (\d+)\b", n)
    disp = " ".join(w[:-1] + [ABBR.get(w[-1], w[-1])]) if len(w) > 1 else n
    if hw:
        return disp.replace("HIGHWAY", "HWY"), "HWY" + hw[1], None
    base = " ".join(w[:-1]) if len(w) > 1 and w[-1] in ABBR else n
    had_suffix = base != n
    if base.startswith("AVENUE ") : base = base[7:]
    d = next((x for x in DIRS if base.startswith(x)), None)
    if d and had_suffix: return disp, squash(base[len(d):]), squash(base)
    return disp, squash(base), None

OUT.mkdir(exist_ok=True)
dump = lambda n, o: (OUT / n).write_text(json.dumps(o, separators=(",", ":")))

# Both cities' streets, so a road just over the line can be seen from the other side
every_way = {e["id"]: e for raw in raws for e in raw if e["type"] == "way"}.values()
BORDER = .0004     # about 40 m
BORDER_MILES = .5  # a road that follows the city limit this far belongs to both cities

def way_name(t):
    if "name" in t: return t["name"]
    m = re.search(r"\b(?:TX|US|FM|SH) (\d+)\b", t.get("ref", ""))   # highways tagged only by number
    return f"Highway {m[1]}" if m else None

def build(slug, streets_raw):
    city = area_of(next(e for e in streets_raw if e["type"] == "relation"))
    near = city.buffer(BORDER)
    along = defaultdict(float)
    for e in every_way:
        if n := way_name(e["tags"]):
            l = LineString(pts(e["geometry"])); along[names(n)[0]] += miles(l.intersection(near).difference(city))
    border = {n for n, m in along.items() if m >= BORDER_MILES}
    print("runs along the city line:", {n: round(along[n], 2) for n in border})
    groups = defaultdict(lambda: dict(lines=[], total=0))
    for e in every_way:
        if e["type"] != "way" or e["tags"]["highway"] in ("footway", "cycleway", "path", "steps", "proposed", "construction") or not way_name(e["tags"]): continue
        l = LineString(pts(e["geometry"]))
        disp, clean, directed = names(way_name(e["tags"]))
        g = groups[disp]; g.update(clean=clean, directed=directed); g["total"] += miles(l)
        c = l.intersection(near if disp in border else city)
        g["lines"] += [x for x in getattr(c, "geoms", [c]) if x.geom_type == "LineString" and miles(x) > 0.003]

    feats = []
    for disp, g in sorted(groups.items()):
        if not g["lines"]: continue
        m = sum(map(miles, g["lines"]))
        if m < 0.01 or (m < 0.06 and m / g["total"] < 0.3):   # neighbour-city street that only grazes the line
            print("dropped (outside city):", disp, round(m, 3)); continue
        merged = linemerge(g["lines"]) if len(g["lines"]) > 1 else g["lines"][0]
        ls = list(getattr(merged, "geoms", [merged]))
        keys = sorted({g["clean"], *([g["directed"]] if g["directed"] else []), *ALSO.get(g["clean"], [])})
        feats.append(dict(type="Feature", id=len(feats) + 1,
            properties=dict(clean=g["clean"], display=disp, miles=round(m, 5), keys=keys),
            geometry=dict(type="MultiLineString", coordinates=[[[round(x, 6), round(y, 6)] for x, y in l.coords] for l in ls])))
    total = sum(f["properties"]["miles"] for f in feats)
    for f in feats: f["properties"]["percent"] = round(f["properties"]["miles"] / total * 100, 2)

    # Opening view: the main city. Sabine Pass (far south) still counts; pan down for it.
    xy = [p for f in feats for l in f["geometry"]["coordinates"] for p in l if p[1] > 29.82]
    q = lambda i, t: sorted(p[i] for p in xy)[int(t * (len(xy) - 1))]
    bounds = [q(0, .01), q(1, .01), q(0, .99), q(1, .99)]
    dump(slug + ".json", dict(name=CITIES[slug], totalLength=round(total, 3), bounds=bounds, streets=feats))
    print(len(feats), "streets,", len({f['properties']['clean'] for f in feats}), "names,", round(total, 1), "miles, bounds", bounds)
    print("biggest:", [(f["properties"]["display"], f["properties"]["percent"]) for f in sorted(feats, key=lambda f: -f["properties"]["miles"])[:15]])

for slug, raw in zip(CITIES, raws): build(slug, raw)

frame = box(-94.9, 29.2, -93.2, 30.5)
water = [area_of(e) for e in ctx if e["tags"].get("natural") == "water"]
coast = unary_union([LineString(pts(e["geometry"])) for e in ctx if e["tags"].get("natural") == "coastline"])
coast = linemerge(coast) if coast.geom_type != "LineString" else coast
parts = sorted(getattr(coast, "geoms", [coast]), key=lambda l: -l.length)
# Gulf: everything seaward of the coastline, closed off along the bottom of the frame
shore = sorted((p for l in parts for p in [sorted(l.coords)] ), key=lambda c: c[0])
print("coastline parts", [(len(l.coords), [round(v, 2) for v in l.bounds]) for l in parts])
ends = lambda l: list(l.coords) if l.coords[0][0] < l.coords[-1][0] else list(l.coords)[::-1]
line = [p for l in sorted(parts, key=lambda l: l.bounds[0]) for p in ends(l)]
gulf = Polygon([(-94.9, line[0][1] - .25), *line, (-93.2, line[-1][1]), (-93.2, 29.0), (-94.9, 29.0)]).buffer(0)
def fc(gs, tol, small):
    out = []
    for g in gs:
        for p in getattr(g, "geoms", [g]):
            if p.geom_type == "Polygon" and p.area > small:
                s = p.simplify(tol)
                if not s.is_empty: out.append(dict(type="Feature", properties={}, geometry=json.loads(json.dumps(mapping(s)), parse_float=lambda v: round(float(v), 5))))
    return dict(type="FeatureCollection", features=out)
W = unary_union([g for g in water if not g.is_empty] + [gulf]).intersection(frame)
dump("water.geojson", fc([W], .0001, 2e-6))
dump("parks.geojson", fc([area_of(e).intersection(frame) for e in ctx if "leisure" in e["tags"]], .00005, 0))
