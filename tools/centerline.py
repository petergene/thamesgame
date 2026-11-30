import json, math
from pathlib import Path
from shapely.geometry import shape, LineString, Point

TOOLS_DIR = Path(__file__).resolve().parent
DL_DIR = TOOLS_DIR / 'dl'

with open(DL_DIR / 'water_raw.json') as fh:
    w=shape(json.load(fh))
main=max(w.geoms,key=lambda p:p.area)
LAT0=51.5; LON0=0.0
KX=111320*math.cos(math.radians(LAT0)); KZ=110540
def toxz(lon,lat): return ((lon-LON0)*KX, -(lat-LAT0)*KZ)
rough=[(-0.112,51.5092),(-0.100,51.5095),(-0.088,51.5079),(-0.0754,51.5055),(-0.068,51.5030),(-0.060,51.5018),(-0.052,51.5044),(-0.046,51.5072),(-0.040,51.5086),(-0.034,51.5076),(-0.031,51.506),(-0.030,51.502),(-0.0302,51.497),(-0.029,51.492),(-0.0265,51.488),(-0.020,51.4855),(-0.012,51.4848),(-0.005,51.4870),(-0.0015,51.4910),(-0.0025,51.496),(-0.004,51.500),(-0.0035,51.504),(0.000,51.5065),(0.006,51.5065),(0.010,51.5035),(0.013,51.5000),(0.018,51.4975),(0.025,51.4965),(0.035,51.4970),(0.045,51.4972),(0.055,51.4968),(0.065,51.4968),(0.072,51.4985),(0.077,51.5020),(0.082,51.5065),(0.088,51.5100),(0.095,51.5120),(0.105,51.5125),(0.114,51.5130)]
from shapely.geometry import Polygon
from shapely import affinity
# convert polygon to xz
def poly_xz(p):
    ext=[toxz(*c) for c in p.exterior.coords]
    ints=[[toxz(*c) for c in r.coords] for r in p.interiors]
    return Polygon(ext,ints)
M=poly_xz(main)
pts=[toxz(*p) for p in rough]
# resample at 60 m
line=LineString(pts)
n=int(line.length/60)
samp=[line.interpolate(i*line.length/n) for i in range(n+1)]
samp=[(p.x,p.y) for p in samp]
for it in range(4):
    new=[]
    for i,(x,z) in enumerate(samp):
        a=samp[max(0,i-2)]; b=samp[min(len(samp)-1,i+2)]
        dx,dz=b[0]-a[0],b[1]-a[1]; L=math.hypot(dx,dz); dx/=L; dz/=L
        nx,nz=-dz,dx
        cs=LineString([(x-nx*900,z-nz*900),(x+nx*900,z+nz*900)])
        inter=M.intersection(cs)
        segs=[g for g in (inter.geoms if hasattr(inter,'geoms') else [inter]) if g.length>0]
        best=None
        for s in segs:
            d=s.distance(Point(x,z))
            if best is None or d<best[0]: best=(d,s)
        if best is None: new.append((x,z,0)); continue
        s=best[1]; c=s.interpolate(0.5,normalized=True)
        # smooth move
        new.append((x*0.3+c.x*0.7, z*0.3+c.y*0.7, s.length))
    # smooth along
    sm=[]
    for i in range(len(new)):
        a=new[max(0,i-1)]; b=new[i]; c=new[min(len(new)-1,i+1)]
        sm.append(((a[0]+2*b[0]+c[0])/4,(a[1]+2*b[1]+c[1])/4,b[2]))
    samp=[(p[0],p[1]) for p in sm]
    widths=[p[2] for p in sm]
out=[(round(x,1),round(z,1),round(wd,1)) for (x,z),wd in zip(samp,widths)]
print(len(out)); print(out[:5], out[-3:])
print('min width',min(o[2] for o in out[2:-2]),'max',max(o[2] for o in out))
with open(DL_DIR / 'centerline.json', 'w') as fh:
    json.dump(out, fh)
