import pickle, matplotlib, sys, math
from pathlib import Path
matplotlib.use('Agg')
import matplotlib.pyplot as plt

TOOLS_DIR = Path(__file__).resolve().parent
DL_DIR = TOOLS_DIR / 'dl'
sys.path.insert(0, str(TOOLS_DIR))
from world_def import *
with open(DL_DIR / 'geom.pkl', 'rb') as fh:
    G=pickle.load(fh)
def fillp(ax,p,c,a=1,ec=None):
    gs=p.geoms if hasattr(p,'geoms') else [p]
    for g in gs:
        x,y=g.exterior.xy; ax.fill(x,[-v for v in y],color=c,alpha=a,ec=ec,lw=0.5)
        for r in g.interiors:
            x,y=r.xy; ax.fill(x,[-v for v in y],color='#e8e0d0')
views={'all':None,'west':(-6500,-2000,-1800,800),'surrey':(-4200,-1300,-1300,1200),'isle':(-2300,300,-1500,1200),'east':(-800,3000,-1600,400),'royals':(800,6000,-1200,600)}
which=sys.argv[1] if len(sys.argv)>1 else 'all'
fig,ax=plt.subplots(figsize=(16,10) if which!='all' else (26,8),dpi=80)
ax.set_facecolor('#e8e0d0')
fillp(ax,G['WATER'],'#6f9fbf')
for o in G['lockout']:
    g1,g2=o['g1'],o['g2']; d=o['dir']; w=o['L']['width']; n=(-d[1],d[0])
    for g in (g1,g2):
        ax.plot([g[0]-n[0]*w/2,g[0]+n[0]*w/2],[-(g[1]-n[1]*w/2),-(g[1]+n[1]*w/2)],'r-',lw=2)
    ax.text(g2[0],-g2[1],o['L']['id'],fontsize=7,color='darkred',clip_on=True)
for d in DOCKS:
    p=G['dockpolys'][d['id']].centroid; ax.text(p.x,-p.y,d['id'],fontsize=6,clip_on=True)
for p in PASSAGES:
    ax.text((p['a'][0]+p['b'][0])/2,-(p['a'][1]+p['b'][1])/2,p['id'],fontsize=6,color='green',clip_on=True)
ax.set_aspect('equal')
if views[which]: x0,x1,z0,z1=views[which]; ax.set_xlim(x0,x1); ax.set_ylim(-z1,-z0)
else: ax.set_xlim(-7000,8000); ax.set_ylim(-2600,2000)
ax.grid(True,lw=0.3)
plt.savefig(str(DL_DIR / f'geom_{which}.png'), bbox_inches='tight')
