// 自機越肩視角（OTS）彈簧臂防穿牆相機系統 + Rapier3D v0.12.0 真實物理引擎
// 具備異步 WASM 零競態墓碑佇列（initToken + pendingChests/Shatters/Teleport），杜絕首幀碰撞盒漏掛與切層競態。

import * as THREE from 'three'
import type RAPIER_NS from '@dimforge/rapier3d-compat'
import { DUNGEON_CELL_SIZE, DUNGEON_WALL_HEIGHT, type DungeonTopology } from '@/engine/dungeonMeta'

type RapierModule = typeof RAPIER_NS

let rapierBoot: Promise<RapierModule> | null = null

export function ensureRapier(): Promise<RapierModule> {
  if (!rapierBoot) {
    rapierBoot = import('@dimforge/rapier3d-compat').then(async (mod) => {
      const R = (mod as unknown as { default?: RapierModule }).default ?? mod
      await R.init()
      return R
    })
  }
  return rapierBoot
}

export interface OtsPreset {
  armDist: number
  shoulderRight: number
  camHeight: number
  targetDist: number
  targetHeight: number
  fov: number
}

export const OTS_ICONIC_CLOSE: OtsPreset = {
  armDist: 1.26,
  shoulderRight: 0.58,
  camHeight: 1.46,
  targetDist: 14.5,
  targetHeight: 1.46,
  fov: 54,
}

export const OTS_TACTICAL_MID: OtsPreset = {
  armDist: 3.45,
  shoulderRight: 0.66,
  camHeight: 2.18,
  targetDist: 8.5,
  targetHeight: 1.2,
  fov: 56,
}

export interface OtsCameraRigState {
  yaw: number
  targetYaw: number
  pitch: number
  targetPitch: number
  zoom: number
  targetZoom: number
  currentArm: number
  shakeMag: number
  shakeDecay: number
}

export function createOtsCameraRig(initialYaw: number): OtsCameraRigState {
  return {
    yaw: initialYaw,
    targetYaw: initialYaw,
    pitch: -0.02,
    targetPitch: -0.02,
    zoom: 0.08,
    targetZoom: 0.08,
    currentArm: 1.35,
    shakeMag: 0,
    shakeDecay: 7.5,
  }
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from + Math.PI) % (Math.PI * 2)
  if (diff < 0) diff += Math.PI * 2
  return diff - Math.PI
}

export interface DynamicDebrisVisual {
  body: RAPIER_NS.RigidBody
  mesh: THREE.Mesh
  ttl: number
  maxTtl: number
  kind: 'shard' | 'coin' | 'gem' | 'dart'
}

export interface PendulumChandelier {
  id: string
  group: THREE.Group
  wx: number
  wy: number
  wz: number
  angleX: number
  angleZ: number
  velX: number
  velZ: number
}

const FIXED_DT = 1 / 60
const MAX_ACCUM = 0.06

export class DungeonPhysicsWorld {
  private R: RapierModule | null = null
  private world: RAPIER_NS.World | null = null
  private controller: RAPIER_NS.KinematicCharacterController | null = null
  private playerBody: RAPIER_NS.RigidBody | null = null
  private playerCollider: RAPIER_NS.Collider | null = null
  private breakableColliders = new Map<string, RAPIER_NS.Collider>()
  private chestColliders = new Map<string, RAPIER_NS.Collider>()

  // 異步 WASM 初始化前的目標狀態佇列（支援墓碑抵消與世代權杖防護）
  private initToken = 0
  private pendingChests = new Map<string, { wx: number; wz: number } | null>()
  private pendingShatters = new Map<string, { wx: number; wz: number; kind: 'crate' | 'barrel' | 'urn' }>()
  private pendingTeleport: { wx: number; wz: number } | null = null

  private debris: DynamicDebrisVisual[] = []
  private pendulums: PendulumChandelier[] = []
  private accum = 0
  private disposed = false

  readonly heroPos = new THREE.Vector3()
  private heroVelY = 0
  private grounded = true

  private readonly debrisParent: THREE.Group
  private readonly shardGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14)
  private readonly coinGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.032, 10)
  private readonly gemGeo = new THREE.OctahedronGeometry(0.11, 0)
  private readonly dartGeo = new THREE.BoxGeometry(0.05, 0.05, 0.34)
  private readonly woodShardMat = new THREE.MeshStandardMaterial({ color: 0x9c6438, roughness: 0.86 })
  private readonly clayShardMat = new THREE.MeshStandardMaterial({ color: 0xb26d52, roughness: 0.78 })
  private readonly coinMat = new THREE.MeshStandardMaterial({
    color: 0xffcf54,
    emissive: 0x7a5310,
    roughness: 0.28,
    metalness: 0.86,
  })
  private readonly gemMat = new THREE.MeshStandardMaterial({
    color: 0x5ef2d6,
    emissive: 0x268f7e,
    roughness: 0.18,
    metalness: 0.35,
  })
  private readonly dartMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee9,
    emissive: 0x434c5e,
    roughness: 0.35,
    metalness: 0.8,
  })

  constructor(scene: THREE.Scene, startPos: THREE.Vector3) {
    this.heroPos.copy(startPos)
    this.debrisParent = new THREE.Group()
    scene.add(this.debrisParent)
  }

  async init(topo: DungeonTopology): Promise<boolean> {
    const token = ++this.initToken
    const R = await ensureRapier()
    if (this.disposed || token !== this.initToken) return false
    this.R = R
    const world = new R.World({ x: 0, y: -14.5, z: 0 })
    this.world = world

    const half = DUNGEON_CELL_SIZE * 0.5
    for (const c of topo.walkableCells) {
      world.createCollider(
        R.ColliderDesc.cuboid(half, 0.25, half).setTranslation(c.wx, -0.25, c.wz).setFriction(0.8),
      )
      if (c.cell.kind === 'boss' && !c.cell.done) {
        world.createCollider(
          R.ColliderDesc.cylinder(0.85, 0.92).setTranslation(c.wx, 0.85, c.wz),
        )
      }
    }

    const pilasterRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.25)
    for (const w of topo.walls) {
      const isNS = w.dir === 'N' || w.dir === 'S'
      const hx = isNS ? half : 0.22
      const hz = isNS ? 0.22 : half
      world.createCollider(
        R.ColliderDesc.cuboid(hx, DUNGEON_WALL_HEIGHT * 0.6, hz).setTranslation(
          w.wx,
          DUNGEON_WALL_HEIGHT * 0.6,
          w.wz,
        ),
      )
      if (w.hasPilaster) {
        const px = isNS ? w.wx - half : w.wx
        const pz = isNS ? w.wz : w.wz - half
        world.createCollider(
          R.ColliderDesc.cuboid(0.24, DUNGEON_WALL_HEIGHT * 0.55, 0.24)
            .setTranslation(px, DUNGEON_WALL_HEIGHT * 0.55, pz)
            .setRotation({ x: pilasterRot.x, y: pilasterRot.y, z: pilasterRot.z, w: pilasterRot.w }),
        )
      }
    }

    for (const b of topo.breakables) {
      const col = world.createCollider(
        R.ColliderDesc.cylinder(0.38, 0.34).setTranslation(b.wx, 0.38, b.wz),
      )
      this.breakableColliders.set(b.id, col)
    }

    const pBody = world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(
        this.heroPos.x,
        this.heroPos.y + 0.78,
        this.heroPos.z,
      ),
    )
    const pCol = world.createCollider(R.ColliderDesc.capsule(0.42, 0.33), pBody)
    this.playerBody = pBody
    this.playerCollider = pCol

    if (typeof world.createCharacterController === 'function') {
      const ctrl = world.createCharacterController(0.025)
      ctrl.setSlideEnabled(true)
      ctrl.setMaxSlopeClimbAngle((48 * Math.PI) / 180)
      ctrl.setMinSlopeSlideAngle((32 * Math.PI) / 180)
      ctrl.enableAutostep(0.38, 0.22, true)
      ctrl.enableSnapToGround(0.28)
      ctrl.setApplyImpulsesToDynamicBodies(true)
      ctrl.setCharacterMass(65)
      this.controller = ctrl
    }

    // 沖刷 WASM 載入前累積的首幀寶箱碰撞盒、碎裂物與傳送指令
    this.flushPendingQueue()
    world.updateSceneQueries()
    return true
  }

  private flushPendingQueue() {
    if (!this.world || !this.R || this.disposed) return
    for (const [key, entry] of this.pendingChests.entries()) {
      if (entry === null) this.removeChestImmediate(key)
      else this.registerChestImmediate(key, entry.wx, entry.wz)
    }
    this.pendingChests.clear()

    for (const [id, sh] of this.pendingShatters.entries()) {
      this.shatterPropImmediate(id, sh.wx, sh.wz, sh.kind)
    }
    this.pendingShatters.clear()

    if (this.pendingTeleport) {
      const { wx, wz } = this.pendingTeleport
      this.pendingTeleport = null
      this.teleportHeroImmediate(wx, wz)
    }
  }

  private registerChestImmediate(key: string, wx: number, wz: number) {
    if (!this.world || !this.R) return
    const existing = this.chestColliders.get(key)
    if (existing) this.world.removeCollider(existing, true)
    const col = this.world.createCollider(
      this.R.ColliderDesc.cuboid(0.46, 0.42, 0.34).setTranslation(wx, 0.42, wz),
    )
    this.chestColliders.set(key, col)
  }

  private removeChestImmediate(key: string) {
    const col = this.chestColliders.get(key)
    if (col && this.world) {
      this.world.removeCollider(col, true)
      this.chestColliders.delete(key)
    }
  }

  registerChestCollider(key: string, wx: number, wz: number) {
    if (this.disposed) return
    if (!this.world || !this.R) {
      this.pendingChests.set(key, { wx, wz })
      return
    }
    this.registerChestImmediate(key, wx, wz)
  }

  removeChestCollider(key: string) {
    if (this.disposed) return
    if (!this.world || !this.R) {
      this.pendingChests.set(key, null)
      return
    }
    this.removeChestImmediate(key)
  }

  registerChandelier(id: string, group: THREE.Group, wx: number, wy: number, wz: number) {
    this.pendulums.push({
      id,
      group,
      wx,
      wy,
      wz,
      angleX: (Math.random() - 0.5) * 0.05,
      angleZ: (Math.random() - 0.5) * 0.05,
      velX: (Math.random() - 0.5) * 0.08,
      velZ: (Math.random() - 0.5) * 0.08,
    })
  }

  triggerHop() {
    if (this.grounded) {
      this.heroVelY = 4.6
      this.grounded = false
    }
  }

  private shatterPropImmediate(id: string, wx: number, wz: number, kind: 'crate' | 'barrel' | 'urn') {
    const col = this.breakableColliders.get(id)
    if (col && this.world) {
      this.world.removeCollider(col, true)
      this.breakableColliders.delete(id)
    }
    this.impulseNearbyChandeliers(wx, wz, 4.8, 0.85)
    if (!this.world || !this.R) return

    const mat = kind === 'urn' ? this.clayShardMat : this.woodShardMat
    for (let i = 0; i < 14; i++) {
      this.trimDebrisCap(92)
      const ox = (Math.random() - 0.5) * 0.42
      const oy = 0.22 + Math.random() * 0.52
      const oz = (Math.random() - 0.5) * 0.42
      const body = this.world.createRigidBody(
        this.R.RigidBodyDesc.dynamic()
          .setTranslation(wx + ox, oy, wz + oz)
          .setLinvel(ox * 6.5 + (Math.random() - 0.5) * 2.4, 2.6 + Math.random() * 3.4, oz * 6.5 + (Math.random() - 0.5) * 2.4)
          .setAngvel({
            x: (Math.random() - 0.5) * 14,
            y: (Math.random() - 0.5) * 14,
            z: (Math.random() - 0.5) * 14,
          })
          .setLinearDamping(0.45)
          .setAngularDamping(0.55),
      )
      this.world.createCollider(
        this.R.ColliderDesc.cuboid(0.07, 0.07, 0.07).setRestitution(0.36).setFriction(0.72),
        body,
      )
      const mesh = new THREE.Mesh(this.shardGeo, mat)
      const scale = 0.7 + Math.random() * 0.65
      mesh.scale.setScalar(scale)
      mesh.position.set(wx + ox, oy, wz + oz)
      this.debrisParent.add(mesh)
      this.debris.push({ body, mesh, ttl: 4.5 + Math.random() * 1.5, maxTtl: 5.5, kind: 'shard' })
    }
  }

  shatterProp(id: string, wx: number, wz: number, kind: 'crate' | 'barrel' | 'urn') {
    if (this.disposed) return
    if (!this.world || !this.R) {
      this.pendingShatters.set(id, { wx, wz, kind })
      return
    }
    this.shatterPropImmediate(id, wx, wz, kind)
  }

  spawnLootFountain(wx: number, wz: number, count = 16) {
    this.impulseNearbyChandeliers(wx, wz, 5.0, 0.55)
    if (!this.world || !this.R) return
    for (let i = 0; i < count; i++) {
      this.trimDebrisCap(92)
      const isGem = i % 5 === 0
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4
      const speed = 1.1 + Math.random() * 1.7
      const body = this.world.createRigidBody(
        this.R.RigidBodyDesc.dynamic()
          .setTranslation(wx + Math.cos(ang) * 0.14, 0.72, wz + Math.sin(ang) * 0.14)
          .setLinvel(Math.cos(ang) * speed, 3.6 + Math.random() * 2.2, Math.sin(ang) * speed)
          .setAngvel({
            x: (Math.random() - 0.5) * 16,
            y: (Math.random() - 0.5) * 16,
            z: (Math.random() - 0.5) * 16,
          })
          .setLinearDamping(0.35),
      )
      this.world.createCollider(
        this.R.ColliderDesc.ball(0.085).setRestitution(0.58).setFriction(0.45),
        body,
      )
      const mesh = new THREE.Mesh(isGem ? this.gemGeo : this.coinGeo, isGem ? this.gemMat : this.coinMat)
      this.debrisParent.add(mesh)
      this.debris.push({ body, mesh, ttl: 5.2, maxTtl: 5.2, kind: isGem ? 'gem' : 'coin' })
    }
  }

  spawnTrapBurst(wx: number, wz: number) {
    this.impulseNearbyChandeliers(wx, wz, 6.5, 1.35)
    if (!this.world || !this.R) return
    for (let i = 0; i < 10; i++) {
      this.trimDebrisCap(92)
      const ang = (i / 10) * Math.PI * 2
      const body = this.world.createRigidBody(
        this.R.RigidBodyDesc.dynamic()
          .setTranslation(wx + Math.cos(ang) * 0.25, 0.28, wz + Math.sin(ang) * 0.25)
          .setLinvel(Math.cos(ang) * 3.2, 2.8 + Math.random() * 1.8, Math.sin(ang) * 3.2)
          .setAngvel({ x: 8, y: 6, z: 8 }),
      )
      this.world.createCollider(
        this.R.ColliderDesc.cuboid(0.04, 0.04, 0.14).setRestitution(0.42),
        body,
      )
      const mesh = new THREE.Mesh(this.dartGeo, this.dartMat)
      this.debrisParent.add(mesh)
      this.debris.push({ body, mesh, ttl: 2.8, maxTtl: 2.8, kind: 'dart' })
    }
  }

  impulseNearbyChandeliers(wx: number, wz: number, radius: number, power: number) {
    for (const p of this.pendulums) {
      const dx = p.wx - wx
      const dz = p.wz - wz
      const d = Math.hypot(dx, dz)
      if (d <= radius) {
        const falloff = (1 - d / radius) * power
        p.velX += (Math.random() - 0.5 + (dz / Math.max(0.5, d)) * 0.5) * falloff
        p.velZ += (Math.random() - 0.5 - (dx / Math.max(0.5, d)) * 0.5) * falloff
      }
    }
  }

  private trimDebrisCap(maxCount: number) {
    while (this.debris.length >= maxCount) {
      const oldest = this.debris.shift()
      if (oldest) {
        this.debrisParent.remove(oldest.mesh)
        if (this.world) this.world.removeRigidBody(oldest.body)
      }
    }
  }

  private teleportHeroImmediate(wx: number, wz: number) {
    this.heroPos.set(wx, 0, wz)
    this.heroVelY = 0
    this.grounded = true
    if (this.playerBody) {
      this.playerBody.setTranslation({ x: wx, y: 0.78, z: wz }, true)
      this.playerBody.setNextKinematicTranslation({ x: wx, y: 0.78, z: wz })
    }
  }

  teleportHero(wx: number, wz: number) {
    if (this.disposed) return
    this.heroPos.set(wx, 0, wz)
    this.heroVelY = 0
    this.grounded = true
    if (!this.world || !this.R) {
      this.pendingTeleport = { wx, wz }
      return
    }
    this.teleportHeroImmediate(wx, wz)
  }

  step(
    rawDt: number,
    desiredVelXZ: { vx: number; vz: number },
    walkableAtWorld: (wx: number, wz: number) => boolean,
  ) {
    const dt = Math.min(Math.max(0, rawDt), MAX_ACCUM)

    for (const p of this.pendulums) {
      const heroDist = Math.hypot(p.wx - this.heroPos.x, p.wz - this.heroPos.z)
      if (heroDist < 1.8 && Math.hypot(desiredVelXZ.vx, desiredVelXZ.vz) > 2.2) {
        p.velX += desiredVelXZ.vz * 0.012
        p.velZ -= desiredVelXZ.vx * 0.012
      }
      const gOverL = 9.81 / 1.85
      p.velX += (-gOverL * Math.sin(p.angleX) - 0.72 * p.velX) * dt
      p.velZ += (-gOverL * Math.sin(p.angleZ) - 0.72 * p.velZ) * dt
      p.angleX = THREE.MathUtils.clamp(p.angleX + p.velX * dt, -0.45, 0.45)
      p.angleZ = THREE.MathUtils.clamp(p.angleZ + p.velZ * dt, -0.45, 0.45)
      p.group.rotation.set(p.angleX, 0, p.angleZ)
    }

    if (!this.world || !this.R || !this.playerBody || !this.playerCollider) {
      const nx = this.heroPos.x + desiredVelXZ.vx * dt
      const nz = this.heroPos.z + desiredVelXZ.vz * dt
      if (walkableAtWorld(nx, nz)) {
        this.heroPos.x = nx
        this.heroPos.z = nz
      } else if (walkableAtWorld(nx, this.heroPos.z)) {
        this.heroPos.x = nx
      } else if (walkableAtWorld(this.heroPos.x, nz)) {
        this.heroPos.z = nz
      }
      return
    }

    this.accum += dt
    while (this.accum >= FIXED_DT) {
      this.accum -= FIXED_DT
      this.heroVelY -= 14.5 * FIXED_DT
      const dx = desiredVelXZ.vx * FIXED_DT
      const dy = this.heroVelY * FIXED_DT
      const dz = desiredVelXZ.vz * FIXED_DT
      const cur = this.playerBody.translation()

      if (this.controller) {
        this.controller.computeColliderMovement(
          this.playerCollider,
          { x: dx, y: dy, z: dz },
          this.R.QueryFilterFlags.EXCLUDE_SENSORS,
        )
        const m = this.controller.computedMovement()
        const nextY = Math.max(0.78, cur.y + m.y)
        if (nextY <= 0.79 && this.heroVelY <= 0) {
          this.heroVelY = 0
          this.grounded = true
        } else {
          this.grounded = this.controller.computedGrounded()
          if (this.grounded && this.heroVelY < 0) this.heroVelY = 0
        }
        this.playerBody.setNextKinematicTranslation({
          x: cur.x + m.x,
          y: nextY,
          z: cur.z + m.z,
        })
      } else {
        const nx = cur.x + dx
        const nz = cur.z + dz
        const fx = walkableAtWorld(nx, cur.z) ? nx : cur.x
        const fz = walkableAtWorld(fx, nz) ? nz : cur.z
        const fy = Math.max(0.78, cur.y + dy)
        if (fy <= 0.79) {
          this.heroVelY = 0
          this.grounded = true
        }
        this.playerBody.setNextKinematicTranslation({ x: fx, y: fy, z: fz })
      }

      this.world.step()
    }

    const p = this.playerBody.translation()
    this.heroPos.set(p.x, Math.max(0, p.y - 0.78), p.z)

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const item = this.debris[i]!
      item.ttl -= dt
      if (item.ttl <= 0) {
        this.debrisParent.remove(item.mesh)
        this.world.removeRigidBody(item.body)
        this.debris.splice(i, 1)
        continue
      }
      const tr = item.body.translation()
      const rot = item.body.rotation()
      item.mesh.position.set(tr.x, tr.y, tr.z)
      item.mesh.quaternion.set(rot.x, rot.y, rot.z, rot.w)
      if (item.ttl < 0.75) {
        const s = Math.max(0.05, item.ttl / 0.75)
        item.mesh.scale.setScalar(s)
      }
    }
  }

  updateOtsCamera(camera: THREE.PerspectiveCamera, rig: OtsCameraRigState, rawDt: number) {
    const dt = Math.min(0.05, Math.max(0.001, rawDt))
    rig.yaw += shortestAngleDelta(rig.yaw, rig.targetYaw) * (1 - Math.exp(-15 * dt))
    rig.pitch += (rig.targetPitch - rig.pitch) * (1 - Math.exp(-15 * dt))
    rig.zoom += (rig.targetZoom - rig.zoom) * (1 - Math.exp(-10 * dt))

    const z = THREE.MathUtils.clamp(rig.zoom, 0, 1)
    const desiredArm = THREE.MathUtils.lerp(OTS_ICONIC_CLOSE.armDist, OTS_TACTICAL_MID.armDist, z)
    const shoulderRight = THREE.MathUtils.lerp(OTS_ICONIC_CLOSE.shoulderRight, OTS_TACTICAL_MID.shoulderRight, z)
    const camHeight = THREE.MathUtils.lerp(OTS_ICONIC_CLOSE.camHeight, OTS_TACTICAL_MID.camHeight, z)
    const targetDist = THREE.MathUtils.lerp(OTS_ICONIC_CLOSE.targetDist, OTS_TACTICAL_MID.targetDist, z)
    const targetHeight = THREE.MathUtils.lerp(OTS_ICONIC_CLOSE.targetHeight, OTS_TACTICAL_MID.targetHeight, z)
    const fov = THREE.MathUtils.lerp(OTS_ICONIC_CLOSE.fov, OTS_TACTICAL_MID.fov, z)

    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }

    const fwdX = -Math.sin(rig.yaw)
    const fwdZ = -Math.cos(rig.yaw)
    const rgtX = Math.cos(rig.yaw)
    const rgtZ = -Math.sin(rig.yaw)

    const headOrigin = {
      x: this.heroPos.x,
      y: this.heroPos.y + camHeight,
      z: this.heroPos.z,
    }
    let safeShoulder = shoulderRight
    if (this.world && this.R) {
      const sideRay = new this.R.Ray(headOrigin, { x: rgtX, y: 0, z: rgtZ })
      const sideHit = this.world.castRay(
        sideRay,
        shoulderRight + 0.24,
        true,
        this.R.QueryFilterFlags.ONLY_FIXED,
      )
      if (sideHit) {
        const hitDist = (sideHit as { toi?: number; timeOfImpact?: number }).toi
          ?? (sideHit as { timeOfImpact?: number }).timeOfImpact
          ?? shoulderRight
        safeShoulder = Math.max(0.14, hitDist - 0.22)
      }
    }

    const pivotX = headOrigin.x + rgtX * safeShoulder
    const pivotY = headOrigin.y
    const pivotZ = headOrigin.z + rgtZ * safeShoulder

    const cosP = Math.cos(rig.pitch)
    const sinP = Math.sin(rig.pitch)
    const backX = -fwdX * cosP
    const backY = -sinP
    const backZ = -fwdZ * cosP

    let safeArm = desiredArm
    if (this.world && this.R) {
      const armRay = new this.R.Ray({ x: pivotX, y: pivotY, z: pivotZ }, { x: backX, y: backY, z: backZ })
      const hit = this.world.castRay(
        armRay,
        desiredArm + 0.24,
        true,
        this.R.QueryFilterFlags.ONLY_FIXED,
      )
      if (hit) {
        const hitDist = (hit as { toi?: number; timeOfImpact?: number }).toi
          ?? (hit as { timeOfImpact?: number }).timeOfImpact
          ?? desiredArm
        safeArm = THREE.MathUtils.clamp(hitDist - 0.22, 0.34, desiredArm)
      }
    }

    const rate = safeArm < rig.currentArm ? 22.0 : 4.6
    rig.currentArm += (safeArm - rig.currentArm) * (1 - Math.exp(-rate * dt))

    let shakeX = 0
    let shakeY = 0
    if (rig.shakeMag > 0.001) {
      shakeX = (Math.random() - 0.5) * 2 * rig.shakeMag
      shakeY = (Math.random() - 0.5) * 2 * rig.shakeMag
      rig.shakeMag *= Math.exp(-rig.shakeDecay * dt)
    } else {
      rig.shakeMag = 0
    }

    camera.position.set(
      pivotX + backX * rig.currentArm + shakeX,
      Math.max(0.35, pivotY + backY * rig.currentArm + shakeY),
      pivotZ + backZ * rig.currentArm,
    )

    camera.lookAt(
      this.heroPos.x + fwdX * targetDist + rgtX * safeShoulder,
      this.heroPos.y + targetHeight + sinP * targetDist * 0.42,
      this.heroPos.z + fwdZ * targetDist + rgtZ * safeShoulder,
    )
  }

  dispose() {
    this.disposed = true
    this.initToken++
    this.pendingChests.clear()
    this.pendingShatters.clear()
    this.pendingTeleport = null
    this.debrisParent.clear()
    this.shardGeo.dispose()
    this.coinGeo.dispose()
    this.gemGeo.dispose()
    this.dartGeo.dispose()
    this.woodShardMat.dispose()
    this.clayShardMat.dispose()
    this.coinMat.dispose()
    this.gemMat.dispose()
    this.dartMat.dispose()
    if (this.world) {
      if (this.controller) {
        this.world.removeCharacterController(this.controller)
        this.controller = null
      }
      this.world.free()
      this.world = null
    }
    this.R = null
    this.breakableColliders.clear()
    this.chestColliders.clear()
    this.debris.length = 0
    this.pendulums.length = 0
  }
}
