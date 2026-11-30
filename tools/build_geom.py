import json, math, sys
from pathlib import Path

TOOLS_DIR = Path(__file__).resolve().parent
DL_DIR = TOOLS_DIR / 'dl'
sys.path.insert(0, str(TOOLS_DIR))
from world_def import *
from shapely.geometry import shape, Polygon, MultiPolygon, LineString, Point, box as sbox
from shapely.ops import unary_union
from shapely import affinity

with open(DL_DIR / 'water_raw.json') as fh:
    w=shape(json.load(fh))
main=max(w.geoms,key=lambda p:p.area)
def to_xz_poly(p):
    return Polygon([P(c[1],c[0]) for c in p.exterior.coords],[[P(c[1],c[0]) for c in r.coords] for r in p.interiors])
RIVER=to_xz_poly(main).buffer(0)
RIVER=RIVER.simplify(1.5)
# extend river at both cut edges
minx,minz,maxx,maxz=RIVER.bounds
def edge_span(x):
    l=LineString([(x,-6000),(x,6000)]); i=RIVER.intersection(l)
    segs=[g for g in (i.geoms if hasattr(i,'geoms') else [i]) if g.length>0]
    s=max(segs,key=lambda g:g.length); ys=[c[1] for c in s.coords]; return min(ys),max(ys)
wz=edge_span(minx+2); ez=edge_span(maxx-2)
ext_w=Polygon([(minx+5,wz[0]),(minx-14000,wz[0]-600),(minx-14000,wz[1]+600),(minx+5,wz[1])])
ext_e=Polygon([(maxx-5,ez[0]),(maxx+14000,ez[0]-2500),(maxx+14000,ez[1]+500),(maxx-5,ez[1])])
RIVER_FULL=unary_union([RIVER,ext_w,ext_e]).buffer(0)
if RIVER_FULL.geom_type!='Polygon': RIVER_FULL=max(RIVER_FULL.geoms,key=lambda g:g.area)

def segrect(a,b,w):
    dx,dz=b[0]-a[0],b[1]-a[1]; L=math.hypot(dx,dz); dx/=L; dz/=L; nx,nz=-dz,dx; h=w/2
    return Polygon([(a[0]+nx*h,a[1]+nz*h),(b[0]+nx*h,b[1]+nz*h),(b[0]-nx*h,b[1]-nz*h),(a[0]-nx*h,a[1]-nz*h)])

dockpolys={d['id']:Polygon(d['poly']) for d in DOCKS}
RIVER=RIVER.difference(unary_union([p.buffer(14) for p in dockpolys.values()]))
RIVER=max(RIVER.geoms,key=lambda g:g.area) if RIVER.geom_type!='Polygon' else RIVER
problems=[]
for d in DOCKS:
    if dockpolys[d['id']].intersects(RIVER.buffer(25)): problems.append('dock near/in river: '+d['id'])
# locks
lockout=[]
for L in LOCKS:
    r=L['river']; dp=L['dockpt']
    dx,dz=dp[0]-r[0],dp[1]-r[1]; Ln=math.hypot(dx,dz); d=(dx/Ln,dz/Ln)
    if not RIVER.contains(Point(r)): problems.append('lock river pt not in river '+L['id'])
    seg=LineString([r,dp]); inter=seg.intersection(RIVER.exterior)
    pts=[inter] if inter.geom_type=='Point' else list(getattr(inter,'geoms',[]))
    if not pts: problems.append('no bank crossing '+L['id']); continue
    B=min(pts,key=lambda p:Point(r).distance(p)); B=(B.x,B.y)
    g1=(B[0]+d[0]*18,B[1]+d[1]*18)
    g2=(g1[0]+d[0]*L['chamber'],g1[1]+d[1]*L['chamber'])
    dk=dockpolys[L['dock_id']]
    # extend until well inside dock
    t=0
    while t<600 and not dk.contains(Point(g2[0]+d[0]*t,g2[1]+d[1]*t)): t+=2
    if t>=600: problems.append('lock does not reach dock '+L['id'])
    endin=(g2[0]+d[0]*(t+12),g2[1]+d[1]*(t+12))
    startout=(B[0]-d[0]*45,B[1]-d[1]*45)
    print('%-10s avail %.0f chamber %.0f innercut %d'%(L['id'], L['chamber']+t, L['chamber'], t))
    lockout.append(dict(L=L,B=B,dir=d,g1=g1,g2=g2,start=startout,end=endin,innerCut=t))
    # check land between
    ch=segrect(g1,g2,L['width'])
    for k,p in dockpolys.items():
        if ch.intersects(p): problems.append('chamber hits dock %s %s'%(L['id'],k))
    if ch.intersects(RIVER): 
        a=ch.intersection(RIVER).area
        if a>1: problems.append('chamber overlaps river %s area %.0f'%(L['id'],a))
plugs=[]
for o in lockout:
    d=o['dir']; n=(-d[1],d[0]); a=o['g1']; b=(o['end'][0],o['end'][1]); hw=o['L']['width']/2+30
    plugs.append(Polygon([(a[0]+n[0]*hw,a[1]+n[1]*hw),(b[0]+n[0]*hw,b[1]+n[1]*hw),(b[0]-n[0]*hw,b[1]-n[1]*hw),(a[0]-n[0]*hw,a[1]-n[1]*hw)]))
RIVER=RIVER.difference(unary_union(plugs))
RIVER=max(RIVER.geoms,key=lambda g:g.area) if RIVER.geom_type!='Polygon' else RIVER
RIVER_FULL=unary_union([RIVER,ext_w,ext_e]).buffer(0)
if RIVER_FULL.geom_type!='Polygon': RIVER_FULL=max(RIVER_FULL.geoms,key=lambda g:g.area)
pass_polys=[]
for p in PASSAGES:
    pass_polys.append(segrect(p['a'],p['b'],p['w']))
stub_polys=[segrect(s['a'],s['b'],s['w']) for s in STUBS]
lock_polys=[segrect(o['start'],o['end'],o['L']['width']) for o in lockout]
# connectivity: each passage must touch two docks
for p,pp in zip(PASSAGES,pass_polys):
    hits=[k for k,dp in dockpolys.items() if pp.intersects(dp)]
    if len(hits)<2: problems.append('passage %s touches %s'%(p['id'],hits))
WATER=unary_union([RIVER_FULL]+list(dockpolys.values())+pass_polys+lock_polys+stub_polys).buffer(0)
for p in problems: print('PROBLEM',p)
for gi,g in enumerate(getattr(WATER,'geoms',[WATER])):
    ids=[k for k,p in dockpolys.items() if g.contains(p.representative_point())]
    if gi>0 or len(ids)<5: print(' part',gi,round(g.area),ids)
print('water parts',len(WATER.geoms) if hasattr(WATER,'geoms') else 1, [round(g.area) for g in getattr(WATER,'geoms',[WATER])][:12])
print('water type',WATER.geom_type)
import pickle
with open(DL_DIR / 'geom.pkl', 'wb') as fh:
    pickle.dump(dict(RIVER=RIVER,RIVER_FULL=RIVER_FULL,WATER=WATER,dockpolys=dockpolys,pass_polys=pass_polys,lock_polys=lock_polys,lockout=lockout,stub_polys=stub_polys), fh)
