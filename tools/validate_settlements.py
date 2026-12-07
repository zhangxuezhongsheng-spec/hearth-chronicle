# -*- coding: utf-8 -*-
"""Strict audit of settlement walkability and structural invariants."""
import json
from collections import deque
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data' / 'world'
BLOCKED = {
    'wall', 'water', 'manor', 'rampart', 'tree', 'fountain', 'house', 'bldg',
    'well', 'cart', 'fence', 'crate', 'plant', 'board', 'counter', 'table',
    'barrel', 'fireplace', 'shelf', 'nightstand', 'bush', 'rock', 'snow_tree',
    'tombstone', 'dead_tree', 'battlement', 'obsidian_rock', 'rot_stump',
    'lava_pool', 'bog_mire',
}

def load(file):
    return json.loads(file.read_text(encoding='utf-8'))

def audit():
    maps = load(DATA / 'maps.json')
    lms_raw = load(DATA / 'landmarks.json')
    lms = lms_raw.get('landmarks', lms_raw) if isinstance(lms_raw, dict) else lms_raw
    sms = load(DATA / 'special_maps.json').get('maps', {})
    homes = load(ROOT / 'data' / 'rules' / 'homes.json')
    geo = load(DATA / 'geography.json')
    loc_types = {l['id']: l['type'] for l in geo['locations']}
    lm_by_area = {}
    for lm in lms:
        if isinstance(lm, dict) and lm.get('at'):
            lm_by_area.setdefault(lm['at']['area'], []).append(lm)
    sm_by_area = {}
    for smid, sm in sms.items():
        for c in sm.get('connections', []):
            t = c.get('to') or {}
            if t.get('area') and not t['area'].startswith(('sm/', 'dawnlight/')):
                sm_by_area.setdefault(t['area'], []).append((smid, c))
    failures=[]; block_count=0; city_count=0
    for locid, loc in maps['maps'].items():
        if locid == 'dawnlight':
            continue
        city_count += 1
        seen_lots=0
        for b in loc.get('blocks', []):
            if b.get('indoor'):
                continue
            block_count += 1
            aid=f'{locid}/{b["id"]}'; rows=b['grid']; h=len(rows); w=len(rows[0]) if rows else 0
            if not w or any(len(r)!=w for r in rows):
                failures.append(f'{aid}: non-rectangular grid'); continue
            legend=maps['legend']; walk=set()
            for ch in set(''.join(rows)):
                # numeric links and declared door links are represented as walkable link cells in engine
                if ch.isdigit() or ch in (b.get('doors') or {}):
                    walk.add(ch); continue
                if legend.get(ch,{}).get('kind','wall') not in BLOCKED:
                    walk.add(ch)
            # All non-door building footprint cells become bldg blockers at runtime.
            building_blocked=set()
            for bd in b.get('buildings',[]):
                coords=bd.get('cells')
                if coords is None:
                    coords=[[x+bd.get('x',0),y+bd.get('y',0)] for y in range(bd.get('h',0)) for x in range(bd.get('w',0))]
                for x,y in coords:
                    if not bd.get('door') or [x,y] != [bd['door']['x'],bd['door']['y']]:
                        building_blocked.add((x,y))
            cells={(x,y) for y,row in enumerate(rows) for x,ch in enumerate(row) if ch in walk and (x,y) not in building_blocked}
            starts=[(x,y) for y,row in enumerate(rows) for x,ch in enumerate(row) if ch=='E' and ch in walk]
            if not starts:
                starts=[(x,y) for y,row in enumerate(rows) for x,ch in enumerate(row) if ch.isdigit() and ch in walk]
            if not starts and cells: starts=[min(cells,key=lambda p:(p[1],p[0]))]
            reach=set()
            if starts:
                q=deque([starts[0]]); reach.add(starts[0])
                while q:
                    x,y=q.popleft()
                    for nx,ny in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                        if (nx,ny) in cells and (nx,ny) not in reach:
                            reach.add((nx,ny)); q.append((nx,ny))
            isolated=cells-reach
            if isolated:
                failures.append(f'{aid}: {len(isolated)} isolated walkable cells; sample {sorted(isolated)[:8]}')
            # Buildings cannot overlap; doors must match a walkable tile and face a walkable street south.
            occupied={}
            for bd in b.get('buildings',[]):
                coords=bd.get('cells')
                if coords is None:
                    coords=[[x,y] for y in range(bd.get('h',0)) for x in range(bd.get('w',0))]
                    coords=[[x+bd.get('x',0),y+bd.get('y',0)] for x,y in coords]
                for x,y in coords:
                    if not (0<=x<w and 0<=y<h): failures.append(f'{aid}: building {bd["id"]} outside grid at {(x,y)}')
                    if (x,y) in occupied: failures.append(f'{aid}: buildings overlap at {(x,y)}')
                    occupied[(x,y)]=bd['id']
                d=bd.get('door')
                if d:
                    x,y=d['x'],d['y']
                    if not (0<=x<w and 0<=y<h): failures.append(f'{aid}: door outside grid {bd["id"]}')
                    elif [x,y] not in coords or (x,y+1) not in reach: failures.append(f'{aid}: inaccessible/malformed door {bd["id"]} at {(x,y)}')
            for lt in b.get('lots',[]):
                seen_lots+=1; x,y=lt['x'],lt['y']; sx,sy=lt['street']['x'],lt['street']['y']
                if not (0<=x<w and 0<=y<h and rows[y][x]=='.'): failures.append(f'{aid}: lot street plot is not dot at {(x,y)}')
                if not (0<=sx<w and 0<=sy<h and rows[sy][sx]=='.' and (sx,sy) in reach): failures.append(f'{aid}: lot street inaccessible/not dot at {(sx,sy)}')
                if not any(bd.get('door')=={'x':x,'y':y} for bd in b.get('buildings',[])): failures.append(f'{aid}: lot has no explicit building door at {(x,y)}')
            for lm in lm_by_area.get(aid,[]):
                x,y=lm['at']['x'],lm['at']['y']
                if not (0<=x<w and 0<=y<h and rows[y][x]=='.' and (x,y) in reach): failures.append(f'{aid}: invalid landmark {lm["id"]} at {(x,y)}')
            for smid,c in sm_by_area.get(aid,[]):
                t=c['to']; x,y=t['x'],t['y']
                if not (0<=x<w and 0<=y<h and rows[y][x] in ('#','~')): failures.append(f'{aid}: special entrance {smid} not wall/water at {(x,y)}')
                elif not any((x+dx,y+dy) in reach for dx,dy in ((1,0),(-1,0),(0,1),(0,-1))): failures.append(f'{aid}: special entrance {smid} has no reachable neighbor at {(x,y)}')
            # Catch orphan bridge runs by ensuring each + is connected to a real traversable network (covered by BFS).
        quota=homes['lots'].get(loc_types.get(locid,'town'),2)
        all_lots=sum(len(b.get('lots',[])) for b in loc.get('blocks',[]) if not b.get('indoor'))
        if all_lots!=quota: failures.append(f'{locid}: lots {all_lots} != quota {quota}')
        nobles=[b for b in loc.get('blocks',[]) if not b.get('indoor') and b.get('zone')=='noble']
        if nobles and not any(b.get('lots') for b in nobles): failures.append(f'{locid}: noble zone lacks a lot')
    rhine=next(b for b in maps['maps']['rhineburg']['blocks'] if b['id']=='gate')
    if not any('#' in row for row in rhine['grid']): failures.append('rhineburg/gate missing #')
    soriel=next(b for b in maps['maps']['soriel']['blocks'] if any('E' in row for row in b['grid']))
    es=[(x,y) for y,row in enumerate(soriel['grid']) for x,c in enumerate(row) if c=='E']
    marks=[(x,y,c) for y,row in enumerate(soriel['grid']) for x,c in enumerate(row) if c in '123456789']
    if es and marks:
        ex,ey=es[0]; closest=min(marks,key=lambda p:abs(p[0]-ex)+abs(p[1]-ey))
        dest=soriel.get('links',{}).get(closest[2])
        target=next((b['name'] for b in maps['maps']['soriel']['blocks'] if b['id']==dest),'')
        if '渡口' in target: failures.append('soriel gate nearest link is harbor/river ferry')
    print(f'Audited {city_count} settlements / {block_count} outdoor blocks')
    print(f'Failures: {len(failures)}')
    for e in failures[:300]: print('FAIL:',e)
    if len(failures)>300: print(f'... {len(failures)-300} more')
    return bool(failures)

if __name__=='__main__':
    raise SystemExit(1 if audit() else 0)
