// Dawn Kingdom: the audience hall, state apartments and water courts share a single floor.
export function royalCourt({area,B,label,flowers,tub,boxes,roofs,pick}){
 const cream=0xffe5bf,stone=0xcda583,shade=0x936960,gold=0xe7a339,sun=0xffda73,blue=0x23324e,velvet=0x972039,wine=0x571629,oak=0x683633
 const lamps=[]
 function veil(x,z,w,draw){
  const start=boxes.length
  draw()
  roofs.push({start,end:boxes.length,x,z,w,f:z,h:6,arcade:true,name:'王庭'})
 }
 function disc(x,y,z,r,c){
  for(let n=0;n<24;n++){
   const a=n*Math.PI/12
   B(x+r*Math.sin(a),y+r*Math.cos(a),z,r*.274,r*.092,.08,c,-a)
  }
 }
 function crest(x,y,z,r){
  disc(x,y,z,r,gold);disc(x,y,z+.025,r*.89,sun)
  for(let n=0;n<16;n++){
   const a=n*Math.PI/8,s=Math.sin(a),c=Math.cos(a)
   B(x+s*r*.54,y+c*r*.54,z+.06,r*.095,r*(n%2?.36:.65),.106,n%2?gold:sun,-a)
  }
  B(x,y,z+.14,r*.48,r*.48,.12,gold,.785)
  B(x,y,z+.21,r*.31,r*.31,.08,sun)
 }
 function torch(x,z,y){
  B(x,y-.21,z,.11,.62,.11,oak)
  B(x,y,z,.32,.095,.32,gold)
  for(let i=-1;i<=1;i++){
   B(x+i*.108,y+.167,z,.087,.3,.1,cream)
   B(x+i*.108,y+.39,z,.061,.151,.082,sun,i*.16)
  }
 }
 function pier(x,z){
  veil(x,z,.94,()=>{
   for(const [y,w,h,c] of [[.21,1,.42,shade],[.49,.91,.16,cream],[.62,.81,.12,gold],[2.94,.61,4.6,stone],[5.18,.78,.22,gold],[5.39,.98,.21,cream],[5.61,1.12,.22,shade]]){
    B(x,y,z,w,h,w,c)
   }
   for(const a of [-1,0,1])B(x+a*.213,2.92,z+.31,.091,4.39,.083,cream)
   for(const y of [1,4.82])B(x,y,z,.69,.099,.69,gold)
   B(x,3.42,z+.4,.76,2.43,.061,velvet)
   for(const a of [-1,1])B(x+a*.34,3.42,z+.445,.043,2.43,.05,sun)
   B(x,2.22,z+.409,.53,.53,.06,velvet,.785)
   crest(x,3.53,z+.5,.29)
   torch(x,z+.57,1.59)
  })
 }
 function glazing(x,z,r,y){
  B(x,y,z,r*2,3.74,.16,blue)
  for(let j=-2;j<=2;j++){
   const u=x+j*r*.371
   for(let n=0;n<8;n++)B(u,y-1.57+n*.45,z+.1,r*.333,.409,.064,[0x336192,0x419da1,0xf9be64,0xd77748][(Math.abs(j)+n)%4])
   B(u,y+1.91-Math.abs(j)*.147,z+.07,r*.37,.68-Math.abs(j)*.29,.18,blue)
  }
  for(const a of [-1,1]){
   B(x+a*r,y,z+.1,.14,3.91,.29,cream)
   B(x+a*r*.5,y+2.08,z+.13,1.28*r,.125,.29,cream,-a*.56)
  }
  B(x,y-1.91,z+.12,2*r+.42,.18,.44,gold)
 }
 for(let j=0;j<area.height;j++)for(let i=0;i<area.width;i++){
  const x=i-16,z=j-10,k=area.cells[j*area.width+i].kind
  const center=Math.abs(x)<6,wet=k==='water'
  B(x,-.1,z,.997,.19,.997,wet?0x308595:pick(center?[0xefcfab,0xe6c9ad,0xf0d7b8]:[0xcfa985,0xd2b08c,0xe3c19e]))
  if(wet){
   for(let n=0;n<4;n++)B(x+.18*Math.sin(n+i),.01,z+n*.221-.36,.26,.021,.036,n%2?0x6ac4cc:0x42a2b5)
   for(const [a,b] of [[1,0],[0,1],[-1,0],[0,-1]])if(area.cells[(j+b)*area.width+i+a].kind!=='water')B(x+a*.46,.08,z+b*.46,a?.09:1,.18,b?.09:1,cream)
  }else if(k==='carpet'||k==='link'){
   B(x,.006,z,1,.024,1,center?velvet:wine)
   if(Math.abs(x)===1)for(const t of [.31,.44])B(x+Math.sign(x)*t,.027,z,.054,.022,1,gold)
   if(x===0&&j%2===0)for(const w of [.49,.39,.2])B(x,.039-.03*w,z,w,.018,w,w===.39?wine:gold)
  }else if((i+j)%2===0)B(x,.008,z,.173,.019,.173,shade)
  if(!j){
   B(x,4,z,1,8,1,stone)
   for(const y of [.36,1.33,6.75,7.22,7.86])B(x,y,z,1,.18,1.28,y===7.22?gold:cream)
   if(i%2===0)B(x,3.89,z+.51,.26,7.78,.23,cream)
   continue
  }
  if(k==='wall'&&j<24){
   if(Math.abs(x)===4){pier(x,z);continue}
   if(x===0)continue
   const h=Math.abs(x)===16?4.4:.7
   B(x,h/2,z,.99,h,.99,stone);B(x,h,z,1,.094,1,cream)
   B(x,h-.129,z,1,.064,1.01,gold)
  }
  if(k==='plant')flowers(x,z,.87)
  if(k==='barrel')tub(x,z)
  if(k==='shelf'){
   const n=j===1?6:2
   B(x,n*.25,z,1,n*.5,.65,oak)
   for(let l=0;l<n;l++){
    B(x,l*.5,z,.99,.081,.83,shade)
    for(let a=-2;a<=2;a++)B(x+a*.176,l*.5+.23,z+.315,.15,.36,.15,pick([wine,blue,oak,gold,0x346154]))
   }
  }
  if(k==='fireplace'&&!center){
   B(x,.81,z,1,1.62,.78,shade);B(x,.68,z+.4,.79,1,.07,oak)
   for(let n=-2;n<=2;n++)B(x+n*.126,.47,z+.46,.124,.65-.15*Math.abs(n),.08,n%2?gold:0xff6429,.12*n)
   B(x,1.56,z,1.32,.14,1,cream)
   lamps.push([x,1,z+.5])
  }
  if(k==='table'){
   B(x,.36,z,.52,.72,.55,oak);B(x,.765,z,1,.13,1,oak)
   B(x,.852,z,.97,.051,.92,x>0?cream:0x35616a)
   if(x>0){
    for(const a of [-1,1])B(x+a*.29,.91,z,.245,.043,.29,gold)
    B(x,1.083,z,.136,.414,.14,wine)
   }else{
    B(x,.896,z,.61,.025,.39,cream,.08*i)
    B(x+.14,.93,z+.1,.091,.063,.082,velvet)
   }
  }
  if(k==='nightstand'){B(x,.33,z,.8,.66,.72,oak);torch(x,z,.96)}
  if(k==='bed'){
   B(x,.23,z,1,.46,1,oak);B(x,.54,z,1,.18,1,velvet);B(x,.67,z-.28,.77,.145,.33,cream)
   for(const a of [-1,1])B(x+a*.49,1.32,z-.45,.09,2.64,.09,gold)
   B(x,2.65,z,1.31,.2,1.38,wine)
  }
 }
 for(const x of [-14,-11,-8,-4,4,8,11,14])glazing(x,-9.28,.87,4.11)
 for(const a of [-1,1]){
  for(let j=0;j<7;j++)B(a*(2.11+j*.15),4.02,-9.05,.163,6.45-.22*j,.22,j%2?wine:velvet)
  B(a*2.57,3.98,-8.9,.091,6.63,.1,gold)
  for(const z of [-7,-2,4,10])lamps.push([a*4,2,z+.61])
  for(const z of [-7,-2,4,10]){
   for(let n=0;n<9;n++){
    const t=(n+.5)*Math.PI/18
    B(a*4*Math.cos(t),5.67+2.87*Math.sin(t),z,.48,.798,.68,n%3?cream:gold,a*t)
   }
  }
 }
 B(0,8.47,-10,32.9,1.1,1,stone)
 B(0,8.14,-9.42,32.9,.15,.24,gold)
 B(0,4.22,-9.34,4,7,.23,blue)
 crest(0,5.04,-9.01,1.76)
 for(let n=0;n<4;n++)B(0,.066+n*.13,-8.14,4.93-.46*n,.135,2.1-.21*n,n%2?cream:stone)
 B(0,1.82,-7.45,1.49,2.85,.32,gold)
 B(0,1.85,-7.24,1.23,2.54,.16,wine)
 B(0,.66,-7,1.5,.89,1,oak);B(0,1.12,-7,1.52,.17,1,velvet)
 for(const a of [-1,1]){
  B(a*.72,1,-7,.15,1.57,1,gold)
  B(a*.72,2.22,-7.41,.14,2.79,.14,sun)
  torch(a*1.31,-8.05,1.26)
 }
 crest(0,2.65,-7.07,.38)
 label(-11,3.25,-8.71,'王家藏书阁');label(11,3.25,-8.71,'王室寝宫')
 for(const a of [-1,1]){
  B(a*11,1.02,-.96,.12,2.04,.14,oak)
  label(a*11,2.1,-.85,a<0?'御前议事厅':'国宴厅')
 }
 return {lamps}
}

