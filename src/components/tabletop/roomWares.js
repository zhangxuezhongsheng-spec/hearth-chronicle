// Local dimensions in tile units. Only occupy existing furniture; never extend stock into an aisle.
export function addWares(area,B,cloth,shop){
 const role=area.key.endsWith('_2f')?'guest':shop||area.cells.find(c=>['brothel','bathhouse'].includes(c.kind))?.kind||'study'
 const dark=0x422738,oak=0x955339,gold=0xeeb45c,wax=0xffedbc,iron=0x424358,steel=0xadb5bb
 const dye=[cloth,0x29766e,0xac3949,0x795da3,0xd37b36]
 const seed=Array.from(area.key).reduce((v,c)=>(v*31+c.charCodeAt(0))>>>0,0)
 return (cell,i,j)=>{
  const shelf=cell.kind==='shelf'
  const counter=cell.kind==='counter'
  const variant=(seed+i+3*j)%5
  if(cell.kind==='bed'){
   for(const a of [-1,1]){
    B(i-16+a*.425,.63,j-10.45,.084,1.16,.09,dark)
    B(i-16+a*.425,1.23,j-10.45,.085,.085,.085,gold,.785)
   }
   for(let n=-2;n<=2;n++)B(i-16+n*.14,.59,j-9.88,.078,.078,.032,gold,.785)
  }
  if(!shelf&&!counter&&cell.kind!=='table')return false
  if(!shelf&&['tavern','smithy','temple'].includes(role))return false
  if(shelf&&j<3&&['inn','apothecary','tavern','tailor'].includes(role))return false
  const x=i-16,z=j-10
  let base=.82
  function part(u,y,v,w,h,d,color,a=0){B(x+u,base+y,z+v,w,h,d,color,a)}
  function book(u,y,color){
   part(u,y+.065,.03,.39,.09,.32,wax)
   for(const h of [.012,.118])part(u,y+h,.03,.415,.024,.34,color)
   part(u,y+.065,.195,.414,.122,.03,color)
   for(const a of [-1,1])part(u+a*.14,y+.065,.216,.017,.121,.013,gold)
  }
  function candle(u,h){
   part(u,.028,0,.16,.056,.16,gold)
   part(u,h/2+.056,0,.081,h,.081,wax)
   part(u,h+.12,0,.063,.1,.062,0xff9732,.24)
  }
  function flask(u,v,color,h){
   part(u,.07,v,.143,.14,.153,color)
   part(u,.078,v+.08,.103,.063,.014,wax)
   part(u,.14+h/2,v,.074,h,.078,color)
   part(u,.15+h,v,.093,.043,.091,gold)
  }
  function coin(u,v,n){
   for(let l=0;l<n;l++)part(u,.021+l*.04,v,.148,.039,.14,l%2?gold:0xb06b25)
  }
  function rack(n){
   const u=(n-1)*.289,color=dye[(n+variant)%5]
   switch(role){
    case 'bakery':
     part(u,.077,0,.251,.136,.32,0xc87325)
     part(u,.16,0,.198,.064,.28,0xf4b552)
     for(let t=-1;t<=1;t++)part(u,.197,t*.083,.14,.014,.035,wax)
     break
    case 'butcher':
     part(u,.193,0,.066,.25,.079,wax)
     part(u,.097,0,.213,.158,.26,0xb33435,.12)
     part(u,.094,.138,.102,.081,.02,0xf2b699,.24)
     break
    case 'cobbler':
     part(u,.039,0,.22,.071,.39,dark)
     part(u,.113,0,.204,.085,.34,oak)
     part(u,.211,-.067,.192,.156,.189,oak)
     part(u,.265,-.067,.212,.045,.205,gold)
     break
    case 'bank':coin(u,0,4+(variant+n)%4);break
    case 'magic':case 'jeweler':case 'carver':
     part(u,.054,0,.232,.106,.24,dark)
     part(u,.114,0,.243,.021,.249,gold)
     part(u,.229,0,.138,.138,.124,[0x64e3de,0xc995ed,0xff717a][n],Math.PI/4)
     part(u-.015,.26,.068,.042,.046,.014,wax,.785)
     break
    case 'tailor':case 'bathhouse':case 'guest':
     for(let k=0;k<3;k++)part(u,.055+k*.11,0,.263-k*.01,.103,.35,k===1?color:wax)
     part(u,.169,.18,.043,.317,.018,gold)
     break
    case 'temple':candle(u,n===1?.3:.18);break
    case 'smithy':case 'guild':
     part(u,.168,0,.043,.325,.05,oak)
     part(u,.272,0,.219,.097,.115,steel)
     part(u,.272,.062,.087,.105,.019,iron)
     break
    case 'study':case 'informant':
     part(u,.174,0,.238,.339,.34,color)
     for(const h of [.045,.28])part(u,h,.177,.235,.018,.026,gold)
     part(u,.17,.179,.14,.089,.02,wax)
     break
    default:flask(u,0,color,.061+n*.047)
   }
  }
  if(shelf){
   const rows=j<3?4:1
   base=0
   part(0,.3*rows,-.246,.93,.6*rows,.102,dark)
   for(const a of [-1,1])part(a*.458,.3*rows,0,.069,.6*rows,.57,oak)
   for(let row=0;row<rows;row++){
    base=.6*row
    part(0,.049,0,.974,.098,.613,oak)
    base+=.098
    if((row+variant)%4===2&&rows>1){
     for(const a of [-1,1]){
      part(a*.21,.19,0,.401,.38,.433,dark)
      part(a*.21,.19,.223,.361,.318,.027,oak)
      part(a*.21,.19,.26,.11,.058,.052,gold)
     }
    }else for(let n=0;n<3;n++)rack(n)
   }
   base=.6*rows
   part(0,.03,0,.99,.06,.64,oak)
   part(0,.007,.323,.965,.026,.023,gold)
   return true
  }
  part(0,.026,0,.95,.052,.644,cloth)
  for(const a of [-1,1])part(0,.057,a*.285,.948,.013,.024,gold)
  base+=.052
  if(role==='bank'&&counter){
   part(0,.316,0,.048,.624,.058,gold)
   part(0,.591,0,.74,.031,.041,gold)
   for(const a of [-1,1]){
    part(.29*a,.407,0,.014,.355,.017,gold)
    part(.29*a,.214,0,.255,.038,.22,iron)
   }
   part(.29,.254,0,.145,.042,.14,gold)
   part(0,.036,0,.24,.072,.23,oak)
  }else if(['inn','study','informant','guild'].includes(role)){
   book(-.213,0,dark)
   if(counter||variant%2)book(-.213,.13,dye[variant])
   part(.21,.069,0,.16,.138,.153,iron)
   part(.21,.145,0,.116,.025,.122,gold)
   part(.286,.245,0,.024,.326,.029,gold,-.43)
   part(.354,.394,0,.067,.21,.025,wax,-.43)
   part(.37,.394,.019,.011,.213,.01,oak,-.43)
  }else if(role==='brothel'){
   candle(-.32,.27);flask(.3,0,dye[variant],.13)
   for(let l=-2;l<=2;l++)part(.048*l,.153,0,.065,.285,.047,l%2?cloth:wax,-.31*l)
  }else for(let n=0;n<3;n++)rack(n)
  return true
 }
}

