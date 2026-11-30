# Port of London, 1938 — hand-authored dock geometry (lat/lon anchors) on top of the
# real river outline. Local frame: x east (m), z south (m), origin 51.5N 0.0E. y up, 0 = Trinity High Water.
import math
LAT0 = 51.5; LON0 = 0.0
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110540

def P(lat, lon):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)

def dirb(b):  # compass bearing -> unit xz
    r = math.radians(b); return (math.sin(r), -math.cos(r))

def rect(lat, lon, L, W, bearing):
    cx, cz = P(lat, lon); d = dirb(bearing); n = (-d[1], d[0])
    hl, hw = L / 2, W / 2
    return [(cx + d[0]*sl*hl + n[0]*sw*hw, cz + d[1]*sl*hl + n[1]*sw*hw)
            for sl, sw in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

def box(lat1, lon1, lat2, lon2):
    a = P(lat1, lon1); b = P(lat2, lon2)
    x0, x1 = sorted((a[0], b[0])); z0, z1 = sorted((a[1], b[1]))
    return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]

def poly(*ll):
    return [P(a, b) for a, b in ll]

FT = 0.3048

# ---------------------------------------------------------------- dock systems
SYSTEMS = {
 'stk': dict(name="St Katharine Docks", opened=1828, short="St Katharine",
   note="Telford's compact docks beside the Tower, opened 1828. Hardwick's warehouses stand right on the quay edge so goods could be swung straight from ship to store. In the 1930s the PLA used them for wool, sugar, rubber and luxury goods — ivory, scent, shells and indigo."),
 'ldn': dict(name="London Docks", opened=1805, short="London Docks",
   note="Wapping's great bonded docks, opened 1805. By the early 1930s they handled the widest range of goods in the port: wine and brandy in miles of vaults, wool, rubber, ivory, spices, drugs, quicksilver and dried fruit. London still landed almost all of Britain's pepper."),
 'rcd': dict(name="Regent's Canal Dock", opened=1820, short="Regent's Canal Dock",
   note="Where the port met the canal network. Colliers and coasters discharged into narrowboats and lighters bound for the Regent's Canal and Limehouse Cut. The 350 × 60 ft ship lock was built in 1869 because the old cut was too narrow for the big steam colliers."),
 'scd': dict(name="Surrey Commercial Docks", opened=1807, short="Surrey Commercial",
   note="The only enclosed docks south of the river: a maze of docks and timber ponds on the Rotherhithe peninsula. They handled the bulk of London's softwood from Scandinavia, the Baltic and Canada, along with grain and Canadian cheese and bacon. Deal porters carried planks on their shoulders up swaying piles. Quebec Dock was cut from old timber ponds in 1926."),
 'wid': dict(name="West India Docks", opened=1802, short="West India",
   note="London's first great enclosed docks, opened in 1802 for West Indies produce. In the 1930s they still meant rum (about 40,000 puncheons lay in the vaults), sugar and hardwoods. The 1929 South Dock entrance and new passages joined them to Millwall in one impounded system. Fruit Lines leased the Canary Wharf berth in 1937."),
 'mil': dict(name="Millwall Docks", opened=1868, short="Millwall",
   note="The reversed-L docks of 1868 were London's grain port, home of the huge Central Granary. When it opened, the entrance lock was the largest in London: 80 ft wide, with two chambers. From 1928 ships could also reach Millwall through the passage from the West India South Dock."),
 'eid': dict(name="East India Docks", opened=1806, short="East India",
   note="Built 1803–06 at Blackwall for the East India Company's great ships, the Blackwallers. The entrance basin and lock were enlarged several times. In the 1930s they handled coasting and general trade in the shadow of the Blackwall Tunnel."),
 'roy': dict(name="The Royal Docks", opened=1855, short="Royal Docks",
   note="Victoria (1855), Albert (1880) and King George V (1921). Together they formed the largest sheet of impounded dock water in the world: 230 acres and eleven miles of quays. Liners from Australia, New Zealand and South America unloaded frozen and chilled meat, grain, tobacco, wool and fruit here. In 1937–38 the PLA was building 3,000 ft of new deep-water quay on the north side of the Victoria Dock."),
}

# ---------------------------------------------------------------- docks (water bodies at THW)
DOCKS = []
def dock(id, sys, name, pts, kind='dock', depth=-9.0):
    DOCKS.append(dict(id=id, sys=sys, name=name, poly=pts, kind=kind, depth=depth))

# St Katharine
dock('stk_basin', 'stk', 'Central Basin', box(51.50663, -0.0727, 51.50722, -0.0716))
dock('stk_west',  'stk', 'West Dock',     box(51.50705, -0.0749, 51.50810, -0.0731))
dock('stk_east',  'stk', 'East Dock',     box(51.50708, -0.0712, 51.50808, -0.0695))
# London Docks
dock('ldn_west',  'ldn', 'Western Dock',  box(51.5078, -0.0682, 51.5100, -0.0624))
dock('ldn_tob',   'ldn', 'Tobacco Dock',  box(51.5086, -0.0607, 51.5094, -0.0591))
dock('ldn_east',  'ldn', 'Eastern Dock',  box(51.5083, -0.0585, 51.5092, -0.0551))
dock('ldn_shad',  'ldn', 'Shadwell New Basin', box(51.5080, -0.0545, 51.5097, -0.0522))
# Regent's Canal Dock
dock('rcd_basin', 'rcd', "Regent's Canal Dock", box(51.5107, -0.0394, 51.5126, -0.0350))
# Surrey Commercial
dock('scd_green', 'scd', 'Greenland Dock', rect(51.49505, -0.04015, 690, 132, 260))
dock('scd_south', 'scd', 'South Dock',     rect(51.49255, -0.03920, 330, 84, 262))
dock('scd_norway','scd', 'Norway Dock',    box(51.4966, -0.0368, 51.4978, -0.0345))
dock('scd_russia','scd', 'Russia Dock',    box(51.4978, -0.0384, 51.5022, -0.0367))
dock('scd_quebec','scd', 'Quebec Dock',    box(51.4962, -0.0438, 51.4985, -0.0400))
dock('scd_canada','scd', 'Canada Dock',    box(51.4962, -0.0488, 51.5002, -0.0466))
dock('scd_albion','scd', 'Albion Dock',    box(51.5006, -0.0483, 51.5024, -0.0464))
dock('scd_basin', 'scd', 'Surrey Basin',   box(51.5029, -0.0480, 51.5040, -0.0460))
dock('scd_lav',   'scd', 'Lavender Pond',  box(51.5030, -0.0384, 51.5046, -0.0362), kind='pond', depth=-3)
dock('scd_island','scd', 'Island Dock',    box(51.4990, -0.0445, 51.5002, -0.0410), kind='pond', depth=-3)
dock('scd_acorn', 'scd', 'Acorn Pond',     box(51.5005, -0.0440, 51.5020, -0.0405), kind='pond', depth=-3)
# West India
dock('wid_import','wid', 'Import Dock',    box(51.50570, -0.0248, 51.50710, -0.0128))
dock('wid_export','wid', 'Export Dock',    box(51.50405, -0.0248, 51.50515, -0.0128))
dock('wid_south', 'wid', 'South Dock',     box(51.50055, -0.0256, 51.50170, -0.0114))
dock('wid_bwb',   'wid', 'Blackwall Basin',box(51.50420, -0.0112, 51.50610, -0.0084))
dock('wid_poplar','wid', 'Poplar Dock',    box(51.50675, -0.0128, 51.50755, -0.0095))
# Millwall
dock('mil_inner', 'mil', 'Inner Dock',     box(51.49345, -0.0190, 51.49895, -0.0171))
dock('mil_outer', 'mil', 'Outer Dock',     box(51.49210, -0.0236, 51.49360, -0.0171))
# East India
dock('eid_import','eid', 'Import Dock',    box(51.50975, -0.0072, 51.51120, -0.0012))
dock('eid_export','eid', 'Export Dock',    box(51.50855, -0.0062, 51.50925, -0.0018))
dock('eid_basin', 'eid', 'Entrance Basin', box(51.50935, 0.0010, 51.51070, 0.0046))
# Royals
dock('roy_vic',   'roy', 'Royal Victoria Dock', box(51.50490, 0.0150, 51.50725, 0.0372))
dock('roy_vbasin','roy', 'Victoria Basin',      box(51.50555, 0.0116, 51.50735, 0.0152))
dock('roy_alb',   'roy', 'Royal Albert Dock',   box(51.50720, 0.0422, 51.50860, 0.0692))
dock('roy_abasin','roy', 'Albert Dock Basin',   box(51.50570, 0.0686, 51.50845, 0.0728))
dock('roy_kgv',   'roy', 'King George V Dock',  box(51.50175, 0.0452, 51.50345, 0.0680))

# ---------------------------------------------------------------- passages (same level, swing bridges)
PASSAGES = []
def passage(id, a, b, w, bridge=None, sys=None):
    PASSAGES.append(dict(id=id, a=a, b=b, w=w, bridge=bridge, sys=sys))
passage('stk_pw', P(51.50700, -0.0726), P(51.50740, -0.0733), 14, dict(type='swing', name='West Dock bridge'), 'stk')
passage('stk_pe', P(51.50700, -0.0717), P(51.50740, -0.0710), 14, dict(type='retract', name="Telford's footbridge"), 'stk')
passage('ldn_p1', P(51.5090, -0.0627), P(51.5090, -0.0603), 18, dict(type='swing', name='Wapping Lane bridge'), 'ldn')
passage('ldn_p2', P(51.5089, -0.0595), P(51.5089, -0.0580), 18, None, 'ldn')
passage('ldn_p3', P(51.5087, -0.0555), P(51.5088, -0.0541), 18, dict(type='swing', name='Shadwell bridge'), 'ldn')
passage('scd_p1', P(51.4964, -0.0429), P(51.4947, -0.0428), 24, dict(type='swing', name='Quebec passage bridge'), 'scd')  # quebec->greenland
passage('scd_p2', P(51.4975, -0.0466), P(51.4974, -0.0438), 24, dict(type='swing', name='Canada–Quebec passage'), 'scd')
passage('scd_p3', P(51.4970, -0.0358), P(51.4960, -0.0360), 20, dict(type='swing', name='Norway Cut bridge'), 'scd')
passage('scd_p4', P(51.4980, -0.0375), P(51.4975, -0.0365), 18, None, 'scd')
passage('scd_p5', P(51.5000, -0.0476), P(51.5009, -0.0474), 18, dict(type='swing', name='Albion Cut bridge'), 'scd')
passage('scd_p6', P(51.5023, -0.0472), P(51.5031, -0.0470), 18, dict(type='swing', name='Surrey Basin bridge'), 'scd')
passage('scd_p7', P(51.4946, -0.0405), P(51.4924, -0.0405), 16, None, 'scd')  # greenland -> south dock
passage('scd_p8', P(51.5019, -0.0376), P(51.5033, -0.0375), 16, None, 'scd')  # russia -> lavender
passage('scd_p9', P(51.4982, -0.0425), P(51.4993, -0.0425), 16, None, 'scd')  # quebec -> island
passage('scd_p10', P(51.4999, -0.0420), P(51.5008, -0.0420), 16, None, 'scd')  # island -> acorn
passage('scd_p11', P(51.5013, -0.0466), P(51.5013, -0.0438), 16, None, 'scd')  # albion -> acorn
passage('wid_p1', P(51.5064, -0.0133), P(51.5054, -0.0108), 20, dict(type='swing', name='Import–Blackwall bridge'), 'wid')
passage('wid_p2', P(51.5046, -0.0133), P(51.5046, -0.0108), 20, dict(type='swing', name='Export–Blackwall bridge'), 'wid')
passage('wid_p3', P(51.5050, -0.0240), P(51.5059, -0.0240), 20, None, 'wid')
passage('wid_p4', P(51.5041, -0.0190), P(51.5016, -0.0190), 24, dict(type='swing', name='South Dock passage bridge'), 'wid')
passage('wid_p5', P(51.5060, -0.0100), P(51.5068, -0.0102), 18, None, 'wid')
passage('mil_pass', P(51.50060, -0.0180), P(51.49890, -0.0180), 24, dict(type='swing', name='Millwall Passage bridge'), 'wid')
passage('eid_p1', P(51.5103, -0.0013), P(51.5101, 0.0012), 24, dict(type='swing', name='Import Dock bridge'), 'eid')
passage('eid_p2', P(51.5099, -0.0055), P(51.5091, -0.0055), 16, None, 'eid')
passage('roy_con', P(51.5061, 0.0370), P(51.5076, 0.0425), 24, dict(type='swing', name='Connaught Bridge'), 'roy')
passage('roy_kgvp', P(51.5033, 0.0668), P(51.5059, 0.0700), 30, dict(type='swing', name='KGV passage bridge'), 'roy')

# ---------------------------------------------------------------- entrance locks
LOCKS = []
def lock(id, sys, name, river_ll, dock_ll, width, chamber, sill_ft, dims, year, small_only=False, bridge=None, dock_id=None, note=''):
    LOCKS.append(dict(id=id, sys=sys, name=name, river=P(*river_ll), dockpt=P(*dock_ll), width=width,
        chamber=chamber, sill=-sill_ft*FT, dims=dims, year=year, small_only=small_only, bridge=bridge,
        dock_id=dock_id, note=note))

lock('stk_lock', 'stk', "St Katharine Entrance Lock", (51.5056, -0.0726), (51.50690, -0.0723), 45*FT, 180*FT, 28,
     "180 × 45 ft", "1828 · Thomas Telford", bridge=dict(type='swing', at='outer', name='Entrance swing bridge'), dock_id='stk_basin',
     note="Sunk deep enough that ships of 700 tons could enter at any state of the tide.")
lock('ldn_shad', 'ldn', "Shadwell New Entrance", (51.50660, -0.0500), (51.50870, -0.0532), 45*FT, 100, 28,
     "45 ft wide", "1858", bridge=dict(type='swing', at='inner', name='Glamis Road bridge'), dock_id='ldn_shad',
     note="Built 1854–58 when the Wapping and old Shadwell entrances proved too small for new steamers.")
lock('rcd_lock', 'rcd', "Regent's Canal Dock Ship Lock", (51.5090, -0.0369), (51.5114, -0.0370), 60*FT, 350*FT, 26,
     "350 × 60 ft", "1869", bridge=dict(type='swing', at='outer', name='Narrow Street bridge'), dock_id='rcd_basin')
lock('scd_surrey', 'scd', "Surrey Lock", (51.5056, -0.0470), (51.5034, -0.0470), 15, 78, 24,
     "", "1860s", bridge=dict(type='swing', at='outer', name='Rotherhithe Street bridge'), dock_id='scd_basin',
     note="The western entrance, into the Surrey Basin and its chain of timber docks.")
lock('scd_green', 'scd', "Greenland Lock", (51.49625, -0.0318), (51.49530, -0.0390), 80*FT, 550*FT, 35,
     "550 × 80 × 35 ft", "1894–1904 · Sir John Wolfe Barry", bridge=dict(type='swing', at='outer', name='Greenland swing bridge'), dock_id='scd_green',
     note="Rebuilt by the engineer of Tower Bridge; big enough for ocean-going liners.")
lock('mil_lock', 'mil', "Millwall Entrance Lock", (51.49300, -0.0292), (51.49290, -0.0225), 80*FT, 445*FT, 28,
     "80 ft wide, chambers of 247 & 198 ft", "1868", bridge=dict(type='swing', at='outer', name='Kingsbridge (Westferry Road)'), dock_id='mil_outer',
     note="London's largest lock when built. Opening the Kingsbridge for a ship held up a queue of traffic on Westferry Road, which locals called a 'bridger'.")
lock('wid_south', 'wid', "South Dock East Entrance", (51.50110, -0.0068), (51.50112, -0.0125), 80*FT, 550*FT, 35,
     "550 × 80 × 35 ft", "1929", bridge=dict(type='swing', at='outer', name="Preston's Road bridge"), dock_id='wid_south',
     note="The PLA's new entrance of 1926–29. Its gates still hang today.")
lock('wid_bw', 'wid', "Blackwall Entrance Lock", (51.50540, -0.0045), (51.50515, -0.0095), 80*FT, 145, 32,
     "", "rebuilt 1892–95", bridge=dict(type='swing', at='outer', name="Preston's Road (north) bridge"), dock_id='wid_bwb')
lock('eid_lock', 'eid', "East India Entrance Lock", (51.50760, 0.0052), (51.5099, 0.0030), 65*FT, 92, 28,
     "", "enlarged 1879 & 1897", bridge=dict(type='swing', at='inner', name='Entrance bridge'), dock_id='eid_basin')
lock('roy_west', 'roy', "Victoria Dock West Entrance", (51.5038, 0.0136), (51.5062, 0.0134), 80*FT, 80, 26,
     "", "1855", small_only=True, bridge=dict(type='swing', at='inner', name='Silvertown Way crossing'), dock_id='roy_vbasin',
     note="Closed to large craft by the late 1930s. Only lighters and small craft now use it.")
lock('roy_gall', 'roy', "Gallions Entrance Lock", (51.50480, 0.0800), (51.50660, 0.0718), 80*FT, 550*FT, 34,
     "550 × 80 ft", "1886", bridge=dict(type='swing', at='inner', name='Manor Way bridge'), dock_id='roy_abasin',
     note="Leads into the Albert Dock Basin.")
lock('roy_kgv', 'roy', "King George V Lock", (51.49930, 0.0748), (51.50255, 0.0670), 100*FT, 800*FT, 45,
     "800 × 100 × 45 ft", "1921", bridge=dict(type='swing', at='inner', name='KGV lock bridge'), dock_id='roy_kgv',
     note="The deepest entrance in the upper port: 45 ft below Trinity High Water over the sill.")

# dammed former West entrance of South Dock (impounding station) — dead-end stub
STUBS = [dict(id='wid_wstub', a=P(51.50112, -0.0258), b=P(51.50112, -0.0268), w=14)]

# ---------------------------------------------------------------- player vessels
VESSELS = {
 'tug':   dict(name="Steam tug  Kestrel",   L=30, B=7.5, T=3.4, air=8.2,  kn=11, desc="A Thames ship-handling tug. Small enough for every lock, and low enough to pass under Tower Bridge except near high water."),
 'coaster': dict(name="Steam coaster  Mary Ellis", L=68, B=10.8, T=4.6, air=24, kn=10, desc="A collier-coaster of 1,200 tons with tall masts, so Tower Bridge must lift for her. She is too long for St Katharine's 180-ft lock."),
 'liner': dict(name="Cargo liner  Tasman Pride", L=152, B=19.2, T=8.8, air=40, kn=12, desc="A 9,000-ton refrigerated liner of the Australia and New Zealand trade. Only the great entrances can take her, and on many she must wait for the tide."),
 'mtb':   dict(name="Motor Torpedo Boat  MTB 102", L=20.7, B=4.6, T=1.5, air=5.5, kn=40, desc="A 68-ft Vosper motor torpedo boat of 3,000 hp. Capable of 40 knots, she passes beneath Tower Bridge at any tide and fits every lock including Victoria Dock West."),
}
