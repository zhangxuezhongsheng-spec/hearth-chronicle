import * as T from 'three'

// One-bounce diffuse light field. Trace eight short horizontal rays per
// half-tile, once at load time. The alpha channel stores sky visibility.
export function streetBounce(boxes,area,terrace){
 const w=area.width*2,h=area.height*2,size=w*h
 const elevation=new Float32Array(size).fill(-50)
 const colors=new Uint32Array(size)
 for(const [matrix,rgb] of boxes){
  const m=matrix.elements
  const hx=Math.abs(m[0])+Math.abs(m[4]),hz=Math.abs(m[10])
  if(hx<.16||hz<.16||hx>12||hz>12)continue
  const x=(m[12]+16.5)*2,z=(m[14]+10.5)*2
  const top=m[13]+(Math.abs(m[1])+Math.abs(m[5]))/2
  for(let j=Math.max(0,Math.ceil(z-hz-.5));j<Math.min(h,z+hz-.5);j++){
   for(let i=Math.max(0,Math.ceil(x-hx-.5));i<Math.min(w,x+hx-.5);i++){
    const n=j*w+i
    if(top>elevation[n]){elevation[n]=top;colors[n]=rgb}
   }
  }
 }
 const pixels=new Uint8Array(4*size)
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const ground=terrace(j*.5-10.25,i*.5-16.25)+.24
  let r=0,g=0,b=0,shade=0
  for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++){
   if(!dx&&!dz)continue
   for(let k=1;k<=7;k++){
    const x=i+dx*k,z=j+dz*k
    if(x<0||z<0||x>=w||z>=h)break
    const n=z*w+x,dy=elevation[n]-ground
    if(dy<=0)continue
    const f=Math.min(1,dy/(.6*k))*(1-k/9)/8
    const col=colors[n]
    shade+=f
    r+=f*(col>>16&255);g+=f*(col>>8&255);b+=f*(col&255)
    break
   }
  }
  const n=(j*w+i)*4
  pixels[n]=r;pixels[n+1]=g;pixels[n+2]=b;pixels[n+3]=255*(1-shade)
 }
 const texture=new T.DataTexture(pixels,w,h)
 texture.minFilter=texture.magFilter=T.LinearFilter
 texture.needsUpdate=true
 return texture
}
