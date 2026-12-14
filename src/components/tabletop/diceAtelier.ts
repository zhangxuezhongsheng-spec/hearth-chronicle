import type { Material } from 'three'
import { atelierNumerals } from './atelierNumerals'
import { numerals } from './engravedNumerals'

export const collections = {
  art_plum: {font:atelierNumerals.tide, ink:0x110912, edge:0x990e2c, lip:0x5b1225},
  art_lapis:{font:atelierNumerals.oracle, ink:0xffd677,edge:0x153588,lip:0xb88636},
  art_drake:{font:atelierNumerals.thorn,ink:0xffbc2a,edge:0x25154c,lip:0x984610},
  art_luna:{font:numerals.astral,ink:0xf3f2ff,edge:0x48346e,lip:0x9996ca},
  art_aegis:{font:numerals.spire,ink:0xffbd28,edge:0x084778,lip:0x8e4313},
}
export type Collection=keyof typeof collections

// Paths share a local 100-unit seal. The height pass sinks the inlay below the gloss.
export function seal(ctx:CanvasRenderingContext2D,id:Collection,height:boolean){
  const light=height?'#555':'#fff5d9', gold=height?'#575757':'#efc269',dark=height?'#262626':'#1a0a18'
  function path(d:string,c:string,width=0){
    const p=new Path2D(d)
    if(width){ctx.strokeStyle=c;ctx.lineWidth=width;ctx.stroke(p)}
    else {ctx.fillStyle=c;ctx.fill(p)}
  }
  ctx.lineCap='round';ctx.lineJoin='round'
  if(id==='art_plum'){
    path('M-41 33 Q-25 11 -7 14 Q9 19 32 -10 L47 -12 M-29 22 L-35 -2 M13 7 L11 -28',dark,9)
    path('M-18 16 Q-4 14 5 38 Q-15 37 -18 16 M19 4 Q42 -5 48 8 Q29 15 19 4 M12 -14 Q20 -42 36 -39 Q35 -22 12 -14',dark)
    for(const [x,y,k] of [[-8,-8,1.14],[31,-11,.50],[-33,10,.43]] as const){
      ctx.save();ctx.translate(x,y);ctx.scale(k,k)
      for(let i=0;i<5;i++){
        const petal='M0 1 C-27 -13 -9 -34 0 -26 C10 -34 25 -12 0 1'
        path(petal,dark,4);path(petal,light);ctx.rotate(Math.PI*.4)
      }
      for(let i=0;i<8;i++){path('M0 0 L0 -10',dark,1.7);path('M0 -9 L0 -11',gold,4);ctx.rotate(Math.PI/4)}
      ctx.restore()
    }
  }else if(id==='art_lapis'){
    for(const side of [-1,1]){
      ctx.save();ctx.scale(side,1)
      path('M-6 38 Q39 19 29 -25',gold,3)
      for(let j=0;j<4;j++){
        ctx.save();ctx.translate([8,19,27,30][j]!,[30,18,4,-12][j]!);ctx.rotate(.58-j*.21)
        path('M0 1 Q-15 -5 -11 -22 Q0 -17 0 1 M0 1 Q13 4 19 -12 Q6 -12 0 1',gold);ctx.restore()
      }
      ctx.restore()
    }
    path('M0 -41 L5 -17 L19 -11 L5 -6 L0 15 L-5 -6 L-19 -11 L-5 -17 Z',light)
  }else if(id==='art_drake'){
    path('M-46 33 Q-38 1 -17 -5 L-33 -10 L-12 -17 L-26 -40 L3 -23 L21 -42 L14 -20 L26 -13 L31 -4 L49 2 L43 15 L22 12 L11 20 L36 20 L22 29 L1 25 L-6 13 Q-24 18 -23 41 L-31 27 Z',gold)
    path('M-16 -19 L-3 -13 L-14 -33 M-19 8 L-12 12 L-24 17 M-7 3 L3 8 L-6 13',dark,2.4)
    path('M-3 -12 L20 -6 L13 -1 Z M34 4 L41 4 L37 8 Z M-34 18 Q-24 2 -5 1 Q-25 7 -34 18',dark)
  }else if(id==='art_luna'){
    path('M-2 -45 A44 44 0 1 0 43 17 A38 38 0 0 1 -2 -45',light)
    path('M-9 24 Q-16 19 -7 6 L-14 -18 L-2 -10 L10 -10 L22 -19 L19 3 Q19 10 13 12 L20 24 Z',light)
    path('M13 28 C51 36 41 2 31 10',light,5)
    path('M-9 -3 L1 0 L-1 5 Z M7 0 L18 -3 L10 5 Z',dark)
    path('M32 -43 L35 -33 L43 -30 L35 -27 L32 -16 L29 -27 L20 -30 L29 -33 Z',light)
  }else{
    path('M0 -25 L34 -13 Q34 23 0 45 Q-34 23 -34 -13 Z',gold,8)
    path('M0 -15 L25 -7 Q22 20 0 34 Z',gold)
    for(const side of [-1,1]){
      ctx.save();ctx.scale(side,1)
      path('M-42 -46 L-27 -39 L-13 -25 L-21 -21 L-37 -32 Z M25 26 L44 43 M23 40 L40 21',gold,5);ctx.restore()
    }
  }
}

// Evaluate the mineral bands in object coordinates so they flow across the roundovers.
export function shadeMineral(m:Material,id:Collection,radius:number,face:boolean){
  const color={
    art_plum:'vec3(.385,.005,.029)*(1.+.08*cloud)',
    art_lapis:'mix(vec3(.003,.009,.061),vec3(.012,.096,.47),smoothstep(-1.8,1.9,cloud))',
    art_drake:'mix(mix(vec3(.58,.018,.011),vec3(.26,.024,.26),smoothstep(-.59,-.05,h)),mix(vec3(.002,.27,.63),vec3(.006,.007,.095),smoothstep(.06,.73,h)),smoothstep(-.16,.14,h))',
    art_luna:'mix(vec3(.017,.006,.054),vec3(.28,.175,.55),smoothstep(-.38,1.15,-h+.27*cloud))',
    art_aegis:'mix(mix(vec3(.005,.01,.078),vec3(.001,.34,.68),smoothstep(.21,.86,abs(dot(normalize(vStone),normalize(vec3(.68,.31,1.)))))),mix(vec3(.65,.033,.005),vec3(.002,.23,.089),smoothstep(-.1,.1,h)),smoothstep(.41,.8,abs(h)))',
  }[id]
  m.customProgramCacheKey=()=>id+String(face)
  m.onBeforeCompile=s=>{
    s.uniforms.uScale={value:1/radius}
    s.vertexShader='varying vec3 vStone; uniform float uScale;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvStone=position*uScale;')
    s.fragmentShader='varying vec3 vStone;\n'+s.fragmentShader.replace('#include <map_fragment>',`
      vec3 q=vStone;
      float cloud=sin(8.*q.z+4.*q.x+sin(q.y*13.))+sin(q.x*13.+q.y*7.)*.55+sin(36.*q.z+19.*q.y)*.27;
      float h=-q.y+.32*q.x+.17*q.z+.087*cloud;
      vec3 mineral=${color};
      ${face?`vec3 stamp=texture2D(map,vMapUv).rgb;
        float cut=texture2D(bumpMap,vBumpMapUv).r;
        vec2 px=1.4/vec2(textureSize(bumpMap,0));
        float upper=texture2D(bumpMap,vBumpMapUv+vec2(-px.x,px.y)).r;
        float lower=texture2D(bumpMap,vBumpMapUv+vec2(px.x,-px.y)).r;
        float bevel=clamp((lower-upper)*1.85,-.84,.62);
        float line=1.-smoothstep(.38,.71,cut);
        float contact=smoothstep(.04,.27,max(upper,lower)-cut);
        vec3 enamel=stamp*(1.-.55*contact);
        mineral=mix(mineral*(.55+stamp.r*1.9)+max(vec3(0.),stamp-.41)*1.3,enamel,line);
        mineral=mineral*(1.+bevel)+vec3(.30,.23,.14)*max(0.,bevel);`:''}
      diffuseColor.rgb=mineral;
    `).replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=mineral*.19;')
  }
}
