// Mainstay, yards and reefed courses follow the long axis of the berth.
export function worldShip({area,B,boxes,roofs,x,z,w,d,name='',seed=0,id=''}){
 const ship=id.startsWith('b_ship_'),beacon=id==='b_ferry_lighthouse'
 const wh=/貨棧|船塢庫房|曬網屋/.test(name)
 if(!ship&&!beacon&&!wh)return false
 const start=boxes.length,side=[-1,1],oak=0x743f2b,ebony=0x3a2525,pine=0xc08951,cream=0xffe3b3,gold=0xf6b950,glow=0xffdd75,red=0xc43d31
 const long=ship&&d>w,L=long?d:w,D=long?w:d
 const hull=/海盜|私掠/.test(name)?0x302635:/艦/.test(name)?0x243f5e:oak
 const dye=/旗艦|禮儀艦/.test(name)?0x1e619c:/海盜/.test(name)?0x35303c:/紅帆/.test(name)?red:/採珠/.test(name)?0xeb9d89:[cream,0x78a5a9,0xe9ce96,0xd58c48][seed%4]
 const p=(a,y,v,l,h,b,c,r=0)=>long?B(x+v,y,z+a,b,h,l,c):B(x+a,y,z+v,l,h,b,c,r)
 const line=(a,y,b,Y,v,t,c)=>{
   if(!long)p((a+b)/2,(y+Y)/2,v,Math.hypot(b-a,Y-y)+.01,t,t,c,Math.atan2(Y-y,b-a))
   else for(let j=0;j<12;j++)p(a+(b-a)*j/12,y+(Y-y)*j/12,v,Math.abs(b-a)/12+t,Math.abs(Y-y)/12+t,t,c)
 }
 let H=2
 if(ship){
  const small=/舟|漁|艇|駁船/.test(name),flagship=/旗艦|三桅/.test(name),mast=small?0:flagship?3:L>3?2:1
  const y=small?.38:flagship?.85:.66
  for(let j=-8;j<=8;j++){
   const t=j/8,r=D*(.82-.58*t*t),rise=t*t*y*.37
   p(t*L*.057,y*.44+rise,0,L*.061,y*.92,r,hull)
   p(t*L*.057,y*.75+rise,0,L*.061,.043,r+.052,small?pine:gold)
   p(t*L*.057,y*.94+rise,0,L*.061,.068,r+.05,pine)
   for(const a of side){
    p(t*L*.057,y+rise,a*r*.498,L*.063,.091,.052,hull)
    if(!small&&j%2===0)p(t*L*.057,y*.48+rise,a*r*.506,.075,.094,.042,glow)
   }
  }
  if(small){
   for(let i=-1;i<=1;i++)p(i*L*.23,y+.044,0,.115,.064,D*.67,pine)
   for(const s of side){line(-L*.28,y+.16,L*.29,y+.03,D*.31*s,.054,ebony);p(L*.29,y+.03,D*.31*s,.29,.06,.107,oak)}
   p(-L*.21,y+.21,0,.26,.31,.29,oak)
   H=y+.45
  }else{
   const a=-L*.31
   p(a,y+.32,0,L*.21,.53,D*.53,hull)
   for(let i=-1;i<=1;i++)for(const s of side)p(a+i*.121,y+.38,s*D*.278,.087,.14,.056,glow)
   p(a,y+.6,0,L*.24,.071,D*.62,gold)
   line(L*.34,y+.09,L*.54,y+.64,0,.074,pine)
   p(.47*L,y+.46,0,.13,.19,.19,gold,.785)
   H=y+(flagship?3.86:L*.58+1)
   for(let j=0;j<mast;j++){
    const u=(j-(mast-1)/2)*L*.273,h=H-(j===Math.floor(mast/2)?0:.64),R=L*(mast===1?.56:mast===2?.355:.248)
    p(u,h/2,0,.086,h,.092,ebony)
    for(const s of side)line(u,h-.29,L*.435*s,y+.25,-D*.12,.021,ebony)
    for(let i=0;i<2;i++){
     const b=y+.71+(h-y-.91)*i*.47,r=R*(1-i*.23),v=(h-y-.91)*.43
     p(u,b+v,.046,r*1.15,.061,.075,pine)
     for(let k=0;k<10;k++){
      const t=(k+.5)/10
      p(u,b+t*v,.088+.2*Math.sin(t*Math.PI),r*(.76+t*.24),v*.108,.075,k===0||k===9?gold:i?cream:dye)
     }
     if(flagship&&!i)p(u,b+v*.5,.36,.21,.21,.049,gold,.785)
    }
    for(let i=0;i<7;i++)p(u-.056*i,h-.047-.018*i,.014,.059,.21-i*.027,.055,flagship?gold:red)
   }
  }
 }else if(beacon){
  H=6.45
  for(let j=0;j<21;j++)p(0,.137+j*.255,0,1.62-j*.039,.259,1.46-j*.032,j%8<3?red:cream)
  p(0,5.39,0,1.49,.15,1.49,ebony)
  p(0,5.82,0,.88,.79,.88,glow)
  for(const s of side)for(const t of side)p(s*.45,5.82,t*.45,.081,.84,.081,ebony)
  for(let i=0;i<6;i++)p(0,6.19+i*.103,0,1.42-i*.24,.115,1.42-i*.24,red)
 }else{
  H=2.47
  p(0,.87,0,L,1.74,D,oak)
  for(const s of side){
   line(0,H,s*L*.56,1.7,0,.135,ebony)
   for(let i=0;i<9;i++)p(s*L*.055*i,H-.085*i,0,L*.118,.123,D+.14,i%2?0x596674:0x495569)
   for(let j=0;j<6;j++)p(s*(j+.5)*L/12,.78,D*.5,L*.077,1.56,.07,j>3?ebony:pine)
   line(s*L*.29,.12,s*.041,1.47,D*.54,.1,ebony)
  }
  p(0,1.6,D*.5,L,.13,.17,ebony)
 }
 roofs.push({start,end:boxes.length,x,z,w,f:z+d/2,h:H,name,arcade:true})
 return true
}
