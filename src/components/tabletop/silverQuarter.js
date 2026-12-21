import {silverTree} from './silverTrees.js'
import {silverPalace} from './silverPalace.js'
import {worldProp} from './worldProps.js'
export function buildMoon(ctx){
 const {area,B,boxes,roofs,label,pick,rand}=ctx,zone=area.key.split('/')[1],royal=zone==='palace'
 const trees=[],lamps=[],groups=new Map(),W=area.width
 const rises={gate:[29,20,12],market:[26,12],noble:[30,22,12],palace:[29,22,17]}[zone]
 const floor=z=>rises.reduce((y,r)=>y+Math.min(1,Math.max(0,(r-z-8)/4))*(royal?1.68:1.42),0)
 const air=(i,j)=>i<0||i>=W||j<0||j>=area.height||area.cells[j*W+i].kind==='water'
 const gold=0xeac579,wood=0x684634
 B(6,-11,9,110,1,110,0x163f49)
 for(let i=0;i<230;i++)trees.push([rand()*62-25,rand()*54-17,6+rand()*5,pick([0,0,1,3]),-12])
 for(let i=0;i<42;i++)trees.push([i*1.5-24,-13-rand()*4,10+rand()*11,pick([0,3,4]),-4])
 function model(x,z,w,d,kind,name,seed){
  const start=boxes.length,y=floor(z),local=(a,b,...args)=>B(a,y+b,...args)
  if(kind==='palace')silverPalace({B:local,x,z})
  else silverTree({climate:ctx.climate,B:local,x,z,w,d,kind,zone,seed})
  const board=name?label(x,y+1.86,z+.22,name):null
  roofs.push({start,end:boxes.length,x,z:z-d*.5,f:z,w,h:kind==='palace'?15:6,name,board,arcade:true})
 }
 for(let n=0;n<area.cells.length;n++){
  const c=area.cells[n],k=c.kind,i=n%W,j=Math.floor(n/W),x=i-16,z=j-10,y=floor(z)
  if(k==='water')continue
  if(c.bldg){
   const g=groups.get(c.bldg.id)||[]
   g.push({x,z,c});groups.set(c.bldg.id,g)
  }
  const bridge=k==='bridge',step=floor(z-.5)!==floor(z+.5)
  B(x,y-.61,z,1,1.02,1,bridge?wood:0x574437)
  for(let a=0;a<4;a++){
   const v=z+(a-1.5)/4,Y=floor(v)
   const col=bridge?pick([0xb37a49,0xc8935b,0x996341]):step?0xe9d6a6:royal?pick([0xcbd6ce,0xe0decc,0xd3ded9]):pick([0xa58964,0xab9368,0xb89e74,0xb7996a])
   B(x,Y-.144,v,.993,.28,.245,col)
   if(step&&a===0&&Math.abs(x-6)<3)B(x,Y,v+.103,.99,.02,.04,gold)
  }
  for(const [u,v] of [[1,0],[-1,0],[0,1],[0,-1]])if(air(i+u,j+v)&&!['link','gate'].includes(k)){
   const X=x+u*.46,Z=z+v*.46
   B(X,y-.23,Z,u?.14:1,.61,v?.14:1,wood)
   B(X,y+.12,Z,u?.16:1,.09,v?.16:1,gold)
   if(bridge||n%3===0){
    B(X,y+.34,Z,.096,.72,.096,wood)
    B(X,y+.74,Z,.135,.16,.135,0x9efbe5,.78)
   }
   if(bridge)B(X,y+.52,Z,u?.056:1,.066,v?.056:1,0xe3c388)
   else for(let b=0;b<3;b++){
    const l=.4+rand()*2
    B(X+(rand()-.5)*.7,-l/2+y,Z+rand()*.6,.16,l,.22,pick([0x256253,0x60833f,0x408957]))
   }
  }
  if(royal&&Math.abs(x-6)<2.5&&j>=13&&j<=33){
   B(x,y+.012,z,.99,.035,.97,Math.abs(x-6)===2?gold:0x296571)
   if(x===6&&j%2===0)B(x,y+.052,z,.34,.05,.42,gold,.785)
  }
  if(!bridge&&!c.bldg&&air(i+1,j)&&j%3===0&&k==='floor'){
   B(x,y+.25,z,.65,.5,.64,0x9b7550)
   for(let a=0;a<13;a++)B(x+rand()*.58-.29,y+.51+rand()*.38,z+rand()*.6-.3,.16,.24,.16,pick([0x488d69,0x5eaa76,0xe2b5f4,0xffdfeb]))
  }
  if(c.bldg||k==='tree')continue
  if(k==='house'||k==='lot')model(x,z,1.85,1.4,'house','',n)
  if(['stall','fountain'].includes(k))worldProp({...ctx,B:(a,b,...args)=>B(a,y+b,...args),lamps,x,z,k,c,seed:n})
  if(k==='lm_spring_of_life')for(let a=0;a<18;a++){
   const t=a*Math.PI/9
   B(x+Math.cos(t)*1.25,y+.045,z-1+Math.sin(t)*1.25,.34,.1,.34,a%2?gold:0x60ead6)
  }
 }
 for(const [id,g] of groups){
  const door=g.find(o=>o.c.bldg.part==='door')||g.at(-1),{x,z,c}=door
  const kind=id==='b_palace_main'?'palace':c.doorKind||c.kind
  if(kind==='smithy')lamps.push([x,z-.5,1.16+floor(z)])
  const w=new Set(g.map(o=>o.x)).size,d=new Set(g.map(o=>o.z)).size
  model(x,z-.36,w-.17,d-.36,kind,c.doorKind||['stable','shop','smithy'].includes(kind)?c.bldg.name:'',Math.round((x+16)*97+z+10))
 }
 if(zone==='noble')model(1,4.5,9,7,'ancient','',37)
 for(const x of [-9,22,5])model(x,-11.5,royal?8:10,7,'ancient','',x+15)
 return {trees,lamps,floor}
}
