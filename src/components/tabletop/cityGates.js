import * as T from 'three'

// roof, crest, facing stone, tile, heraldic cloth. Keep the threshold gold in every region.
const houses={
 dawnlight:'spire sun e6c298 9f3522 a52d21',soriel:'dome halo f6e4bf 395994 244987',
 rhineburg:'keep wing c1b7ae 384258 8f2534',albena:'spire crown e4c993 366364 186f72',
 novice_village:'gable star c89055 485c77 296076',rivervale:'gable wheel c19666 943d2c 18736d',
 ironforge:'keep hammer 656679 342d36 b44223',greyrock:'keep shield 979da9 3a4760 284270',
 snowridge:'spire flake b6bccc 394a69 25658d',windhammer:'gable hammer b88a5a 365776 226480',
 silvermoon:'bough moon d4e8dc 22675f 335191',mosswhisper:'bough leaf 998253 365c37 426436',
 windspeak:'bough wing b7ceb7 377483 3c717b',bloodplume:'thorn wing 705061 43243a af2237',
 silent_tomb:'thorn halo 8a8a92 34314d 553962',shadow_vale:'thorn moon 76627d 362357 694082',
 moltenhold:'keep sun 79605a 372c34 ae3518',bone_hills:'thorn shield b8906a 6a493c 904727',
 rotmarsh:'gable leaf 897359 385652 325641',ashport:'sail wing a77d68 56444b 902d2c',
 tidehaven:'sail anchor cab891 245771 236f8d',coast_ferry:'gable anchor c18e5e 456776 236783',
 coral_bay:'sail star e5bd9b 297974 b54e48',canglue:'dome moon b6d3d9 31538b 317c91',
 sandcastle:'dome sun e5aa68 25797c 88472c',stilltide_oasis:'dome leaf e4c894 399c8b 277875',
 sunscorch:'tent sun ca8b53 8b442d b45226',jinzhang:'tent wing d6a25e 335d78 293b65',
 yinghe:'tent star b88351 883333 77353b',longan:'eaves sun a94228 31465b a92024',
 pingjiang:'eaves moon e4dac2 324655 266665',quanzhou:'eaves anchor aa4935 295e64 a73623',
 qingqiu:'eaves leaf e6aa7e 623950 9c405e'
}
export function gatesFor(area){
 const town=area.key.split('/')[0]
 if(area.indoor||!houses[town])return []
 const w=area.width,h=area.height,groups=[]
 area.cells.forEach((c,n)=>{
  if(c.kind!=='gate')return
  const i=n%w,j=Math.floor(n/w)
  const prior=groups.find(g=>Math.abs(i-g.i)+Math.abs(j-g.j)===1)
  if(prior){prior.x=(prior.i+i)/2-16;prior.z=(prior.j+j)/2-10;prior.span++;return}
  const edge=town==='novice_village'?0:[h-1-j,j,i,w-1-i].indexOf(Math.min(h-1-j,j,i,w-1-i))
  groups.push({town,i,j,x:i-16,z:j-10,edge,span:1})
 })
 return groups
}

const gold=0xe6ae50,light=0xffdf91,oak=0x512e27,ink=0x272032,lit=0xffc456
const sides=[-1,1]
export function buildGates(area,terrace,B,boxes){
 return gatesFor(area).map(g=>{
  const {town,x,z,edge,span}=g
  const [style,crest,...colors]=houses[town].split(' ')
  const [stone,tile,dye]=colors.map(s=>parseInt(s,16))
  const lateral=edge>1,dx=[0,0,-1,1][edge],dz=[1,-1,0,0][edge]
  const y=terrace(z,x),village=town==='novice_village'
  const bridge=['dawnlight','soriel','rhineburg'].includes(town)
  const inland=['tidehaven','coast_ferry','coral_bay','ashport','quanzhou','pingjiang','canglue'].includes(town)
  const offset=inland?(lateral?.35:0):village?.1:lateral?2.62:1.01
  const cx=x+dx*offset+(bridge?.5:0),cz=z+dz*offset
  const angle=lateral?-dx*Math.PI*(inland?.31:.225):0
  const transform=new T.Matrix4().makeRotationY(angle).setPosition(cx,y,cz)
  const radius=village?1.29:1.54+.22*(span-1)
  const start=boxes.length
  function put(u,h,v,w,b,d,c,a=0){
   B(u,h,v,w,b,d,c,a)
   boxes.at(-1)[0].premultiply(transform)
  }
  function line(u,h,U,H,v,w,c,depth=.064){
   put((u+U)/2,(h+H)/2,v,Math.hypot(U-u,H-h)+.018,w,depth,c,Math.atan2(H-h,U-u))
  }
  function arc(u,h,v,r,from,to,count,w,c,depth){
   const step=(to-from)/count
   for(let j=0;j<count;j++){
    const a=from+step*(j+.5)
    put(u+r*Math.cos(a),h+r*Math.sin(a),v,w,2*r*Math.tan(step/2)+.006,depth,c,a)
   }
  }
  const timber=['gable','tent','eaves','sail'].includes(style)
  const high=style==='thorn'||style==='bough'
  const post=timber?.46:.67
  const lamps=[]
  for(const s of sides){
   const u=s*radius
   put(u,1.76,0,post,3.52,.68,timber?oak:ink)
   for(let k=0;k<10;k++)put(u,.19+k*.34,0,post+.032,.325,.74,k%3?stone:new T.Color(stone).multiplyScalar(.83).getHex())
   for(const t of sides)put(u+t*post*.46,1.81,.38,.066,2.63,.095,timber?oak:light)
   for(const [h,w,b,c] of [[.12,.29,.28,ink],[.32,.22,.14,stone],[.45,.19,.055,gold],[2.67,.11,.09,gold],[3.16,.18,.14,tile],[3.31,.27,.18,stone],[3.46,.35,.1,gold]])
    put(u,h,0,post+w,b,.73+w,c)
   // Folded open leaves, inset coffers, hinge straps and bosses.
   for(let k=0;k<5;k++){
    const v=.15*k-.35
    put(u-s*(post/2+.06),1.19,v,.12,2.34,.146,k%2?0x81442c:oak)
    for(const h of [.32,1.84])put(u-s*(post/2+.14),h,v,.06,.124,.15,gold)
   }
   const a=u+s*.43
   put(a,2.85,.21,.077,.86,.08,oak)
   put(a,2.96,.42,.12,.1,.64,gold)
   put(a,2.57,.68,.064,.76,.052,ink)
   put(a,2.26,.68,.286,.45,.29,lit)
   for(const h of [2.019,2.49])put(a,h,.68,.38,.072,.36,ink)
   for(const t of sides)put(a+t*.129,2.26,.826,.024,.45,.023,oak)
   put(a,1.9,.68,.10,.14,.12,gold,.785)
   lamps.push(new T.Vector3(a,2.26,.87).applyMatrix4(transform))
   put(u,1.71,.414,.4,1.82,.04,dye)
   for(const t of sides)put(u+t*.171,1.71,.443,.022,1.81,.023,gold)
   for(let k=-3;k<=3;k++)put(u+k*.056,.78+Math.abs(k)*.04,.42,.058,.17,.05,dye)
   for(const h of [1.28,1.55,1.82])put(u,h,.471,.116,.116,.043,h===1.55?light:gold,.785)
   if(high){
    for(let k=0;k<5;k++){
     const sign=k%2?1:-1
     line(u,2.91+k*.29,u+sign*(.58-k*.075),3.64+k*.23,.12,.132,tile,.28)
     put(u+sign*(.56-k*.075),3.62+k*.23,.29,.16,.37,.16,style==='thorn'?dye:0x6eb997,-sign*.48)
    }
   }
   if(['spire','dome','thorn','bough','sail'].includes(style)){
    for(let k=0;k<11;k++){
     const t=k/11,w=1.07*(style==='dome'?Math.sqrt(1-t*t):1-t)
     put(u,3.57+k*(style==='dome'?.058:.11),0,w,style==='dome'?.068:.12,w,k===0?gold:tile)
    }
    put(u,style==='dome'?4.3:4.84,0,.145,.25,.145,light,.785)
   }
   if(style==='keep'){
    put(u,3.81,0,1,.63,.96,stone)
    for(const t of [-1,0,1])put(u+t*.397,4.23,0,.237,.36,.97,stone)
    put(u,3.83,.49,.126,.32,.038,ink)
   }
  }
  if(!timber){
   const r=radius-.18
   for(let i=0;i<19;i++){
    const a=(i+.5)*Math.PI/19
    put(Math.cos(a)*r,2.14+Math.sin(a)*r,0,.35,r*.162,.64,i%2?stone:new T.Color(stone).multiplyScalar(.88).getHex(),a)
   }
   arc(0,2.14,.34,r-.18,0,Math.PI,26,.058,gold,.085)
   arc(0,2.14,.36,r+.17,0,Math.PI,26,.066,tile,.085)
  }else for(const s of sides){
   line(s*radius,2.38,s*(radius-.85),3.16,0,.156,oak,.36)
   line(s*radius,2.66,s*(radius-.61),3.19,.19,.054,light)
  }
  put(0,3.47,0,2*radius,.55,.57,timber?oak:stone)
  for(const h of [3.2,3.74])put(0,h,0,2*radius+.23,.087,.74,gold)
  if(style==='eaves'||style==='tent'||style==='gable'){
   for(const s of sides)for(let j=0;j<12;j++){
    const t=j/12,h=3.84+(style==='eaves'?.55*(1-t)**2+.23*t**6:style==='tent'?.79*(1-t):.45*(1-t))
    put(s*(j+.5)*(radius+.88)/12,h,0,(radius+.88)/12+.006,.162,1.22,tile)
    put(s*(j+.5)*(radius+.88)/12,h-.076,.63,.145,.09,.076,gold)
   }
   if(style==='eaves')for(const s of sides){
    line(s*1.8,4,s*2.5,4.29,0,.091,gold)
    put(s*2.4,4.3,0,.135,.19,.13,light,.785)
   }
  }else if(style==='keep'){
   for(let i=-3;i<=3;i++)put(i*.36,3.88,0,.21,.25,.49,stone)
  }else for(const s of sides){
   line(0,4.24,s*(radius-.25),3.72,0,.18,tile,.57)
   line(0,4.34,s*(radius-.25),3.82,0,.044,gold,.61)
  }
  // Enamel roundel at the keystone.
  const Y=3.91
  for(let j=-9;j<=9;j++)put(0,Y+j*.046,.48,Math.sqrt(100-j*j)*.092,.05,.12,dye)
  arc(0,Y,.57,.455,0,Math.PI*2,32,.064,gold,.11)
  const pen=(x,y,u,v,w=.046)=>line(x,Y+y,u,Y+v,.64,w,light)
  if(crest==='moon'||crest==='halo'||crest==='wheel'||crest==='sun'){
   arc(0,Y,.64,.226,crest==='moon'?.9:0,crest==='moon'?5.38:Math.PI*2,21,.052,light,.06)
   if(crest==='moon')put(.111,Y,.64,.136,.136,.06,light,.785)
   else for(let i=0;i<10;i++){
    const a=i*Math.PI/5
    put(.275*Math.cos(a),Y+.275*Math.sin(a),.64,.167,.036,.067,light,a)
   }
  }else if(crest==='leaf'||crest==='wing'||crest==='anchor'){
   pen(0,-.29,0,.28)
   for(const s of sides){
    if(crest==='leaf'){pen(0,-.21,s*.21,.06);pen(s*.21,.06,0,.31)}
    if(crest==='wing')for(let j=0;j<3;j++)pen(0,.05-j*.1,s*(.32-.06*j),.26-.15*j)
    if(crest==='anchor'){pen(0,-.25,s*.27,-.04);pen(s*.27,-.04,s*.17,-.02);pen(0,.13,s*.16,.13)}
   }
  }else if(crest==='hammer'){
   pen(-.16,-.22,.12,.16,.082);pen(-.08,.28,.27,.025,.15)
  }else if(crest==='shield'||crest==='crown'){
   for(const s of sides){pen(0,-.27,s*.24,-.08);pen(s*.24,-.08,s*.26,.22);pen(s*.26,.22,0,crest==='shield'?.22:0)}
  }else for(let i=0;i<(crest==='flake'?3:4);i++){
   const a=i*Math.PI/(crest==='flake'?3:4)
   put(0,Y,.64,.64,.056,.07,light,a)
  }
  const end=boxes.length
  // Two brass chevrons point outward along the real travel axis.
  for(const a of sides)for(const t of [0,.36]){
   const m=new T.Matrix4().makeRotationY(Math.atan2(dx,dz)+a*.96)
   B(0,0,0,.08,.026,.58,light)
   boxes.at(-1)[0].premultiply(m.setPosition(x+dx*(t-.16)-dz*a*.23,y+.051,z+dz*(t-.16)+dx*a*.23))
  }
  // Inland exits use the district road itself, never a platform over the water.
  if(!inland&&!village){
   const timberDeck=lateral||town==='silvermoon'||edge===1
   const len=bridge?5:19
   for(let j=0;j<len;j++){
    const t=.55+j*.31,width=j<(lateral?13:6)?4.27:2.28
    const c=timberDeck?(j%2?0x95603c:0x794832):(j%2?0xb7a28b:0xa29078)
    B((bridge?cx:x)+dx*t,y-.147,z+dz*t,lateral?.304:width,.246,lateral?width:.304,c)
    if(timberDeck&&j%3===1){
     for(const sign of sides){
      const u=x+dx*t+dz*sign*(width/2-.085),v=z+dz*t+dx*sign*(width/2-.085)
      B(u,y-.69,v,.15,2.06,.15,oak)
      B(u,y+.27,v,.17,.074,.17,gold)
     }
    }
   }
   if(town==='silvermoon')for(const sign of sides){
    B(x+sign*1.02,y-.27,z+3,.21,.39,5.9,oak)
    B(x+sign*1.03,y+.31,z+4.2,.105,.098,4,gold)
   }
  }
  return {...g,cx,cz,y,start,end,pavingEnd:boxes.length,lamps,radius}
 })
}

// The plaque faces the street camera even when the gate runs east–west.
function travelPlaque(g){
 const canvas=document.createElement('canvas')
 canvas.width=512;canvas.height=108
 const c=canvas.getContext('2d')
 c.beginPath()
 for(const [x,y] of [[3,54],[40,6],[472,6],[509,54],[472,102],[40,102]])c.lineTo(x,y)
 c.closePath();c.fillStyle='#232031';c.fill()
 c.strokeStyle='#ffcc77';c.lineWidth=6;c.stroke()
 for(const u of [42,470]){
  c.save();c.translate(u,54);c.rotate(Math.PI/4);c.fillStyle='#ffe0a3';c.fillRect(-9,-9,18,18);c.restore()
 }
 c.fillStyle='#ffefc3';c.font='bold 52px KaiTi,serif';c.textAlign='center';c.textBaseline='middle'
 c.fillText(['南門','北門','西門','東門'][g.edge]+' · 世界地圖',256,57,389)
 const map=new T.CanvasTexture(canvas)
 map.colorSpace=T.SRGBColorSpace
 const sprite=new T.Sprite(new T.SpriteMaterial({map,depthWrite:false,depthTest:false,fog:false}))
 sprite.renderOrder=12
 return sprite
}

export function gateDisplay(gates,scene,light,batch,parts){
 const entries=gates.map(g=>{
  const body=batch(parts.slice(g.start,g.end))
  const sign=travelPlaque(g)
  scene.add(sign)
  for(const pos of g.lamps)light.lamp(pos.x,pos.y,pos.z,1.65)
  return {body,sign,g}
 })
 return {
  update(hero,overview,zoom){
   for(const {body,sign,g} of entries){
    const dz=g.cz-hero.z
    const clearance=Math.abs(hero.x-g.cx)
    // Fade the near side when the player is behind a bastion, keeping the opening visible.
    const obscures=dz>-.45&&dz<zoom+2&&clearance<2.5
    const across=g.edge>1
    const edgeCover=1-T.MathUtils.smoothstep(Math.abs(clearance-(across?1.27:g.radius)),.38,.92)
    const fade=obscures?(1-overview)*Math.max(T.MathUtils.smoothstep(dz,1.35,3.85),edgeCover*.84):0
    body.material.opacity=1-fade*.95
    if(body.material.transparent!==(fade>0)){
     body.material.transparent=fade>0
     body.material.depthWrite=fade===0
     body.material.needsUpdate=true
    }
    const size=T.MathUtils.lerp(2.27,5.3,overview)
    sign.scale.set(size,size*108/512,1)
    sign.position.set(g.cx+fade*2.5,g.y+3.43+overview*1.16,g.cz+.42)
    sign.visible=overview>.54||dz<zoom*.64&&Math.hypot(hero.x-g.x,hero.z-g.z)<14
    sign.material.opacity=1-.6*fade
   }
  },
  dispose(){for(const {body} of entries)body.dispose()}
 }
}






