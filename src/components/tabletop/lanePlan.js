export const cottages=[[-13, 18, 3, 2.87, "courier"], [-7, 18, 5, 3.13, "inn"], [-14, 22, 3, 2.41, "tailor"], [5, 17, 3, 2.88, "jewel"], [6, 25, 5, 3.32, "tavern"], [-2, 26, 3, 2.64, "tailor"], [10, 13, 5, 2.96, "courier"], [14, 5, 3, 2.6, "tailor"], [20, 4, 3, 3.33, "inn"], [29, 5, 3, 2.52, "grocer"], [27, 11, 5, 3.12, "tavern"], [24, 15, 5, 2.75, "tailor"], [29, 17, 3, 3.42, "inn"], [20, 21, 5, 3.24, "rose"], [26, 23, 3, 2.55, "grocer"], [12, 25, 3, 2.8, "tailor"], [30, 26, 3, 2.9, "courier"], [18, -9, 5, 3.65, "inn"], [25, -9, 5, 2.96, "grocer"], [22, -5, 3, 2.66, "tailor"], [30, -5, 3, 3.04, "courier"]]

export function heightAt(z,x){
 // These bounds are shared with the two masonry flights below.
 if(z>=15.5){
   if(x>=-15.5 && x< -4.5 && z<23.5)return 2.16
   if(x>=-4.5 && x<-.5 && z>=19.5 && z<21.5)return (11.5-Math.floor((x+4.5)*3))*.18
   if(z>=23.5 && z<26.5 && x>=-10.5 && x< -7.5)return (11.5-Math.floor((z-23.5)*4))*.18
   return 0
 }
 // Flat landings between the northern flights sit on top of retaining walls.
 if(Math.abs(x)>=2.5&&Math.abs(x)<7.5){
  if(z<=-6.5)return 2.42
  if(z<=-2.5)return .9
 }
 return Math.max(0,Math.min(.9,(-z-1.65)*.6))+Math.max(0,Math.min(1.52,(-z-5.3)*.8))
}
const streets=[
 [-15,15,6,15],[0,10,1,21],[3,23,-3,20],[2,24,16,22],[16,22,18,17],
 [8,21,8,14],[8,16,19,17],[18,17,20,10],[8,10,19,10],
 [18,2,18,10],[28,2,28,9],[15,3,30,2],[19,9,28,8],[28,8,30,14],
 [25,14,26,20],[27,20,31,22],[14,25,24,26],[23,25,24,18],[29,23,24,26],
 [-15,26,-4,26],[-5,26,-4,21],[1,27,3,22],[12,7,14,12],[3,19,11,17]
]
export function paved(x,z){
 if(Math.hypot(x-19,z-10)<4.72||Math.hypot(x-1,z-21)<3.7)return true
 for(const [a,b,c,d] of streets){
 const u=c-a,v=d-b,t=Math.min(1,Math.max(0,((x-a)*u+(z-b)*v)/(u*u+v*v)))
 if((x-a-u*t)**2+(z-b-v*t)**2<1.22)return true
 }
 return false
}

export function district({B,wood,oak,cream,stone,ink,brass,red,teal,pick,tub,flowers}){
 // Western wash terrace, open to a narrow east stair and a wider southern flight.
 for(let j=0;j<16;j++)for(let i=0;i<22;i++){
 const x=-15.25+i*.5,z=15.75+j*.5
 B(x,1.08,z,.498,2.16,.498,pick([0xb69273,0xb69983,0xcdaa8b]))
 }
 for(let j=0;j<12;j++){
 const x=-4.5+(j+.5)/3,y=heightAt(20,x)
 B(x,y/2,20.5,.34,y,2,stone)
 B(x+.142,y,20.5,.055,.048,2,cream)
 const z=23.5+(j+.5)/4,h=heightAt(z,-9)
 B(-9,h/2,z,3,h,.252,stone)
 B(-9,h,z+.104,3,.045,.063,cream)
 if(j>=4)for(const a of [-1,1]){
   B(-9+a*2,(h+.24)/2,z,.99,h+.24,.25,stone)
   B(-9+a*2,h+.27,z,1,.08,.25,cream)
 }
 if(j>=3)for(const a of [-1,1]){
   B(x,(y+.24)/2,20.5+a*1.5,.333,y+.24,1,stone)
   B(x,y+.27,20.5+a*1.5,.333,.08,1,cream)
 }
 }
 function parapet(x,z,side){
 for(let i=0;i<8;i++)for(let j of [-1,1]){
 B(x+(side?0:j*.25),.155+i*.31,z+(side?j*.25:0),side?1:.49,.298,side?.49:1,pick([0x927361,0xb69881,0x9f8373]))
 }
 B(x,2.52,z,1.01,.12,1.01,cream)
 if((x+z)%2===0){
 B(x,2.77,z,.23,.44,.23,stone)
 B(x,3.08,z,.2,.29,.2,0xffcc56)
 B(x,3.27,z,.33,.09,.33,ink)
 }
 }
 for(let x=-15;x<=-4;x++){parapet(x,16,false);if(Math.abs(x+9)>1)parapet(x,24,false)}
 for(let z=17;z<24;z++)if(z!==20&&z!==21)parapet(-4,z,true)
 // Wash line over the terrace courtyard, sagging between turned posts.
 for(let x of [-12,-6])B(x,3.28,22.85,.09,2.26,.09,wood)
 for(let i=0;i<48;i++){
 const x=-12+i*.125,h=4.36-Math.sin(i*Math.PI/48)*.3
 B(x,h,22.85,.134,.034,.04,wood)
 if(i%8>0&&i%8<7){
 let k=Math.floor(i/8),len=[.55,.86,.48,.7,.61,.88][k]
 B(x,h-len*.5,22.85+Math.sin(i)*.035,.13,len,.041,[cream,red,teal,cream,0x43577d,0xcb853c][k])
 B(x,h-len+.08,22.89,.13,.045,.04,cream)
 }}
 // Well court: two bands of granite setts, open well with windlass.
 for(let i=0;i<64;i++){
 let a=i*Math.PI/32
 for(let rad of [3.68,4.07])B(19+Math.sin(a)*rad,.012,10+Math.cos(a)*rad,.31,.04,.31,i%4?stone:cream)
 if(i%4===0)B(19+.73*Math.sin(a),.34,10+.73*Math.cos(a),.34,.71,.34,i%8?cream:stone)
 }
 B(19,.51,10,1.21,.04,1.21,teal)
 for(let a of [-1,1]){
 B(19+a*.83,1.18,10,.14,2.35,.14,wood)
 B(19+a*.53,2.57,10,1.43,.13,1.58,teal,-a*.47)
 }
 B(19,1.79,10,2.23,.17,.17,oak)
 B(19,1.22,10,.04,1.04,.04,wood)
 B(19,2.93,10,.15,.15,1.69,brass)
 for(const [x,z] of [[15,8],[23,12],[17,18],[27,19],[2,19],[16,24]]){
 B(x,.42,z,.92,.81,.78,oak)
 for(let y of [.1,.74])B(x,y,z,.98,.086,.84,wood)
 for(let a of [-1,1])B(x,.4,z+.41,.06,.96,.046,wood,a*.81)
 if(x%2)tub(x,.04+z,.89)
 else flowers(x,z+.36,.88)
 }
 // Two striped stalls fronting the well.
 for(let [x,z,c] of [[15,8,red],[23,12,teal]]){
 for(let k=-4;k<=4;k++){
 B(x+k*.193,1.95,z,.196,.11,1.43,k%2?cream:c)
 B(x+k*.193,1.79,z+.69,.197,.26,.08,k%2?cream:c)
 B(x+k*.1,.91,z+.16,.1,.15,.18,pick([0xe47d26,0xc25332,0xa9be62]))
 }
 for(let a of [-1,1])B(x+a*.48,1.2,z-.27,.085,1.56,.085,wood)
 }
 for(let [x,z] of [[1,18],[8,22],[15,11],[23,8],[26,17],[6,14],[17,3],[28,3],[-5,26]]){
 B(x,1,z,.12,2,.12,wood);B(x,2.16,z,.25,.4,.25,0xffcc56)
 B(x,2.42,z,.4,.1,.4,ink);B(x,2.51,z,.21,.1,.21,brass)
 }
}
