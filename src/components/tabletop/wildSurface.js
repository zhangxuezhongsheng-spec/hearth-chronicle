import * as T from 'three'

// Bake paths as a continuous pixel canvas, then drape it over the same relief as the actors.
export function wildSurface(scene,w,h,floor,at,road,ground,path,wet,masonry=false){
 const s=48, canvas=document.createElement('canvas')
 canvas.width=w*s;canvas.height=h*s
 const g=canvas.getContext('2d')
 let seed=31415
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const pick=a=>a[Math.floor(rand()*a.length)]
 const rgb=c=>'#'+c.toString(16).padStart(6,'0')
 function dot(x,y,l,d,c){g.fillStyle=c;g.fillRect(Math.floor(x),Math.floor(y),l,d)}
 const pos=[],uv=[],idx=[]
 const dirs=[[-1,0],[0,-1],[1,0],[0,1]]
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const k=at(i,j),pal=ground(k),x=i*s,y=j*s
  if(wet(k))continue
  dot(x,y,s,s,rgb(pal[0]))
  for(let n=0;n<160;n++){
   const a=x+rand()*s,b=y+rand()*s
   dot(a,b,2+Math.floor(rand()*7),2+Math.floor(rand()*4),rgb(pick(pal)))
   if(n%3===0){
    dot(a,b,3,2,'#26331440');dot(a+1,b-1,2,1,'#ffffba60')
   }
  }
  if(masonry){
   for(let v=0;v<s;v+=12){
    dot(x,y+v,s,1,'#14132688')
    dot(x,y+v+1,s,1,'#ffe2bf42')
    for(let u=(v/12%2)*12;u<s;u+=24){
     dot(x+u,y+v,1,12,'#15131f88')
     dot(x+u+1,y+v+2,1,9,'#ffdfbf30')
    }
   }
  }
  // A shared grid guarantees welded edges between cells with different slopes.
  const start=pos.length/3
  for(let b=0;b<=4;b++)for(let a=0;a<=4;a++){
   const u=i+a/4,v=j+b/4
   pos.push(u-16.5,floor(v-10.5,u-16.5)-.005,v-10.5)
   uv.push(u/w,1-v/h)
   const n=start+b*5+a
   if(a*b)idx.push(n-6,n-1,n,n-6,n,n-5)
  }
 }
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const k=at(i,j),x=(i+.5)*s,y=(j+.5)*s
  if(wet(k))continue
  if(road(k)){
   const links=dirs.filter(([a,b])=>road(at(i+a,j+b)))
   // Rounded bends and worn verges. Stay within the walkable strip.
   const curve=links.length===2&&links[0][0]!==links[1][0]&&links[0][1]!==links[1][1]
   const vectors=links.length?links:[[0,0]]
   for(let py=-24;py<24;py+=2)for(let px=-24;px<24;px+=2){
    const a=px+1,b=py+1
    let d=30
    if(curve){
     const u=24*(links[0][0]+links[1][0]),v=24*(links[0][1]+links[1][1])
     d=Math.abs(Math.hypot(a-u,b-v)-24)
    }else for(const [u,v] of vectors){
     const t=Math.max(0,u*a+v*b)
     d=Math.min(d,Math.hypot(a-u*t,b-v*t))
    }
    const X=x+px,Y=y+py
    const grain=Math.sin(.14*X+.11*Y)+Math.sin(.05*X-.19*Y)
    if(d>17+grain+rand()*5)continue
    dot(X,Y,2,2,rgb(path[d>16?0:grain>.3?2:1]))
    if(masonry&&(Y%12===0||(X+12*Math.floor(Y/12))%24===0))dot(X,Y,2,1,'#201d3244')
    if(rand()<.35)dot(X,Y,2,2,rand()<.5?'#663a211f':'#fff2bf30')
    if(rand()<.033){
     dot(X,Y,4,2,'#72442d80');dot(X,Y-1,3,1,'#fff0beaa')
    }
   }
  }
  if(['wall','rock','bush','tree','snow_tree','obsidian_rock','dead_tree'].includes(k)){
   const shade=g.createRadialGradient(x,y,1,x,y,52)
   shade.addColorStop(0,'#151b10b8');shade.addColorStop(1,'#26291500')
   dot(x-52,y-52,104,104,shade)
  }
 }
 const tex=new T.CanvasTexture(canvas)
 tex.colorSpace=T.SRGBColorSpace
 tex.magFilter=T.NearestFilter
 tex.minFilter=T.NearestMipmapLinearFilter
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geo.setIndex(idx);geo.computeVertexNormals()
 const mesh=new T.Mesh(geo,new T.MeshLambertMaterial({map:tex}))
 mesh.receiveShadow=true
 scene.add(mesh)
}

