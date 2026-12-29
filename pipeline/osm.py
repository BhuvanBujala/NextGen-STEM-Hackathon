"""Downloads the road network and public buildings for roads.py from OpenStreetMap (Overpass). Run from the project folder."""
import concurrent.futures as cf, json, time, requests, sys
S=requests.Session(); S.headers["User-Agent"]="flood-map-research/1.0"; W,SO,E,N=-96.10,29.34,-95.45,29.86
U=["https://overpass-api.de/api/interpreter","https://overpass.kumi.systems/api/interpreter"]
from pathlib import Path; D=Path("data/raw/roads"); D.mkdir(parents=True,exist_ok=True)
def ask(q,f):
    if f.exists(): return f"{f.name} kept"
    for k in range(6):
        try:
            r=S.post(U[k%2],data={"data":q},timeout=240)
            if r.ok and '"elements"' in r.text[:3000]: f.write_bytes(r.content); return f"{f.name} {len(r.content)>>20} MB"
        except Exception as e: pass
        time.sleep(8*(k+1))
    return f"{f.name} FAILED"
J=[]; nx,ny=3,2
for i in range(nx):
    for j in range(ny):
        b=(SO+(N-SO)*j/ny,W+(E-W)*i/nx,SO+(N-SO)*(j+1)/ny,W+(E-W)*(i+1)/nx)
        J.append((f'[out:json][timeout:200];way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"]({",".join(map(str,b))});out body geom qt;',D/f"r{i}{j}.json"))
b=f"{SO},{W},{N},{E}"
J.append((f'[out:json][timeout:120];(nwr["amenity"~"^(school|community_centre|shelter|hospital|library|place_of_worship|college|university|events_venue|conference_centre|townhall)$"]["name"]({b});nwr["leisure"~"^(sports_centre|stadium)$"]["name"]({b}););out tags center qt;',D/"places.json"))
with cf.ThreadPoolExecutor(2) as ex:
    for x in ex.map(lambda a: ask(*a),J): print(x,flush=True)
