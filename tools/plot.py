import json, matplotlib
from pathlib import Path
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from shapely.geometry import shape, Point

TOOLS_DIR = Path(__file__).resolve().parent
DL_DIR = TOOLS_DIR / 'dl'

with open(DL_DIR / 'water_raw.json') as fh:
    w=shape(json.load(fh))
fig,ax=plt.subplots(figsize=(24,7),dpi=90)
for p in w.geoms:
    x,y=p.exterior.xy; ax.fill(x,y,color='#7aa6c2')
marks={'GreenlandLock':(-0.03285,51.49592),'Barrier':(0.0369,51.4966),'LimehouseLock':(-0.036693,51.510098),'TowerBr':(-0.0754,51.5055),'LondonBr':(-0.0877,51.5079),'ShadwellBasin':(-0.0531,51.5081),'KGV?':(0.06,51.5025),'RVD':(0.0297,51.5058),'StKath':(-0.0716,51.5068),'Woolwich ferry':(0.062,51.4955)}
for k,(x,y) in marks.items():
    ax.plot(x,y,'r.'); ax.text(x,y,k,fontsize=8)
ax.set_aspect(1/0.6225); ax.grid(True,lw=0.3)
ax.set_xticks([i/100 for i in range(-11,12)])
plt.savefig(str(DL_DIR / 'water.png'), bbox_inches='tight')
