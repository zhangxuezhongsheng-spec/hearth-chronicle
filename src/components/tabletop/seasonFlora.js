/** Pixel botanical plates, painted at native resolution. A tree keeps its scaffold across seasons. */
export function seasonCrown(canvas,k,{family,season,town="",snow=0}){
 const winter=season==='winter', autumn=season==='autumn', spring=season==='spring'
 const dry=family==='arid',marsh=family==='marsh',elf=town==='silvermoon'
 const pine=k===4||k===6||family==='alpine'&&k%3===1
 const palm=!pine&&(dry&&k!==2||family==='coast'&&k===1&&town!=='ashport')
 const bare=winter&&snow>.1&&!pine&&!palm&&!dry&&!marsh&&(k!==2||snow>.4)
 const pink=!palm&&spring&&(k===3||k===1||family==='east'&&k===0)
 const palettes={
  spring:'183531 315446 548049 84af55 c0da6e ecf59e',summer:'101f29 163833 265639 408041 76ab47 bed969',
  autumn:k%2?'34202c 6c2735 993738 d85033 ef8134 ffbd54':'362630 613331 925127 c5802b e9af34 ffe07d',
  winter:'1b2b41 354860 556474 7c8291 9ea6af cae3ee',
  pink:'462846 824267 b95b81 df85a4 fcb6be fff0dc',
  silver:'162545 224460 296c76 359685 6ed1a9 d6f7bc',
  dry:'342529 644635 806237 947939 afa54b f3cc73',
  pine:'112132 20383c 244d46 387058 639261 94b67d',
  snow:'263750 496080 7697b1 aec8dc dcecf7 fbfdf9'
 }
 const shades=s=>palettes[s].split(' ').map(h=>'#'+h)
 if(dry||palm){
  palettes.dry=winter?'202b34 3f4841 656648 97815a af9c70 dac192':autumn?'3b2725 6a3a22 a16031 b47b37 daa654 f7d27e':palettes.dry
 }
 if(pine&&!winter)palettes.pine=autumn?'242a30 34433b 535435 80833c a7a853 c9c479':spring?'14273a 204443 316555 509962 94bf70 c7e592':palettes.pine
 if(family==='coast'&&winter)palettes.winter='142734 284c4c 3a6051 668667 93ac7e c2cb96'
 const color=pink?'pink':elf&&season==='summer'?'silver':pine?(winter?'winter':'pine'):dry&&!spring?'dry':season
 const pal=shades(color),ice=shades('snow')
 let seed=1441+k*711+[...town].reduce((a,v)=>a+v.charCodeAt(0),0)
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const dot=(a,n)=>a[Math.max(0,Math.min(5,n|0))]
 return canvas(176,216,put=>{
  const p=(x,y,c,w=1,h=1)=>{if(x>=0&&y>=0&&x<176&&y<216)put(x,y,c,w,h)}
  function stroke(x,y,u,v,w,c,end=w){
   const len=Math.ceil(Math.hypot(x-u,y-v))
   for(let j=0;j<=len;j++){
    const t=j/(len||1),r=Math.max(1,Math.round(w*(1-t)+end*t))
    p(x+(u-x)*t-r/2,y+(v-y)*t-r/2,c,r,r)
   }
  }
  function twig(x,y,u,v,w){
   stroke(x,y,u,v,w+1,'#251f2d',w*.5)
   stroke(x-w*.15,y,u-w*.12,v,w*.55,elf?'#97776c':'#835339',w*.29)
   if(w>3)stroke(x-w*.37,y,u-w*.21,v,1,elf?'#e8cca7':'#bd8457')
   if(snow>.1&&Math.abs(x-u)>Math.abs(y-v)*.6)stroke(x,y-w*.5,u,v-w*.28,Math.ceil(snow*2),ice[4],1)
  }
  const ends=[]
  function fork(x,y,a,len,w,depth){
   const u=x+Math.sin(a)*len,v=y-Math.cos(a)*len
   twig(x,y,u,v,w)
   if(depth){
    fork(u,v,a*.67+.28+rand()*.57,len*(.55+rand()*.26),w*.58,depth-1)
    fork(u,v,a*.69-.35-rand()*.5,len*(.59+rand()*.22),w*.63,depth-1)
   }else ends.push([u,v])
  }
  function leaves(x,y,w,h,bias=0){
   const cap=rand()<snow
   for(let j=0;j<280;j++){
    const a=rand()*6.283,r=Math.sqrt(rand()),u=r*Math.sin(a),v=r*Math.cos(a)
    const light=2.7-u*1.3-v*2.6+rand()*1.45+bias
    const tones=cap&&v<-.32-rand()*.3?ice:pal
    const X=x+u*w,Y=y+v*h
    p(X,Y,dot(tones,light-1.2),3,3)
    p(X,Y-1,dot(tones,light),2+(j%3),2)
    if(j%7===0)p(X-1,Y-2,dot(tones,light+1),2)
   }
  }
  if(palm){
   let x=88
   for(let y=216;y>=61;y-=5){
    const u=88+Math.sin((216-y)*.016)*9
    twig(x,y,u,y-5,11);x=u
   }
   for(let j=0;j<17;j++){
    const s=j%2?1:-1,len=30+rand()*44,rise=20+rand()*64
    for(let n=0;n<42;n++){
     const t=n/42,u=x+s*t*len*(.52+.48*(j%5)/4),v=60-t*(rise+33)+t*t*(54+j*3)
     stroke(u,v,u+s*(1-t)*9,v+Math.sin(t*3)*14+2,3,dot(pal,j%4+rand()*2.5),1)
     p(u,v,pal[4],2)
    }
   }
   for(let i=0;i<9;i++)p(x+rand()*12-6,65+rand()*10,autumn?'#c47a3b':'#65412f',4,5)
   return
  }
  twig(88,216,86,135,15);twig(86,136,88,58,9)
  if(pine){
   twig(88,60,88,18,5)
   for(let i=8;i>=0;i--){
    const y=20+i*16,w=9+i*5
    for(let j=-4;j<=4;j++)leaves(88+j*w*.24,y+Math.abs(j)*3+rand()*5,8+i*.9,11,j*.12)
   }
   return
  }
  for(let i=0;i<10;i++){
   const a=(i%2?1:-1)*(1.24-i*.08)
   fork(86,164-i*9,a,29+rand()*10,7-i*.37,3)
  }
  if(bare){
   for(const [u,v] of ends){
    if(rand()<.16)p(u,v,'#af5737',3,2)
    if(rand()<snow*.6)p(u-1,v-1,ice[4],4,2)
   }
   return
  }
  ends.sort((a,b)=>b[1]-a[1])
  for(const [u,v] of ends){
   if(marsh||town==='pingjiang'||elf)for(let j=0;j<3;j++){
    const len=rand()*50
    for(let i=0;i<len;i+=2)p(u+j*2+Math.sin(i*.14),v+i,dot(pal,rand()*3+1),2,4)
   }
   leaves(88+(u-88)*.81,8+v*.94,12+rand()*9,10+rand()*9)
  }
 })
}
