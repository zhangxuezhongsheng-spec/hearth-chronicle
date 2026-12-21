import type { GameState } from './types'
import { blocksFor } from './grid'
import { findLocation } from './data'

// Old plot, frontage, landmark, door, chests and searchable street props.
const moves = [
  {town:'shadow_vale', from:'low', offset:26,
    points:{'13,8':[7,14],'13,9':[7,15],'11,7':[5,8],'10,5':[5,4],'16,12':[10,15],'2,13':[2,15],'12,9':[1,11]}},
  {town:'silent_tomb', from:'cathedral', offset:24,
    points:{'9,8':[7,14],'9,9':[7,15],'11,8':[5,8],'6,2':[5,4],'1,13':[2,15],'8,9':[1,11],'17,11':[10,12]}}
] as const

export function migrateMarketWards(s: GameState) {
  for (const {town,from,offset,points} of moves) {
    // Custom worlds may retain the two original districts.
    const loc=findLocation(town)
    if(!loc)continue
    const blocks = blocksFor(loc)
    if (blocks.some(b=>b.id===from) || !blocks.some(b=>b.id==='market' && b.grid[0]?.length===offset+12)) continue
    const old=town+'/'+from, next=town+'/market'
    const lookup: Record<string,readonly number[]> = points
    const seen=new WeakSet<object>()
    function move(value:unknown) {
      if (!value || typeof value!=='object' || seen.has(value)) return
      seen.add(value)
      const rec=value as Record<string,unknown>
      if(rec.area===old){
        rec.area=next
        if(typeof rec.x==='number' && typeof rec.y==='number'){
          const [x,y]=lookup[rec.x+','+rec.y] ?? [5,9]
          rec.x=offset+x!
          rec.y=y!
          if(rec.street)rec.street={x:offset+7,y:15}
        }
      }
      if(rec.homeArea===old)rec.homeArea=next
      for(const child of Object.values(rec))move(child)
    }
    for(const prefix of ['opened:','searched:']){
      for(const [key,[x,y]] of Object.entries(lookup)){
        const id=prefix+old+':'+key
        if(s.flags && id in s.flags){
          s.flags[prefix+next+':'+(offset+x!)+','+y]=s.flags[id]!
          delete s.flags[id]
        }
      }
    }
    move(s)
  }
}
