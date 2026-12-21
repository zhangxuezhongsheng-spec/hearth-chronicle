import {expect,it} from 'vitest'
import {indoorPhysics} from '../components/tabletop/indoorPhysics.js'

it('keeps a single-tile doorway open and stops fast steps through furniture',async()=>{
  const area={width:5,height:5,cells:[...'#####'+'#...#'+'##.##'+'#...#'+'#####']}
  const physics=indoorPhysics(area,(cell:string)=>cell==='.')
  try {
    expect(await physics.ready).toBe(true)
    for(let j=1;j<=3;j++)expect(physics.blocked(-14,j-10)).toBe(false)
    expect(physics.sweep(-14,-9,-14,-7)).toBe(false)
    expect(physics.sweep(-15,-9,-15,-7)).toBe(true)
    expect(physics.blocked(-14.4,-8)).toBe(true)
    expect(physics.blocked(-14.3,-8)).toBe(false)
  } finally { physics.dispose() }
})

it('allows leaving before physics loads',async()=>{
  const room=indoorPhysics({width:1,height:1,cells:['#']},()=>false)
  room.dispose()
  await room.ready
  expect(room.blocked(-16,-10)).toBe(false)
})
