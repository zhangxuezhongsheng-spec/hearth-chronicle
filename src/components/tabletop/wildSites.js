// Choose a bluff facing an existing path. Nothing can occupy a walkable cell.
const solid=new Set(['wall','rock','snow_tree','dead_tree','obsidian_rock','rot_stump','battlement','bush','tree'])
const bearings={
 dawnlight:[19,3],soriel:[15,1],rhineburg:[8,2],albena:[19,3],
 coast_ferry:[22,4],ironforge:[9,2],greyrock:[3,4],windhammer:[21,2],snowridge:[11,1],
 bloodplume:[5,3],moltenhold:[8,1],shadow_vale:[19,2],bone_hills:[6,1],silent_tomb:[14,2],
 rotmarsh:[16,1],ashport:[3,4],silvermoon:[7,2],mosswhisper:[9,1],windspeak:[18,2],
 tidehaven:[9,2],coral_bay:[15,0],canglue:[4,2],sandcastle:[21,4],sunscorch:[18,2],
 stilltide_oasis:[11,2],longan:[14,1],pingjiang:[8,1],quanzhou:[5,3],qingqiu:[19,3],
 jinzhang:[12,0],yinghe:[15,1]
}
export function wildSite(area){
 const pref=bearings[area.location]
 if(!pref)return null
 const {width:w,height:h,cells}=area
 let best=Infinity,site=null
 for(let y=0;y<h-3;y++)for(let x=2;x<w-2;x++){
  let safe=true
  for(let j=Math.max(0,y-1);j<=y+1;j++)for(let i=x-2;i<=x+2;i++)
   if(!solid.has(cells[j*w+i].kind))safe=false
  if(!safe)continue
  for(let j=y+2;j<=Math.min(h-1,y+6);j++)for(let i=x-3;i<=x+3;i++){
   if(i<0||i>=w||!['trail','floor','grass','sand','snow','ash_ground','grave_ground','swamp_ground'].includes(cells[j*w+i].kind))continue
   const score=Math.hypot(x-pref[0],y-pref[1])*.33+Math.abs(i-x)*.55+Math.abs(j-y-3)*.69+(cells[j*w+i].kind==='trail'?0:2.1)
   if(score<best){best=score;site={x:x-16,z:y-10,i,j}}
  }
 }
 return site
}
