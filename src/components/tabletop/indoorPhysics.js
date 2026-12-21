import {loadPhysicsEngine} from './worldPhysics.js'

// Static room in street coordinates. Navigation and physics consume the same
// authored obstacles so that seats, counters and stairs keep their use points.
export function indoorPhysics(area, walkable) {
  const rotation = {x:0,y:0,z:0,w:1}
  const point = (x,z) => ({x,y:.6,z})
  let world, capsule, disposed=false
  const ready = loadPhysicsEngine().then(R=>{
    if(disposed)return
    world = new R.World({x:0,y:-9.81,z:0})
    capsule = new R.Capsule(.38,.16)
    const {width,height,cells} = area
    // A single collider per contiguous run prevents seams in long walls.
    for(let j=0;j<height;j++){
      let start=-1
      for(let i=0;i<=width;i++){
        if(i<width && !walkable(cells[j*width+i])){
          if(start<0)start=i
        }else if(start>=0){
          world.createCollider(R.ColliderDesc.cuboid((i-start)/2,1,.5)
            .setTranslation((i+start-1)/2-16,1,j-10))
          start=-1
        }
      }
    }
    world.updateSceneQueries()
    return true
  }).catch(error=>{
    world?.free()
    world=null
    console.warn('Indoor physics unavailable, using grid collision',error)
    return false
  })
  return {
    ready,
    blocked(x,z){
      return !!world?.intersectionWithShape(point(x,z),rotation,capsule)
    },
    // Cast along the entire proposed step before the street controller
    // attempts its per-axis wall slide. No per-frame simulation for statics.
    sweep(x,z,toX,toZ){
      if(!world || (x===toX && z===toZ))return false
      return !!world.castShape(point(x,z),rotation,{x:toX-x,y:0,z:toZ-z},capsule,1,false)
    },
    dispose(){
      disposed=true
      world?.free()
      world=null
    }
  }
}
