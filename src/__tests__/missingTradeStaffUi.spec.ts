import { expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ShopPanel from '@/components/ShopPanel.vue'
import CartPanel from '@/components/items/CartPanel.vue'
import TavernPanel from '@/components/TavernPanel.vue'
import { enterLocation, standOn } from '@/engine/grid'
import { initializeWorldPopulation } from '@/engine/population'
import { prebuildTradeStaff } from '@/engine/trade'
import { newGame } from '@/engine/state'
import { useGame } from '@/stores/game'

it('舊檔缺少店員時禁用交易，購物車安全顯示原因', () => {
  setActivePinia(createPinia())
  const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 3, birthplace: 'rhineburg' })
  state.npcs = {}
  state.shops = {}
  const game = useGame()
  game.state = state
  const panel = mount(ShopPanel, { props: { type: 'smithy' } })
  expect(panel.text()).toContain('這間店目前沒有店員')
  const trade = panel.findAll('button').find((b) => b.text().includes('進入交易'))!
  expect(trade.attributes('disabled')).toBeDefined()
  const cart = mount(CartPanel, { props: { type: 'smithy', cart: { buy: {}, sell: {} } } })
  expect(cart.text()).toContain('這間店目前沒有店員')
  expect(Object.keys(state.npcs)).toHaveLength(0)
  cart.unmount()
  panel.unmount()
})

it('酒館缺人時禁用交易且不請求商店清單', () => {
  setActivePinia(createPinia())
  const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 3, birthplace: 'rhineburg' })
  enterLocation(state)
  standOn(state, 'tavern')
  state.npcs = {}
  state.shops = {}
  const game = useGame()
  game.state = state
  vi.spyOn(game, 'tavernCandidates').mockReturnValue([])
  vi.spyOn(game, 'flavorRoster').mockResolvedValue(undefined)
  const shop = vi.spyOn(game, 'shopState')
  const panel = mount(TavernPanel)
  const trade = panel.findAll('button').find((b) => b.text().includes('酒館的交易'))!
  expect(trade.attributes('disabled')).toBeDefined()
  expect(panel.text()).toContain('這間店目前沒有店員')
  expect(shop).not.toHaveBeenCalled()
  panel.unmount()
})

it('有店員時保留商店交易入口', () => {
  setActivePinia(createPinia())
  const state = newGame({ name: '測試', race: 'human', classId: 'fighter', seed: 3, birthplace: 'rhineburg' })
  initializeWorldPopulation(state)
  prebuildTradeStaff(state)
  const game = useGame()
  game.state = state
  const panel = mount(ShopPanel, { props: { type: 'smithy' } })
  const trade = panel.findAll('button').find((b) => b.text().includes('進入交易'))!
  expect(trade.attributes('disabled')).toBeUndefined()
  panel.unmount()
})
