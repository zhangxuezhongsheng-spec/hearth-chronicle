// Wilderness dressing is anchored to the generated cells, not the camera or spawn order.
export function wildEcology({area,climate,B,boxes,site,boss},floor){
 const {cells,width:w,height:h}=area,trees=[],lamps=[],harvest=[]
 const {family,foliage:F,flowers,snow,season}=climate
 const arid=family==='arid',heath=family==='steppe',ice=family==='alpine',wet=family==='marsh'
 const wood=0x77442a,bark=0x482d23,oak=0xb77b44,iron=0x393642,gold=0xf2bd54
 const stone=ice?[0x414459,0x717990,0xa1a7b4]:arid?[0x854432,0xb7794c,0xe8ae76]:[0x545054,0x877f77,0xb0ab99]
 const sides=[-1,1]
 const kind=(i,j)=>i>=0&&j>=0&&i<w&&j<h?cells[j*w+i]?.kind:'wall'
 const fir=ice||family==='east'||area.location==='rivervale'
 const forest=!arid&&!heath
 const meadow=['grass','tallgrass','snow','swamp_ground']
 // Layer progressively taller silhouettes behind the perimeter, preserving the river mouth.
 if(forest){
  function border(i,j,n,layer){
   const a=Math.max(0,Math.min(w-1,Math.round(i))),b=Math.max(0,Math.min(h-1,Math.round(j)))
   if(['water','bridge','lava_pool'].includes(kind(a,b)))return
   const x=i-16+.41*Math.sin(17*n+layer),z=j-10+.39*Math.cos(n*7+layer)
   const height=(layer===0?3.1:5.6)+1.5*Math.abs(Math.sin(n*5.3))
   trees.push([x,z,height,fir&&n%3?6:n%2?4:0,floor(z,x)-.12])
  }
  for(let layer=0;layer<5;layer++){
   const offset=.64+layer*1.76,step=layer?2.65:1.92
   for(let i=-2-layer*2,n=1;i<w+2+layer*2;i+=step,n++){
    border(i,-offset,n,layer)
    border(i+.5,h-1+offset,n+2,layer)
   }
   for(let j=0,n=1;j<h;j+=step,n++){
    border(-offset,j,n+2,layer)
    border(w-1+offset,j+.65,n+1,layer)
   }
  }
 }
 const ring=['wall','tree','snow_tree','dead_tree','rock','bush','rot_stump','obsidian_rock']
 for(let n=0;n<cells.length;n++){
  const c=cells[n],k=c.kind,i=n%w,j=Math.floor(n/w),x=i-16,z=j-10,y=floor(z,x)
  if(boss&&Math.abs(x-site.x)<=5&&z<=site.z-2&&z>=site.z-4&&ring.includes(k))continue
  if(site&&Math.abs(x-site.x)<=2&&Math.abs(z-site.z)<=1)continue
  let seed=Math.imul(n+3181,2654435761)>>>0
  const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const q=(u,a,v,l,b,d,col,r=0)=>B(x+u,y+a,z+v,l,b,d,col,r)
  const foot=(u,v)=>floor(z+v,x+u)-y
  const around=[kind(i,j-1),kind(i,j+1),kind(i-1,j),kind(i+1,j)]
  const riverside=around.some(e=>e==='water'||e==='bog_mire')
  function rock(black=false,scale=1){
   const pal=black?[0x261c29,0x463342,0x6d4a52]:stone
   for(let a=0;a<4;a++){
    const u=a?rnd()*.64-.32:0,v=a?rnd()*.64-.32:0
    const b=scale*(a?.17+rnd()*.35:.48+rnd()*.42),l=a?.19+rnd()*.23:.63
    const f=foot(u,v),r=(rnd()-.5)*.54
    q(u,f+b*.38,v,l,b,l*.91,pal[a%2],r)
    q(u-.02,f+b*.78,v,l*.83,b*.25,l*.82,black&&a===2?0xd65127:snow>.4?0xd6e3ee:pal[2],r)
    if(a===0&&!black&&!snow&&!arid)for(let d=0;d<4;d++)q(u-.15+d*.09,f+b*.9+d*r*.07,v+.16,.14,.065,.16,F[2+d%2],r)
   }
  }
  function shrub(scale){
   for(let a=0;a<7;a++){
    const u=rnd()*.64-.32,v=rnd()*.55-.27,b=scale*(.26+rnd()*.37),f=foot(u,v)
    q(u,f+b*.4,v,.29,b,.26,F[1+a%2],.22*Math.sin(a))
    q(u,f+b*.88,v,.22,b*.25,.21,snow>.3?0xe3edf1:F[3+a%2])
    if(snow<.2&&a%2===0)q(u+.03,f+b*.99,v+.092,.059,.056,.055,flowers[a%3])
   }
  }
  function snag(){
   q(0,.5,0,.23,1.13,.22,bark)
   q(.06,1.26,0,.13,.51,.13,wood,-.22)
   for(const s of sides){
    q(.18*s,.67+s*.12,0,.115,.53,.12,wood,-s*.81)
    q(.36*s,.98+s*.12,0,.073,.26,.09,bark,s*.12)
    q(.21*s,.09,.09,.39,.13,.21,bark,-s*.28)
   }
  }
  if(k==='wall'||k==='tree'||k==='snow_tree'){
   // Keep the near edge low: trees should frame the route, never mask the exit.
   const near=[1,2,3,4].find(d=>!ring.includes(kind(i,j-d)))
   const cap=near?near*.78:4.9
   const evergreen=k==='snow_tree'||ice||area.location==='rivervale'&&i<9
   if(k==='wall'&&(arid||heath&&rnd()<.68))rock(false,.64+rnd()*cap*.45)
   else if(wet&&rnd()<.32&&cap>1.7)snag()
   else if(cap<1.5){if(forest&&n%3!==1)trees.push([x,z,2.05+rnd(),fir?6:4,y]);else shrub(.87)}
   else if(k!=='wall'||rnd()<.58){
    const t=evergreen?6:family==='east'||family==='forest'?rnd()<.45?3:4:Math.floor(rnd()*3)
    trees.push([x,z,Math.min(cap,2.55+rnd()*2.62),t,y])
    q(0,.21,0,.17,.51,.16,wood)
   }else if(around.some(e=>e!=='wall'))shrub(1.3)
   continue
  }
  if(forest&&(k==='rock'||k==='bush')&&!around.includes('exit')){
   trees.push([x-.14,z-.06,2.7+rnd()*1.35,ice||i<9?6:family==='east'?3:1,y])
  }
  if(meadow.includes(k)){
   // Saplings at the intersection of four meadow cells, outside the centres of walkable tiles.
   if(forest&&[kind(i-1,j),kind(i,j-1),kind(i-1,j-1)].every(v=>meadow.includes(v))&&rnd()<.31){
    trees.push([x-.49,z-.49,2.15+rnd()*1.31,ice||i<9?6:rnd()<.52?0:3,floor(z-.49,x-.49)])
   }
   if(snow<.6&&rnd()<.72){
    const u=rnd()*.62-.31,v=rnd()*.62-.31,fl=flowers[n%3]
    for(let a=-2;a<=2;a++){
     const b=.095+rnd()*.18,f=foot(u+a*.07,v)
     q(u+a*.07,f+b*.38,v,.074,b,.075,F[1+(a+2)%4],-.29*a)
     if(!ice&&a%2===0&&season!=='winter'){
      q(u+a*.1,f+b*.85,v,.084,.071,.079,fl)
      q(u+a*.1+.014,f+b*.93,v+.025,.037,.046,.028,0xffd570)
     }
    }
   }
  }
  if(k==='rock'||k==='obsidian_rock')rock(k==='obsidian_rock')
  if(k==='bush')shrub(1.15)
  if(k==='dead_tree')snag()
  if(k==='rot_stump'){
   for(let a=0;a<4;a++)q(0,a*.14,0,.54-a*.069,.17,.5-a*.059,a===3?oak:bark)
   for(const s of sides)q(s*.21,.16,.17,.17,.09,.16,0xc38145)
  }
  if(k==='battlement'){
   for(let a=0;a<4;a++)q(0,a*.23+.11,0,.99,.225,.78,stone[a%2])
   q(0,.96,0,1,.14,.87,stone[2]);q(0,1.16,0,.46,.29,.73,stone[1])
  }
  if(k==='tombstone'){
   q(0,.09,0,.72,.16,.46,stone[0])
   q(0,.45,0,.49,.66,.22,stone[1],.06)
   q(-.02,.79,0,.34,.11,.22,stone[2])
   q(0,.52,.12,.041,.26,.02,iron);q(0,.59,.122,.19,.039,.02,iron)
  }
  if(k==='tallgrass'||riverside&&['grass','swamp_ground','sand'].includes(k)){
   for(let a=0;a<10;a++){
    const u=rnd()*.84-.42,v=rnd()*.84-.42,b=(riverside?.32:.18)+rnd()*.23,r=(rnd()-.5)*.84,f=foot(u,v)
    q(u,f+b*.42,v,.055,b,.05,snow>.38?0xc7be9d:F[1+a%4],r)
    if(riverside&&a%4===0)q(u-Math.sin(r)*b*.52,f+b*.95,v,.062,.13,.064,0x93552e,r)
    if(!riverside&&a===4&&season==='spring')q(u,f+b,v,.087,.064,.074,flowers[n%3])
   }
  }
  if(k==='water'&&around.includes('grass')&&rnd()<.4){
   for(let a=0;a<3;a++)q(rnd()*.5-.25,area.location==='rivervale'?-.399:-.149,rnd()*.52-.26,.14,.014,.13,0x557a47)
  }
  if(k==='exit'||k==='link'){
   q(-.39,.57,0,.094,1.18,.12,bark)
   for(const s of sides){
    q(-.39+s*.062,.79+s*.115,0,.62,.16,.08,oak)
    q(-.39+s*.37,.79+s*.115,0,.112,.112,.08,oak,.785)
    q(-.39,.79+s*.115,.053,.044,.044,.042,iron)
   }
   q(-.39,1.22,0,.18,.25,.17,0xffd473)
   for(const a of [1.09,1.36])q(-.39,a,0,.24,.058,.22,iron)
   lamps.push([x-.39,z,y+1.22])
  }
  if(k==='chest'){
   q(0,.19,0,.68,.36,.45,bark)
   for(let a=0;a<3;a++)q(0,.084+a*.1,.227,.66,.085,.026,a%2?wood:oak)
   for(const s of sides)q(s*.245,.19,0,.051,.36,.49,gold)
   q(0,.374,0,.69,.046,.48,iron)
   const first=boxes?.length
   {
    for(let a=0;a<3;a++){
     q(0,.409+a*.055,0,.68,.062,.456-a*.092,wood)
     for(const s of sides)q(s*.245,.415+a*.055,0,.056,.068,.49-a*.092,gold)
    }
    q(0,.33,.266,.134,.144,.04,gold);q(0,.33,.292,.034,.069,.02,iron)
   }
   const full=boxes?.splice(first)
   q(0,.29,-.24,.68,.41,.095,wood)
   if(full)harvest.push({x,z,full,empty:boxes.splice(first),done:c.done})
  }
  if(k==='resource'){
   const first=boxes?.length
   for(let a=-2;a<=2;a++){
    const b=.47-.085*Math.abs(a)
    q(a*.097,b*.46,0,.096,b,.11,F[2],-a*.3)
    q(a*.134,b,.01,.118,.145,.12,ice?0x66c6fc:0xc14536,.71)
    q(a*.134,b+.077,.01,.067,.065,.061,0xffdb71)
   }
   if(boxes)harvest.push({x,z,full:boxes.splice(first),empty:[],done:c.done})
  }
 }
 return {trees,lamps,harvest}
}





