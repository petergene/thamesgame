import json, math, pickle, random, sys
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
DL_DIR = TOOLS_DIR / 'dl'
ROOT_DIR = TOOLS_DIR.parent
WORLD_JSON = ROOT_DIR / 'world.json'
sys.path.insert(0, str(TOOLS_DIR))
from world_def import *
from shapely.geometry import Polygon, MultiPolygon, LineString, Point, box as sbox
from shapely.ops import unary_union
from shapely.strtree import STRtree
import triangle, mapbox_earcut as earcut, numpy as np

random.seed(1938)
with open(DL_DIR / 'geom.pkl', 'rb') as fh:
    G = pickle.load(fh)
RIVER, RIVER_FULL, WATER = G['RIVER'], G['RIVER_FULL'], G['WATER']
dockpolys, lockout = G['dockpolys'], G['lockout']
pass_polys, stub_polys = G['pass_polys'], G['stub_polys']
with open(DL_DIR / 'centerline.json') as fh:
    CL = json.load(fh)
R1 = lambda v: round(v, 1)

def segrect(a, b, w):
    dx, dz = b[0]-a[0], b[1]-a[1]; L = math.hypot(dx, dz); dx /= L; dz /= L; nx, nz = -dz, dx; h = w/2
    return Polygon([(a[0]+nx*h, a[1]+nz*h), (b[0]+nx*h, b[1]+nz*h), (b[0]-nx*h, b[1]-nz*h), (a[0]-nx*h, a[1]-nz*h)])

def polys(g):
    if g.is_empty: return []
    return list(g.geoms) if hasattr(g, 'geoms') else [g]

def ringlist(p):
    return [[[R1(x), R1(z)] for x, z in list(p.exterior.coords)[:-1]]] + [[[R1(x), R1(z)] for x, z in list(r.coords)[:-1]] for r in p.interiors]

# ------------------------------------------------------------ water bodies
outer_app, inner_app, chambers = [], [], []
for o in lockout:
    L = o['L']; w = L['width']
    outer_app.append(segrect(o['start'], o['g1'], w))
    chambers.append(segrect(o['g1'], o['g2'], w))
    inner_app.append(segrect(o['g2'], o['end'], w))
RIVERW = unary_union([RIVER_FULL] + outer_app).buffer(0)
DOCKW = unary_union(list(dockpolys.values()) + pass_polys + inner_app + stub_polys).buffer(0)
# exact tiling: carve chambers out of both
CH_U = unary_union(chambers)
RIVERW = RIVERW.difference(CH_U).difference(DOCKW)
DOCKW = DOCKW.difference(CH_U)
BIG = sbox(-21000, -15000, 21000, 15000)
LAND = BIG.difference(WATER).buffer(0)

def tri(p, refine=None):
    rings = ringlist(p)
    verts = [v for r in rings for v in r]
    ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
    idx = earcut.triangulate_float64(np.array(verts, dtype=np.float64), ends)
    return verts, idx.tolist()

def mesh_of(geom):
    V, I = [], []
    for p in polys(geom):
        v, i = tri(p); base = len(V); V += v; I += [k+base for k in i]
    return dict(v=[c for xy in V for c in xy], i=I)

out = {}
out['river_water'] = mesh_of(RIVERW)
out['dock_water'] = mesh_of(DOCKW)
out['land_rings'] = [ringlist(p) for p in polys(LAND)]

# ------------------------------------------------------------ river bed (refined, depth from bank distance)
core = RIVER.buffer(0)
rings = ringlist(core)
vs, segs = [], []
for r in rings:
    b = len(vs); vs += r; n = len(r)
    segs += [[b+k, b+(k+1) % n] for k in range(n)]
holes = [list(Polygon(r).representative_point().coords[0]) for r in rings[1:]]
A = dict(vertices=vs, segments=segs)
if holes: A['holes'] = holes
T = triangle.triangulate(A, 'pq25a900')
bnd = core.exterior
bed_v = []
dredged = [(LineString([(o['B'][0]-o['dir'][0]*320, o['B'][1]-o['dir'][1]*320), (o['B'][0]+o['dir'][0]*30, o['B'][1]+o['dir'][1]*30)]), o['L']['width']*1.2+45, o['L']['sill']-0.6) for o in lockout]
for x, z in T['vertices']:
    pt = Point(x, z)
    d = pt.distance(core.boundary)
    y = max(-14.0, -1.6 - d * 0.14 - max(0, d-40)*0.05)
    for line, rad, sill in dredged:
        dd = line.distance(pt)
        if dd < rad: y = min(y, sill)
        elif dd < rad + 40: y = min(y, sill + (y - sill) * (dd - rad) / 40)
    bed_v += [R1(x), round(y, 2), R1(z)]
out['bed'] = dict(v=bed_v, i=T['triangles'].flatten().tolist())
print('bed verts', len(T['vertices']), 'tris', len(T['triangles']))

# ------------------------------------------------------------ centerline + reaches
cl = [(c[0], c[1], c[2]) for c in CL]
s = [0.0]
for k in range(1, len(cl)):
    s.append(s[-1] + math.hypot(cl[k][0]-cl[k-1][0], cl[k][1]-cl[k-1][1]))
def nearest_i(lat, lon):
    x, z = P(lat, lon); return min(range(len(cl)), key=lambda k: (cl[k][0]-x)**2 + (cl[k][1]-z)**2)
reach_anchors = [("Above London Bridge", None), ("Upper Pool", (51.5079, -0.0877)), ("Lower Pool", (51.5055, -0.0754)),
  ("Limehouse Reach", (51.5052, -0.0340)), ("Greenwich Reach", (51.4842, -0.0195)), ("Blackwall Reach", (51.4880, -0.0015)),
  ("Bugsby's Reach", (51.5068, 0.0045)), ("Woolwich Reach", (51.4962, 0.0200)), ("Gallions Reach", (51.4958, 0.0680)), ("Barking Reach", (51.5122, 0.0980))]
reaches = []
for name, a in reach_anchors:
    reaches.append([name, 0 if a is None else nearest_i(*a)])
out['centerline'] = dict(p=[[R1(c[0]), R1(c[1]), R1(c[2])] for c in cl], reaches=reaches)

# ------------------------------------------------------------ locks / passages / docks export
locks = []
for o, ch in zip(lockout, chambers):
    L = o['L']; d = o['dir']
    br = L.get('bridge')
    bpos = None
    if br:
        at = br['at']
        if at == 'inner' and o['innerCut'] < 16: at = 'outer'
        if at == 'outer': c = (o['B'][0]+d[0]*8, o['B'][1]+d[1]*8)
        else: c = (o['g2'][0]+d[0]*min(10, o['innerCut']*0.5), o['g2'][1]+d[1]*min(10, o['innerCut']*0.5))
        bpos = dict(type=br['type'], name=br['name'], x=R1(c[0]), z=R1(c[1]), at=at)
    locks.append(dict(id=L['id'], sys=L['sys'], name=L['name'], dims=L['dims'], year=L['year'], note=L['note'],
        width=R1(L['width']), chamber=R1(L['chamber']), sill=round(L['sill'], 2), small=L['small_only'],
        B=[R1(o['B'][0]), R1(o['B'][1])], g1=[R1(o['g1'][0]), R1(o['g1'][1])], g2=[R1(o['g2'][0]), R1(o['g2'][1])],
        dir=[round(d[0], 5), round(d[1], 5)], start=[R1(o['start'][0]), R1(o['start'][1])], end=[R1(o['end'][0]), R1(o['end'][1])],
        bridge=bpos))
out['locks'] = locks
passages = []
for p in PASSAGES:
    passages.append(dict(id=p['id'], sys=p['sys'], a=[R1(p['a'][0]), R1(p['a'][1])], b=[R1(p['b'][0]), R1(p['b'][1])], w=p['w'], bridge=p['bridge']))
out['passages'] = passages
out['docks'] = [dict(id=d['id'], sys=d['sys'], name=d['name'], kind=d['kind'], poly=[[R1(x), R1(z)] for x, z in d['poly']]) for d in DOCKS]
out['systems'] = SYSTEMS
out['vessels'] = VESSELS

# ------------------------------------------------------------ placement helpers
LANDCORE = LAND.buffer(-1.5)
keepout = []
def keep(lat, lon, r):
    x, z = P(lat, lon); keepout.append(Point(x, z).buffer(r))
# landmarks
LANDMARKS = dict(
  tower_bridge=(51.50550, -0.07540), london_bridge=(51.50790, -0.08770), white_tower=(51.50815, -0.07595),
  st_pauls=(51.51380, -0.09840), monument=(51.51010, -0.08590), custom_house=(51.50955, -0.08300),
  pla_hq=(51.51040, -0.07850), st_annes=(51.51150, -0.03220), rotherhithe_church=(51.50150, -0.05290),
  ornc=(51.48300, -0.00620), queens_house=(51.48120, -0.00370), observatory=(51.47770, -0.00150),
  greenwich_ps=(51.48450, -0.00080), deptford_ps=(51.48380, -0.02150), gasholder=(51.49600, 0.00650),
  tate_lyle=(51.50030, 0.03450), millennium_mills=(51.50435, 0.02700), trinity_buoy=(51.50790, 0.00860),
  stepney_ps=(51.51150, -0.04150), granary=(51.49650, -0.01990), arsenal=(51.49280, 0.07050),
  woolwich_n=(51.49920, 0.06180), woolwich_s=(51.49330, 0.06180), lyles=(51.50060, 0.02150))
out['landmarks'] = {k: [R1(P(*v)[0]), R1(P(*v)[1])] for k, v in LANDMARKS.items()}
for k, (lat, lon) in LANDMARKS.items():
    r = dict(tower_bridge=170, london_bridge=150, white_tower=170, st_pauls=110, ornc=230, queens_house=120, observatory=90,
             greenwich_ps=70, deptford_ps=70, gasholder=80, tate_lyle=110, millennium_mills=70, trinity_buoy=30, stepney_ps=60,
             granary=45, custom_house=60, pla_hq=50, monument=12, st_annes=30, rotherhithe_church=20, arsenal=120,
             woolwich_n=40, woolwich_s=40, lyles=70).get(k, 40)
    keep(lat, lon, r)
# Greenwich park (hill, no buildings)
gp = Polygon([P(51.4815, -0.0050), P(51.4815, 0.0030), P(51.4740, 0.0030), P(51.4740, -0.0050)])
keepout.append(gp)
for o in lockout:
    keepout.append(segrect(o['start'], o['end'], o['L']['width'] + 46))
for pp in pass_polys:
    keepout.append(pp.buffer(26))
KEEP = unary_union(keepout)
out['greenwich_park'] = [[R1(x), R1(z)] for x, z in list(gp.exterior.coords)[:-1]]

placed = []  # shapely footprints
tree_dirty = True
def free(fp):
    if not LANDCORE.contains(fp): return False
    if fp.intersects(KEEP): return False
    for q in placed_near(fp):
        if q.intersects(fp): return False
    return True
GRID = {}
def gkey(x, z): return (int(x // 200), int(z // 200))
def placed_near(fp):
    minx, minz, maxx, maxz = fp.bounds
    res = []
    for i in range(int(minx//200)-1, int(maxx//200)+2):
        for j in range(int(minz//200)-1, int(maxz//200)+2):
            res += GRID.get((i, j), [])
    return res
def add(fp):
    c = fp.centroid; GRID.setdefault(gkey(c.x, c.y), []).append(fp); placed.append(fp)

def classify_water(x, z):
    pt = Point(x, z)
    for k, p in dockpolys.items():
        if p.buffer(3).contains(pt): return ('dock', k.split('_')[0], k)
    for ch, o in zip(chambers, lockout):
        if ch.buffer(3).contains(pt): return ('lock', o['L']['sys'], o['L']['id'])
    for pp, pd in zip(pass_polys, PASSAGES):
        if pp.buffer(3).contains(pt): return ('pass', pd['sys'], pd['id'])
    if RIVER.buffer(4).contains(pt): return ('river', None, None)
    return ('other', None, None)

TB = P(*LANDMARKS['tower_bridge'])
def river_zone(x, z):
    # which riverside district (rough)
    lat = LAT0 - z / KZ; lon = x / KX
    if lon < -0.0745: return 'city'
    if lon < -0.034 and lat < 51.5045 and not (lon > -0.052 and lat > 51.503): return 'bermondsey'
    if lon < -0.0300 and lat > 51.5045: return 'wapping'
    if lon < -0.028 and lat < 51.5045: return 'rotherhithe'
    if -0.0275 < lon < -0.004 and lat > 51.487: return 'isle'
    if lon < -0.005 and lat <= 51.487: return 'deptford'
    if -0.004 <= lon < 0.016 and lat < 51.5065: return 'peninsula'
    if lon < 0.016: return 'blackwall'
    if lat < 51.4968: return 'woolwich'
    return 'silvertown'

STYLE = {
  'stk': dict(kind='wh', setback=(1, 2), depth=(26, 34), length=(40, 90), h=(20, 25), cranes=0.5),
  'ldn': dict(kind='wh', setback=(10, 16), depth=(30, 50), length=(50, 110), h=(14, 22), cranes=0.7),
  'rcd': dict(kind='wh', setback=(10, 14), depth=(20, 30), length=(30, 70), h=(10, 16), cranes=0.8),
  'scd': dict(kind='deal', setback=(14, 22), depth=(20, 30), length=(50, 110), h=(8, 12), cranes=0.25),
  'wid': dict(kind='wh', setback=(14, 20), depth=(30, 45), length=(60, 140), h=(14, 22), cranes=1.0),
  'mil': dict(kind='shed', setback=(14, 20), depth=(28, 40), length=(60, 120), h=(10, 16), cranes=0.9),
  'eid': dict(kind='shed', setback=(14, 18), depth=(24, 36), length=(50, 100), h=(9, 14), cranes=0.8),
  'roy': dict(kind='shed', setback=(16, 22), depth=(30, 45), length=(90, 160), h=(8, 13), cranes=1.0),
  'city': dict(kind='wh', setback=(1, 4), depth=(25, 40), length=(30, 70), h=(18, 28), cranes=0.15),
  'bermondsey': dict(kind='wh', setback=(0, 3), depth=(24, 40), length=(25, 70), h=(16, 28), cranes=0.25),
  'wapping': dict(kind='wh', setback=(0, 3), depth=(24, 40), length=(25, 65), h=(16, 26), cranes=0.25),
  'rotherhithe': dict(kind='wh', setback=(0, 4), depth=(20, 36), length=(25, 60), h=(12, 24), cranes=0.2),
  'isle': dict(kind='ind', setback=(2, 8), depth=(25, 50), length=(35, 90), h=(9, 18), cranes=0.25),
  'deptford': dict(kind='ind', setback=(2, 8), depth=(25, 45), length=(35, 80), h=(9, 16), cranes=0.2),
  'peninsula': dict(kind='ind', setback=(4, 12), depth=(25, 60), length=(40, 120), h=(8, 16), cranes=0.15),
  'blackwall': dict(kind='ind', setback=(2, 8), depth=(25, 45), length=(35, 80), h=(9, 16), cranes=0.2),
  'silvertown': dict(kind='ind', setback=(3, 10), depth=(30, 60), length=(40, 120), h=(9, 20), cranes=0.25),
  'woolwich': dict(kind='ind', setback=(3, 10), depth=(25, 45), length=(35, 80), h=(9, 16), cranes=0.1),
}

buildings = []   # [x,z,len,depth,h,angle,kind]
cranes = []      # [x,z,angle,type]
timber = []      # [x,z,len,dep,h,angle]
def rnd(a): return random.uniform(*a)

def place_row(edge_a, edge_b, inward, style, row=0):
    ex, ez = edge_b[0]-edge_a[0], edge_b[1]-edge_a[1]; EL = math.hypot(ex, ez)
    if EL < 18: return
    ux, uz = ex/EL, ez/EL
    t = rnd((0, 6))
    sb0 = rnd(style['setback']) if row == 0 else rnd((style['setback'][1]+style['depth'][1]+10, style['setback'][1]+style['depth'][1]+18))
    while t < EL - 12:
        Lb = min(rnd(style['length']), EL - t - 2)
        if Lb < 14: break
        Db = rnd(style['depth']) if row == 0 else rnd((14, 28))
        sb = sb0 + rnd((-1, 1))
        cx = edge_a[0] + ux*(t+Lb/2) + inward[0]*(sb+Db/2)
        cz = edge_a[1] + uz*(t+Lb/2) + inward[1]*(sb+Db/2)
        ang = math.atan2(uz, ux)
        fp = Polygon([(cx+ux*Lb/2*sx+inward[0]*Db/2*sz, cz+uz*Lb/2*sx+inward[1]*Db/2*sz) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        if free(fp):
            add(fp)
            kind = style['kind'] if row == 0 else ('wh' if style['kind'] in ('wh',) else random.choice(['wh', 'ind', 'shed']))
            h = rnd(style['h']) * (1.0 if row == 0 else rnd((0.6, 1.0)))
            buildings.append([R1(cx), R1(cz), R1(Lb), R1(Db), R1(h), round(ang, 3), kind])
        t += Lb + rnd((3, 9))

def place_cranes(edge_a, edge_b, inward, prob, outward_ang):
    ex, ez = edge_b[0]-edge_a[0], edge_b[1]-edge_a[1]; EL = math.hypot(ex, ez)
    if EL < 30: return
    ux, uz = ex/EL, ez/EL; t = rnd((8, 20))
    while t < EL - 8:
        if random.random() < prob:
            cx = edge_a[0]+ux*t+inward[0]*5; cz = edge_a[1]+uz*t+inward[1]*5
            fp = Point(cx, cz).buffer(3.2)
            if LANDCORE.contains(fp) and not fp.intersects(KEEP):
                ok = all(not q.intersects(fp) for q in placed_near(fp))
                if ok:
                    add(fp); cranes.append([R1(cx), R1(cz), round(outward_ang + rnd((-1.3, 1.3)), 2), 0])
        t += rnd((26, 40))

# walk land rings
edges_all = []
for p in polys(LAND):
    for ring in [p.exterior] + list(p.interiors):
        rs = LineString(ring.coords).simplify(5)
        cs = list(rs.coords)
        for k in range(len(cs)-1):
            a, b = cs[k], cs[k+1]
            if (abs(a[0]) > 20900 or abs(a[1]) > 14900) and (abs(b[0]) > 20900 or abs(b[1]) > 14900): continue
            ex, ez = b[0]-a[0], b[1]-a[1]; EL = math.hypot(ex, ez)
            if EL < 1: continue
            mx, mz = (a[0]+b[0])/2, (a[1]+b[1])/2
            n1 = (-ez/EL, ex/EL)
            # inward = towards land
            if LAND.contains(Point(mx+n1[0]*4, mz+n1[1]*4)): inward = n1
            else: inward = (-n1[0], -n1[1])
            wt = classify_water(mx-inward[0]*5, mz-inward[1]*5)
            if abs(mx) > 8200: continue
            edges_all.append((a, b, inward, wt, EL))
print('edges', len(edges_all))
edges_all.sort(key=lambda e: -e[4])
for a, b, inward, wt, EL in edges_all:
    kind, sys_, wid = wt
    if kind in ('dock', 'lock', 'pass'):
        st = STYLE[sys_]
        if wid and DOCKS and any(d['id'] == wid and d['kind'] == 'pond' for d in DOCKS):
            st = dict(STYLE['scd'], setback=(10, 16))
    elif kind == 'river':
        st = STYLE[river_zone((a[0]+b[0])/2, (a[1]+b[1])/2)]
    else:
        continue
    outward = math.atan2(-inward[1], -inward[0])
    if kind in ('dock',) or (kind == 'river' and st['cranes'] > 0):
        place_cranes(a, b, inward, st['cranes'] * (1 if kind == 'dock' else 0.5), outward)
    place_row(a, b, inward, st, 0)
for a, b, inward, wt, EL in edges_all:
    kind, sys_, wid = wt
    if kind == 'dock' or kind == 'river':
        st = STYLE[sys_] if kind == 'dock' else STYLE[river_zone((a[0]+b[0])/2, (a[1]+b[1])/2)]
        place_row(a, b, inward, st, 1)
print('buildings row', len(buildings), 'cranes', len(cranes))

# timber stacks around Surrey + Millwall ponds/docks
SURREY_AREA = Polygon([P(51.5050, -0.0500), P(51.5050, -0.0340), P(51.4910, -0.0330), P(51.4910, -0.0500)])
for k in range(5000):
    x = random.uniform(*SURREY_AREA.bounds[0::2]); z = random.uniform(*SURREY_AREA.bounds[1::2])
    if not SURREY_AREA.contains(Point(x, z)): continue
    ang = random.choice([0, math.pi/2]) + random.uniform(-0.05, 0.05)
    Lb, Db = rnd((14, 30)), rnd((6, 10))
    fp = Polygon([(x+math.cos(ang)*Lb/2*sx - math.sin(ang)*Db/2*sz, z+math.sin(ang)*Lb/2*sx + math.cos(ang)*Db/2*sz) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    if free(fp) and WATER.distance(fp) < 140:
        add(fp); timber.append([R1(x), R1(z), R1(Lb), R1(Db), R1(rnd((3, 8))), round(ang, 3)])
print('timber', len(timber))

# houses / city fill (terraces) within corridor
corr = WATER.buffer(900).intersection(sbox(-8200, -3200, 8200, 3600)).difference(WATER.buffer(40))
houses = []
bx0, bz0, bx1, bz1 = corr.bounds
cell = 52
for gx in np.arange(bx0, bx1, cell):
    for gz in np.arange(bz0, bz1, cell):
        if random.random() < 0.12: continue
        cx, cz = gx + random.uniform(0, cell*0.3), gz + random.uniform(0, cell*0.3)
        pt = Point(cx, cz)
        if not corr.contains(pt): continue
        # orientation from nearest water edge, quantized per neighbourhood
        ang = (math.floor(cx/600)*0.37 + math.floor(cz/600)*0.61) % (math.pi/2)
        ca, sa = math.cos(ang), math.sin(ang)
        for row in range(2):
            Lb = rnd((30, 46)); Db = rnd((8, 11))
            ox = -sa*(row*18 - 9); oz = ca*(row*18 - 9)
            x, z = cx+ox, cz+oz
            fp = Polygon([(x+ca*Lb/2*sx - sa*Db/2*sz, z+sa*Lb/2*sx + ca*Db/2*sz) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            if free(fp):
                add(fp); houses.append([R1(x), R1(z), R1(Lb), R1(Db), R1(rnd((7, 10.5))), round(ang, 3)])
print('houses', len(houses))

# ------------------------------------------------------------ moored ships
ships = []   # [x,z,heading,type,len,beam,where]  where: 'd' dock (THW) or 'r' river
SHIPTYPES = {
  'liner': (125, 160, 17, 20), 'tramp': (85, 120, 13, 16), 'coaster': (45, 70, 8, 11), 'collier': (70, 95, 11, 14),
  'barque': (75, 95, 12, 13), 'lighter': (24, 27, 6.4, 6.8), 'sbarge': (24, 27, 5.8, 6.2), 'tug': (26, 32, 7, 8),
  'schooner': (35, 45, 8, 9)}
MIX = {
  'roy': [('liner', 6), ('tramp', 3)], 'wid': [('tramp', 5), ('liner', 2), ('coaster', 2), ('barque', 0.5)],
  'mil': [('tramp', 5), ('barque', 1), ('coaster', 1)], 'scd': [('tramp', 4), ('barque', 1.5), ('schooner', 2), ('coaster', 1)],
  'ldn': [('coaster', 4), ('tramp', 2)], 'stk': [('coaster', 1)], 'eid': [('coaster', 3), ('collier', 1)], 'rcd': [('collier', 2), ('coaster', 2)]}
DOCKWATER_IN = DOCKW.buffer(-1.0)
SHIPKEEP = unary_union([segrect(o['start'], o['end'], 60).buffer(70) for o in lockout] + [pp.buffer(55) for pp in pass_polys])
shipfps = []
def choose(mix):
    tot = sum(w for _, w in mix); r = random.uniform(0, tot)
    for t, w in mix:
        r -= w
        if r <= 0: return t
    return mix[-1][0]
def ship_fp(cx, cz, ang, L, B):
    ca, sa = math.cos(ang), math.sin(ang)
    return Polygon([(cx+ca*L/2*sx - sa*B/2*sz, cz+sa*L/2*sx + ca*B/2*sz) for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
def try_ship(cx, cz, ang, L, B, t, where, container):
    fp = ship_fp(cx, cz, ang, L, B)
    if not container.contains(fp): return False
    if fp.intersects(SHIPKEEP): return False
    for q in shipfps:
        if q.distance(fp) < 4: return False
    shipfps.append(fp); ships.append([R1(cx), R1(cz), round(ang, 3), t, R1(L), R1(B), where]); return True

for a, b, inward, wt, EL in edges_all:
    kind, sys_, wid = wt
    if kind != 'dock' or EL < 40: continue
    if any(d['id'] == wid and d['kind'] == 'pond' for d in DOCKS): continue
    ex, ez = b[0]-a[0], b[1]-a[1]; ux, uz = ex/EL, ez/EL
    out_ = (-inward[0], -inward[1])
    t = rnd((5, 25))
    while t < EL - 25:
        st = choose(MIX[sys_]); lo, hi, blo, bhi = SHIPTYPES[st]
        Ls = rnd((lo, hi)); Bs = rnd((blo, bhi))
        if t + Ls > EL - 4:
            st = 'coaster'; Ls = rnd((45, 60)); Bs = 9
            if t + Ls > EL - 4: break
        cx = a[0] + ux*(t+Ls/2) + out_[0]*(Bs/2+2); cz = a[1] + uz*(t+Ls/2) + out_[1]*(Bs/2+2)
        ang = math.atan2(uz, ux) + (math.pi if random.random() < 0.5 else 0)
        if random.random() < 0.85 and try_ship(cx, cz, ang, Ls, Bs, st, 'd', DOCKWATER_IN):
            # lighters alongside (outboard)
            if st in ('liner', 'tramp', 'collier', 'barque') and random.random() < 0.75:
                nl = random.randint(1, 4); off = Bs/2+2+3.4
                for k in range(nl):
                    along = (random.uniform(-0.35, 0.35)) * Ls
                    lx = cx + ux*along + out_[0]*off; lz = cz + uz*along + out_[1]*off
                    try_ship(lx, lz, math.atan2(uz, ux), 25, 6.5, 'lighter', 'd', DOCKWATER_IN)
                    if random.random() < 0.4:
                        try_ship(lx + out_[0]*7, lz + out_[1]*7, math.atan2(uz, ux), 25, 6.5, 'lighter', 'd', DOCKWATER_IN)
            t += Ls + rnd((10, 30))
        else:
            t += 18
print('dock ships', len(ships))

# floating timber rafts in ponds
rafts = []
for d in DOCKS:
    if d['kind'] != 'pond': continue
    p = dockpolys[d['id']].buffer(-6)
    x0, z0, x1, z1 = p.bounds
    for k in range(int(p.area/180)):
        x = random.uniform(x0, x1); z = random.uniform(z0, z1)
        ang = random.choice([0, math.pi/2]) + random.uniform(-0.2, 0.2)
        fp = ship_fp(x, z, ang, rnd((10, 18)), rnd((4, 7)))
        if p.contains(fp) and all(q.distance(fp) > 0.5 for q in shipfps[-400:]):
            shipfps.append(fp); rafts.append([R1(x), R1(z), round(ang, 3), R1(fp.length/2.6), 5])
print('rafts', len(rafts))

# river: ships at wharves & tiers, barges, lighter roads
RIV_IN = RIVER.buffer(-3)
def cl_info(x, z):
    k = min(range(len(cl)), key=lambda i: (cl[i][0]-x)**2 + (cl[i][1]-z)**2)
    a = cl[max(0, k-1)]; b = cl[min(len(cl)-1, k+1)]
    ang = math.atan2(b[1]-a[1], b[0]-a[0])
    return k, ang, math.hypot(cl[k][0]-x, cl[k][1]-z), cl[k][2]
for a, b, inward, wt, EL in edges_all:
    kind, _, _ = wt
    if kind != 'river' or EL < 30: continue
    mx, mz = (a[0]+b[0])/2, (a[1]+b[1])/2
    if abs(mx) > 7600: continue
    zone = river_zone(mx, mz)
    ex, ez = b[0]-a[0], b[1]-a[1]; ux, uz = ex/EL, ez/EL; out_ = (-inward[0], -inward[1])
    t = rnd((0, 20))
    dens = dict(city=0.8, bermondsey=0.85, wapping=0.85, rotherhithe=0.7, isle=0.55, deptford=0.5, peninsula=0.35, blackwall=0.4, silvertown=0.5, woolwich=0.3).get(zone, 0.4)
    while t < EL - 26:
        r = random.random()
        if zone in ('city', 'bermondsey', 'wapping') and r < 0.22:
            st = random.choice(['coaster', 'coaster', 'tramp'])
        elif r < 0.45: st = 'sbarge'
        else: st = 'lighter'
        lo, hi, blo, bhi = SHIPTYPES[st]; Ls = rnd((lo, hi)); Bs = rnd((blo, bhi))
        if t + Ls > EL: break
        if random.random() < dens:
            off = Bs/2 + 1.5
            cx = a[0]+ux*(t+Ls/2)+out_[0]*off; cz = a[1]+uz*(t+Ls/2)+out_[1]*off
            k, cang, dist, wdt = cl_info(cx, cz)
            if dist > wdt*0.28:
                if try_ship(cx, cz, math.atan2(uz, ux) + (math.pi if random.random() < 0.5 else 0), Ls, Bs, st, 'r', RIV_IN):
                    if st in ('lighter', 'sbarge') and random.random() < 0.5:
                        for kk in range(random.randint(1, 3)):
                            o2 = off + (kk+1)*(Bs+0.6)
                            try_ship(a[0]+ux*(t+Ls/2)+out_[0]*o2, a[1]+uz*(t+Ls/2)+out_[1]*o2, math.atan2(uz, ux), Ls, Bs, st, 'r', RIV_IN)
        t += Ls + rnd((2, 14))
# tiers of ships at buoys in Lower Pool / Limehouse
for k in range(len(cl)):
    x, z, wdt = cl[k]
    if not (-5000 < x < -2400): continue
    if random.random() > 0.35: continue
    a_ = cl[max(0, k-1)]; b_ = cl[min(len(cl)-1, k+1)]; ang = math.atan2(b_[1]-a_[1], b_[0]-a_[0])
    side = random.choice([-1, 1]); n = (-math.sin(ang), math.cos(ang))
    off = side * wdt * random.uniform(0.3, 0.36)
    st = random.choice(['collier', 'tramp', 'coaster'])
    lo, hi, blo, bhi = SHIPTYPES[st]; Ls = rnd((lo, hi)); Bs = rnd((blo, bhi))
    try_ship(x+n[0]*off, z+n[1]*off, ang, Ls, Bs, st, 'r', RIV_IN)
print('total ships', len(ships))

out['buildings'] = buildings
out['houses'] = houses
out['cranes'] = cranes
out['timber'] = timber
out['ships'] = ships
out['rafts'] = rafts
out['obstacles'] = [[[R1(x), R1(z)] for x, z in list(fp.exterior.coords)[:-1]] for fp, s in zip(shipfps, ships)]  # placeholder (unused)
del out['obstacles']
with open(WORLD_JSON, 'w') as fh:
    json.dump(out, fh, separators=(',', ':'))
print('world.json KB', WORLD_JSON.stat().st_size // 1024)
