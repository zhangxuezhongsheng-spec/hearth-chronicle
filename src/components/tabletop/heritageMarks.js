// Small artefacts only. Dedicated quarter builders own the facades and signs.
// Keep the approach tile open; stand-mounted items hug its back corner.
export function heritageMarks({area,B,x,z,k}){
 const gold=0xdcb167,light=0xffe2a2,iron=0x333447,blue=0x2b5978,ice=0xb5ece9,wood=0x55302b
 const b=(u,y,v,w,h,d,c,t=0)=>B(x+u,y,z+v,w,h,d,c,t)
 const stand=(u,h,c)=>{
  b(u,.08,-.38,.28,.16,.2,c)
  b(u,.19,-.38,.2,.065,.15,gold)
  b(u,h*.5,-.38,.065,h,.074,c)
  b(u,h,-.38,.16,.066,.12,gold)
 }
 const inset=(u,v,w,d,c)=>b(u,.021,v,w,.016,d,c)
 const post=.435
 if(k==='lm_judgment_cloister'){
  stand(post,1.63,iron)
  for(let j=-10;j<=10;j++){
   const w=.53*Math.sqrt(1.06-(j/10)**2)
   b(post,1.14+j*.04,-.31,w,.041,.077,j<-4?0x6579a2:j>4?0xdbfbf5:0x76bdcd)
   for(const s of [-1,1])b(post+s*w*.49,1.14+j*.04,-.28,.05,.049,.065,j%3?gold:light)
  }
  for(let i=0;i<3;i++)b(post-.086+i*.05,1.27-i*.078,-.259,.023,.22-i*.03,.02,0xf3fcff,-.51)
  b(post,1.67,-.35,.145,.145,.093,ice,.785)
 }else if(k==='lm_imperial_armory'){
  const u=-post
  stand(u,1.48,wood)
  for(let j=0;j<7;j++){
   const w=.27+j*.036
   b(u,.63+j*.084,-.36,w,.095,.18,j%2?0x505366:iron)
   for(const s of [-1,1])b(u+s*w*.23,.63+j*.084,-.253,w*.55,.034,.04,j%2?gold:0x975137,s*.28)
  }
  for(const s of [-1,1]){
   b(u+s*.246,1.12,-.355,.184,.17,.23,iron,-s*.39)
   b(u+s*.127,1.48,-.32,.055,.29,.082,light,-s*.51)
  }
  b(u,1.32,-.33,.229,.245,.184,iron)
  b(u,1.34,-.22,.2,.043,.036,0xff8236)
  b(u,1.30,-.18,.035,.175,.04,gold)
 }else if(k==='lm_lower_massage'||k==='lm_maid_cafe'||k==='lm_pilgrim_bath'){
  const tea=k==='lm_maid_cafe',bath=k==='lm_pilgrim_bath'
  stand(post,1.83,wood)
  b(post,1.43,-.35,.56,.61,.08,gold)
  b(post,1.43,-.295,.509,.562,.048,tea?0x923745:bath?blue:0x2c6353)
  if(tea||bath){
   for(let j=0;j<5;j++)b(post,1.28+j*.027,-.258,.151+j*.039,.028,.033,tea?light:ice)
   b(post,1.23,-.257,.34,.027,.033,gold)
   for(let j=0;j<3;j++)for(let l=0;l<5;l++)b(post+(j-1)*.083+.018*Math.sin(l*1.5),1.46+l*.033,-.256,.028,.035,.033,ice)
   if(tea)for(let i=-3;i<=3;i++)b(post+.152+.04*Math.cos(i*.52),1.35+.049*Math.sin(i*.52),-.254,.024,.024,.04,light)
  }else{
   b(post,1.43,-.259,.021,.44,.03,gold)
   for(const s of [-1,1])for(let j=0;j<3;j++)b(post+s*.069,1.29+j*.131,-.25,.065,.17,.04,0xcede82,-s*.83)
  }
 }else if(k==='lm_healers_academy'||k==='lm_dawn_sanctum'||k==='lm_knight_academy'){
  const sun=k==='lm_dawn_sanctum'
  for(let i=0;i<32;i++){
   const a=i*Math.PI/16
   inset(.4*Math.cos(a),.4*Math.sin(a),.072,.072,i%4?gold:light)
   if(sun&&i%4===0)for(let j=0;j<3;j++)inset((.18+j*.06)*Math.cos(a),(.18+j*.06)*Math.sin(a),.05,.05,gold)
  }
  if(sun)inset(0,0,.19,.19,light)
  else{
   inset(0,0,.103,.56,ice)
   inset(0,-.09,.37,.088,gold)
   if(k==='lm_knight_academy')inset(0,-.26,.15,.079,blue)
  }
 }
}
