import json,sys
from shapely.geometry import shape, Point
for f in sys.argv[1:]:
    d=json.load(open(f))
    feats=d['features'] if 'features' in d else d.get('geometries',[])
    print(f, len(feats), list(feats[0].get('properties',{}).keys())[:6])
    pts={'river_tower':(-0.070,51.5050),'river_limehouse_reach':(-0.0295,51.500),'river_woolwich':(0.050,51.4955),'land_wapping':(-0.060,51.508),'land_isle':(-0.015,51.495)}
    geoms=[]
    for ft in feats:
        try: geoms.append(shape(ft['geometry']))
        except Exception as e: pass
    for k,(lon,lat) in pts.items():
        p=Point(lon,lat)
        hit=[i for i,g in enumerate(geoms) if g.contains(p)]
        print('  ',k,'in polys:',hit[:3])
