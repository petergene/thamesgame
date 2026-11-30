import json
from pathlib import Path
from shapely.geometry import shape, LineString

TOOLS_DIR = Path(__file__).resolve().parent
DL_DIR = TOOLS_DIR / 'dl'

with open(DL_DIR / 'water_raw.json') as fh:
    w=shape(json.load(fh))
main=max(w.geoms,key=lambda p:p.area)
def vline(lon):
    l=LineString([(lon,51.47),(lon,51.53)]); i=main.intersection(l)
    segs=[g for g in (i.geoms if hasattr(i,'geoms') else [i])]
    return [(round(min(s.xy[1]),5),round(max(s.xy[1]),5)) for s in segs if s.length>0]
def hline(lat):
    l=LineString([(-0.12,lat),(0.12,lat)]); i=main.intersection(l)
    segs=[g for g in (i.geoms if hasattr(i,'geoms') else [i])]
    return [(round(min(s.xy[0]),5),round(max(s.xy[0]),5)) for s in segs if s.length>0]
for lon in [-0.088,-0.0754,-0.073,-0.072,-0.068,-0.064,-0.06,-0.056,-0.052,-0.05,-0.048,-0.046,-0.044,-0.042,-0.04,-0.038,-0.036,-0.034,0.0,0.005,0.01,0.015,0.02,0.03,0.04,0.05,0.06,0.065,0.07,0.075,0.08,0.085,0.09,0.1]:
    print('lon',lon,vline(lon))
for lat in [51.508,51.506,51.504,51.502,51.500,51.498,51.496,51.494,51.492,51.49,51.488,51.486]:
    print('lat',lat,hline(lat))
