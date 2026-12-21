// Snow retention is surface coverage, independent of today's precipitation.
// Family, winter snow retention, local signature blossom.
const cities={
 soriel:['temperate',.64,0xf4aed2],rhineburg:['temperate',.83,0xf1cd78],
 dawnlight:['temperate',.62,0xffc657],albena:['temperate',.7,0xe8bbf7],
 rivervale:['temperate',.95,0xffeae7],novice_village:['temperate',.76,0xf78f89],
 ironforge:['alpine',.92,0x97c4fd],greyrock:['alpine',.87,0xffcdc3],
 snowridge:['alpine',1,0xcdd7ff],windhammer:['alpine',.96,0xffba53],
 silvermoon:['forest',.55,0xadcfff],mosswhisper:['forest',.42,0xc1f47d],windspeak:['forest',.78,0xe8b1f4],
 tidehaven:['coast',.07,0xff927c],canglue:['coast',.08,0xbdb4fb],coral_bay:['coast',0,0xff6a82],
 coast_ferry:['coast',.26,0xffd58c],ashport:['coast',.02,0xe28559],quanzhou:['coast',.04,0xf49595],
 sandcastle:['arid',0,0xf58342],stilltide_oasis:['arid',0,0xe98dcc],sunscorch:['arid',0,0xffc143],
 moltenhold:['arid',0,0xff633a],bone_hills:['arid',.02,0xdaa965],
 rotmarsh:['marsh',.05,0xde9df3],shadow_vale:['marsh',.23,0x887bee],
 silent_tomb:['marsh',.33,0xc6c8ec],bloodplume:['marsh',.17,0xf05973],
 longan:['east',.48,0xee878b],pingjiang:['east',.28,0xf29ec2],qingqiu:['east',.44,0xffb5df],
 jinzhang:['steppe',.75,0xe6b04a],yinghe:['steppe',.65,0xc9a3fa]
}
// spring shoots, summer canopy, autumn foliage, winter undergrowth
const biome={
 temperate:[0x96b954,0x527d3e,0xce762b,0x82866c],
 alpine:[0x649979,0x376c59,0xb28739,0x486578],
 forest:[0x6dc597,0x248372,0xc89b46,0x548791],
 coast:[0x89b767,0x39905c,0xc69348,0x619280],
 arid:[0xa1ae54,0xbe8c42,0x995435,0x9e9563],
 marsh:[0x758954,0x476959,0x994443,0x746177],
 east:[0x97b74f,0x488957,0xc74225,0x657e6d],
 steppe:[0x96ad5b,0x768843,0xc89646,0x98836e]
}
function blend(a,b,t){
 let out=0
 for(const k of [0,8,16])out|=Math.round(((a>>k)&255)*(1-t)+((b>>k)&255)*t)<<k
 return out
}
export function cityClimate(key,season){
 const town=key.split('/')[0],entry=cities[town]
 if(!entry)return null
 const [family,retention,bloom]=entry
 const i=Math.max(0,['spring','summer','autumn','winter'].indexOf(season))
 const snow=i===3?retention:family==='alpine'?(town==='snowridge'?[.54,.12,.38]:[.17,0,.08])[i]:0
 const dry=family==='arid'?[.44,.98,.8,.55][i]:family==='steppe'?[.15,.42,.82,.55][i]:[.04,.08,.44,.34][i]
 const mid=biome[family][i]
 const leaf=blend(mid,bloom,i===0?.18:i===2?.14:.04)
 const foliage=[blend(mid,0x101f31,.6),blend(mid,0x16283b,.32),mid,leaf,blend(leaf,0xffdf85,.31),blend(leaf,0xfff7cf,.56)]
 const ground=blend(blend(mid,0xae964f,i===2?.6:.19),0xd3e4f0,snow)
 const turf=[blend(ground,0x383448,.16),ground,blend(ground,0xf8e7bb,.18)]
 const flowers=i===0?[bloom,0xffe9bd,blend(bloom,0xffffff,.42)]:i===1?[0xffcd43,bloom,0xfc7966]:
 i===2?[0xbf4722,0xe99932,0xf4ca66]:[0x9d2839,0xdc554c,0xf7e2cd]
 return {family,season:season||'spring',snow,dry,town,foliage,turf,flowers}
}

// Seed each patch independently. A change of season must not move houses or props.
export function dressVerge(area,climate,B,height){
 const {snow,season,flowers,foliage,family}=climate
 const fall=season==='autumn',spring=season==='spring'
 const grass=/^(grass|tree|snow_tree|bush|plant|ground|snow|dead_tree)$/
 for(let n=0;n<area.cells.length;n++){
  const cell=area.cells[n],k=cell.kind
  if(cell.bldg||!grass.test(k)&&!['road','plaza','alley','path'].includes(k))continue
  let seed=Math.imul(n+393,2654435761)>>>0
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const x=n%area.width-16,z=Math.floor(n/area.width)-10,y=height(z,x)
  if(Math.abs(height(z+.44,x)-height(z-.44,x))>.035)continue
  const wild=grass.test(k)
  if(!wild&&![n-1,n+1,n-area.width,n+area.width].some(j=>grass.test(area.cells[j]?.kind)))continue
  const u=x+random()*.62-.31,v=z+random()*.62-.31
  if(snow>.12&&random()<snow*(wild?.85:.46)){
   for(let j=0;j<3;j++){
    const s=.32-j*.075
    B(u+j*.063,y+.02+j*.034,v,s*1.5,.045,s,[0xacc4d9,0xd1e0ed,0xe7f0fa][j])
   }
  }else if((spring||fall)&&random()<(wild?.61:.34)){
   for(let j=0;j<5;j++){
    const a=u+random()*.52-.26,b=v+random()*.48-.24
    B(a,y+.022,b,fall?.088:.047,.013,.046,flowers[j%3],(random()-.5)*.25)
   }
  }else if(wild&&random()<.26){
   const reed=family==='coast'||family==='steppe'||family==='marsh'
   for(let j=-1;j<=1;j++){
    const h=(reed?.36:.16)*(.65+random()*.58)
    B(u+j*.061,y+h/2,v,.036,h,.034,foliage[j+2],-j*.32)
    if(reed||spring)B(u+j*.1,y+h,v,.064,reed?.118:.052,.063,reed?0xdcb16c:flowers[j+1])
   }
  }
 }
}
