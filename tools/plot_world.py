import json, matplotlib, sys, math
from pathlib import Path
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import Polygon as MP

TOOLS_DIR = Path(__file__).resolve().parent
DL_DIR = TOOLS_DIR / 'dl'
ROOT_DIR = TOOLS_DIR.parent
WORLD_JSON = ROOT_DIR / 'world.json'

with open(WORLD_JSON) as fh:
    W=json.load(fh)
view=[float(v) for v in sys.argv[1:5]]
fig,ax=plt.subplots(figsize=(16,11),dpi=80); ax.set_facecolor('#d8cfbf')
def tris(m,c):
    v=m['v']; I=m['i']
    for k in range(0,len(I),3):
        pts=[(v[I[k+j]*2],-v[I[k+j]*2+1]) for j in range(3)]
        ax.add_patch(MP(pts,color=c,lw=0))
tris(W['river_water'],'#6f9fbf'); tris(W['dock_water'],'#5f8faf')
def rect(x,z,L,D,a,c,alpha=1):
    ca,sa=math.cos(a),math.sin(a)
    pts=[(x+ca*L/2*sx-sa*D/2*sz,-(z+sa*L/2*sx+ca*D/2*sz)) for sx,sz in((-1,-1),(1,-1),(1,1),(-1,1))]
    ax.add_patch(MP(pts,color=c,lw=0,alpha=alpha))
x0,x1,z0,z1=view
inb=lambda x,z: x0-200<x<x1+200 and z0-200<z<z1+200
col={'wh':'#8a4a3a','shed':'#999','ind':'#665','deal':'#b09060'}
for b in W['buildings']:
    if inb(b[0],b[1]): rect(b[0],b[1],b[2],b[3],b[5],col[b[6]])
for b in W['houses']:
    if inb(b[0],b[1]): rect(b[0],b[1],b[2],b[3],b[5],'#a08070',0.6)
for b in W['timber']:
    if inb(b[0],b[1]): rect(b[0],b[1],b[2],b[3],b[5],'#e0c080')
for s in W['ships']:
    if inb(s[0],s[1]): rect(s[0],s[1],s[4],s[5],s[2],'#111' if s[3]!='sbarge' else '#a33')
for c in W['cranes']:
    if inb(c[0],c[1]): ax.plot(c[0],-c[1],'k.',ms=3)
for L in W['locks']:
    for g in (L['g1'],L['g2']): ax.plot(g[0],-g[1],'r*')
ax.set_xlim(x0,x1); ax.set_ylim(-z1,-z0); ax.set_aspect('equal')
plt.savefig(str(DL_DIR / 'world_view.png'), bbox_inches='tight')
