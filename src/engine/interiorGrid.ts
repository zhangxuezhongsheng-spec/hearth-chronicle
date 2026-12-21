// East annexes keep world-space entrances, service points and chest coordinates fixed.
// Each plan begins behind the counter and opens onto the circulation aisle.
const wings: Record<string,string[]> = {
  T: ['bblwlbb','.o...o.','.......','..rrr..','.......','.o...o.','b.....b'],
  I: ['zn#nz','..#..','...rr','..#..','..#nz','..###','...lp'],
  B: ['pl.llp','..rr..','.orrp.','..rr..','..rr..','..oo..','p....p'],
  G: ['lll.ll','......','..oo..','..oo..','......','L....L'],
  C: ['p.oo.p','..rr..','..rr..','..rr..','..rr..','p....p'],
  F: ['bwwbL','....L','..oo.','.....','b..LL'],
  S: ['lllLL','.....','..ll.','.....','L..bb'],
  D: ['lll.p','....r','..o.r','..o.r','p...r'],
  J: ['plllp','.rrr.','.rur.','.rrr.','p...p'],
  M: ['llwll','..r..','.rrr.','..r..','l...l'],
  N: ['ll#l','..#.','....','..o.','b...'],
  X: ['Llll','...l','..oo','....','L..b'],
  K: ['pllp','...n','..rz','..rr','p..p'],
}

export function interiorGrid(town:string, region:string, id:string, grid:string[]):string[] {
  if (!id.endsWith('_in') || ['novice_village','soriel','rivervale','dawnlight'].includes(town)) return grid
  const role=grid.join('').match(/[TIBGCFSDJMNXK]/)?.[0]
  const wing=role && wings[role]
  if (!wing || wing.length!==grid.length-2 || !grid.every(row=>row.endsWith('#'))) return grid
  // Regional end bays: reflecting pool, bamboo court, hearth, cargo gallery, cistern.
  const bay:Record<string,string[]> = {
    forest:['pp','.p','.~','.~','.p','pp','pp'],
    yanhua_south:['pl','..','rp','rp','..','pl','pp'],
    north:['lw','.w','..','..','.b','bL','LL'],
    east_sea:['Lb','..','.L','..','.b','bL','LL'],
    west:['pp','..','.~','..','pp','bp','bp'],
    south:['ll','.w','.r','.r','.w','ll','bb'],
    yanhua_north:['bw','..','rr','rr','..','bp','LL'],
  }
  const alcove=bay[town==='coast_ferry'?'east_sea':region] ?? ['pl','..','..','.p','..','lp','pp']
  const flip=[...town+id].reduce((n,c)=>n+c.charCodeAt(0),0)%2
  const edge='#'.repeat(wing[0]!.length+3)
  return grid.map((row,y)=>{
    if (!y || y===grid.length-1) return row+edge
    const bayRow=alcove[flip ? wing.length-y : y-1]!
    const open=y===4 || (role!=='I' && role!=='B' && role!=='N' && y===3) || (role==='T' && y===5)
    const prefix=open ? row.slice(0,-2)+row.slice(-2,-1).replace(/[bwLpol]/,'.')+'.' : row
    return prefix+wing[y-1]+bayRow+'#'
  })
}


