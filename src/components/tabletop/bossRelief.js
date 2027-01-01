// Profiles keyed by settlement or mythic pocket. Each row contains the north
// sanctuary elevation, then west and east overlooks [x,y,height,radius].
const profiles = {
  dawnlight: [2, [8,11,1.8,6], [24,21,1.2,5]],
  soriel: [2.3, [6,11,1.4,4], [25,21,1.3,5]],
  rhineburg: [1.7, [8,15,2.8,7], [24,10,1.2,5]],
  albena: [3.6, [10,10,2.6,7], [28,18,2,6]],
  rivervale: [1.5, [6,14,2.1,6], [24,20,1.7,6]],
  coast_ferry: [1.6, [6,7,1.3,5], [28,14,1.4,5]],
  ironforge: [2.4, [5,9,2.8,7], [26,18,3,7]],
  greyrock: [4.1, [11,13,1.8,6], [26,10,3.4,8]],
  windhammer: [2.4, [7,19,2.4,7], [26,8,2.6,8]],
  snowridge: [2, [9,9,2.4,6], [26,16,2,6]],
  bloodplume: [3.5, [7,9,2.8,6], [26,9,2.8,6]],
  moltenhold: [2.7, [8,18,2.5,6], [24,13,2.7,6]],
  shadow_vale: [1.8, [7,12,2.8,8], [24,20,1.6,4]],
  bone_hills: [2.3, [5,13,2.1,5], [24,10,2.9,7]],
  silent_tomb: [2.8, [10,16,1.5,6], [24,16,1.5,6]],
  rotmarsh: [1.4, [6,11,1.5,5], [26,6,1.1,4]],
  ashport: [1.6, [6,8,1.6,5], [23,20,1.6,5]],
  silvermoon: [3.3, [8,12,2.6,8], [25,7,3.3,9]],
  mosswhisper: [1.7, [9,7,1.6,5], [27,18,1.3,5]],
  windspeak: [3.8, [9,9,3.2,8], [26,15,2.9,7]],
  tidehaven: [2.2, [7,11,1.8,5], [27,7,2.4,7]],
  coral_bay: [1.6, [8,15,1.3,5], [27,6,1.8,5]],
  canglue: [2.6, [8,12,1.9,5], [26,12,1.9,5]],
  sandcastle: [3.1, [8,10,1.5,6], [25,20,1.8,5]],
  sunscorch: [3.6, [8,14,3.4,8], [25,9,3.7,9]],
  stilltide_oasis: [2.2, [7,16,2.1,6], [25,10,1.8,6]],
  longan: [3.1, [8,19,1.6,5], [25,10,2.1,6]],
  pingjiang: [1.6, [7,10,1.4,5], [25,16,1.7,6]],
  quanzhou: [2, [6,6,1.6,5], [27,15,1.9,6]],
  qingqiu: [2.9, [7,14,2.3,6], [25,20,1.8,6]],
  jinzhang: [3.2, [8,9,2.8,8], [25,16,1.7,6]],
  yinghe: [3.7, [10,12,3.3,8], [27,9,2.2,5]],
  sm_mythic_ashen_throne: [3.6, [8,9,2.5,6], [26,9,2.5,6]],
  sm_mythic_abyssal_trench: [1.6, [8,8,1.3,5], [26,17,1.5,5]],
  sm_mythic_chronos_rift: [3, [8,13,2.6,6], [26,13,2.6,6]],
  sm_mythic_crimson_altar: [3.3, [9,10,2.1,6], [25,10,2.1,6]],
  sm_mythic_astral_terminus: [4, [6,8,3,7], [24,17,2.4,6]],
}

export function bossRelief(area) {
  const {width:w, height:h, cells} = area
  const [summit, ...spurs] = profiles[area.special] ?? profiles[area.location] ?? [2]
  const water = new Set(['water','bridge','bog_mire','lava_pool'])
  const clamp = (x,m) => Math.max(0,Math.min(x,m))
  const height = Float32Array.from(cells, ({kind},i) => {
    if (water.has(kind)) return 0
    const x=i%w, y=Math.floor(i/w)
    const t=clamp((15-y)/10,1)
    let v=summit*t*t*(3-2*t)
    for (const [cx,cy,peak,r] of spurs) {
      const d=clamp(Math.hypot(x-cx,y-cy)/r,1)
      v=Math.max(v,peak*(1-d*d*(3-2*d)))
    }
    return v
  })
  // Two distance-transform sweeps cap all neighbour rises and keep landing pads level.
  for (const dir of [1,-1]) {
    for(let i=dir===1?0:height.length-1;i>=0&&i<height.length;i+=dir) {
      const adjacent = i%w===(dir===1?0:w-1) ? Infinity : height[i-dir]
      height[i]=Math.min(height[i], .44 + Math.min(adjacent,height[i-dir*w]??Infinity))
    }
  }
  return (z,x=0) => {
    const u=clamp(x+16,w-1), v=clamp(z+10,h-1)
    const a=Math.min(w-2,Math.floor(u)), b=Math.min(h-2,Math.floor(v))
    const row=j=>height[j]*(1-u+a)+height[j+1]*(u-a)
    return row(a+b*w)*(1-v+b)+row(a+(b+1)*w)*(v-b)
  }
}
