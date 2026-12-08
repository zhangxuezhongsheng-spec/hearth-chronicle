import type { InjectionKey, ShallowRef } from 'vue'
import type { BattleDioramaConfig, BattlePathNode, BattleTileHighlight } from './battleDiorama3D'
import type { AttackDieSpec } from '@/engine/combat'
import type { AttackDiceRollMeta, AttackDiceRollOutcome } from './tabletopAttackDice3D'

/** All coordinates use the unprojected 1600×1000 ground surface in CSS pixels. */
export interface StandeePlacement {
  /** Bottom-edge centre, not the card's centre. */
  x: number
  y: number
  width: number
  height: number
}
export interface StandeeHandle {
  element: HTMLElement
  update(placement: StandeePlacement): void
  /** 殘留物（屍體）立牌：讓整個立牌容器不吃滑鼠事件，點擊穿透到底下的格子 */
  setPassThrough?(value: boolean): void
  dispose(): void
}
export interface CombatProjection {
  surface: HTMLElement
  createStandee(kind: 'unit' | 'obstacle'): StandeeHandle
  /** Move a containing upright card along the ground plane; dx/dy are ground CSS pixels. */
  lunge(element: HTMLElement, dx: number, dy: number, duration: number, reach: number, pullBack: number): boolean
  /** Orbit the tactical camera around the board center (radians). */
  orbit(deltaYaw: number, deltaPitch: number): void
  resetOrbit(): void
  /** Zoom the tactical camera in/out (delta on zoom multiplier). */
  zoom?(delta: number): void
  /** Synchronize the 3D pop-up voxel battle diorama on the open tome pages. */
  syncBattleGrid?(config: BattleDioramaConfig | null): void
  /** Synchronize tactical tile highlights and top-surface hover reticle onto the 3D voxel caps. */
  syncBattleHighlights?(highlights: BattleTileHighlight[]): void
  /** Synchronize the 3D elevated movement preview path across voxel tops. */
  syncBattlePath?(cells: BattlePathNode[], danger: boolean): void
  /** Drop physical 3D attack dice onto the tabletop, wait for real settle, and return face-up values. */
  rollAttackDice?(specs: readonly AttackDieSpec[], meta: AttackDiceRollMeta): Promise<AttackDiceRollOutcome>
  /** Abort any active 3D attack dice drop cleanly. */
  cancelAttackDice?(): void
}
export const combatProjectionKey: InjectionKey<ShallowRef<CombatProjection | null>> = Symbol('combat-projection')
