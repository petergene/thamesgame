import json, math
from pathlib import Path
from shapely.geometry import shape, box, mapping, Polygon, MultiPolygon
from shapely.ops import unary_union
import sys

TOOLS_DIR = Path(__file__).resolve().parent
DL_DIR = TOOLS_DIR / 'dl'

f=sys.argv[1]
with open(f) as fh:
    d=json.load(fh)
bb=box(-0.115,51.472,0.115,51.522)
gs=[]
for ft in d['features']:
    g=shape(ft['geometry'])
    if g.intersects(bb): gs.append(g.buffer(0))
land=unary_union(gs).intersection(bb)
water=bb.difference(land)
# keep only big pieces
parts=[p for p in (water.geoms if hasattr(water,'geoms') else [water]) if p.area>1e-7]
print('parts',len(parts),[round(p.area*1e6,2) for p in parts][:20])
n=sum(len(p.exterior.coords) for p in parts)
print('verts',n)
DL_DIR.mkdir(parents=True, exist_ok=True)
with open(DL_DIR / 'water_raw.json', 'w') as fh:
    json.dump(mapping(MultiPolygon(parts)), fh)
