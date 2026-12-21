import {it,expect} from 'vitest'
import {Scene,Matrix4} from 'three'
import {wildSite} from '../components/tabletop/wildSites.js'
import {wildLandmark} from '../components/tabletop/wildLandmarks.js'
import {relief} from '../components/tabletop/wildLandscape.js'
import outskirts from '@data/world/outskirts.json'
import {locationById} from '@/engine/data'
import {outskirtsLayoutArea,walkable} from '@/engine/grid'

it.each(Object.keys(outskirts.maps))('%s has an accessible landmark and keeps the road clear',town=>{
 const area=outskirtsLayoutArea(locationById(town))!
 const site=wildSite(area)
 if(town==='rivervale'){
  for(const j of [4,10,14])for(const i of [16,17])expect(area.cells[j*area.width+i]?.kind).toBe('bridge')
  return
 }
 expect(site).toBeTruthy()
 const {x,z,i,j}=site!
 expect(walkable(area.cells[j*area.width+i])).toBe(true)
 for(let row=Math.max(0,z+9);row<=z+11;row++)for(let col=x+14;col<=x+18;col++)
  expect(walkable(area.cells[row*area.width+col])).toBe(false)
 const scene=new Scene(),boxes:[Matrix4,number][]=[]
 wildLandmark({area,scene,boxes,climate:{family:'forest',snow:0}},relief(area),{trees:[],lamps:[]},site)
 expect(boxes.length+scene.children.length).toBeGreaterThan(42)
 expect(boxes.every(([m,c])=>m.elements.every(Number.isFinite)&&Number.isFinite(c))).toBe(true)
})
