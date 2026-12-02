import { describe, expect, it } from 'vitest'
import {
  clampContextWidth,
  clampNavigatorWidth,
  clampSidebarWidth,
  dockedSidebarWidth,
  DRAWER_WIDTH,
  drawerWidth,
  reviewColumnsAreDrawers,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_RAIL_WIDTH,
  sidebarFootprint,
} from './layout'

describe('docked sidebar width', () => {
  it("keeps the tier's default until the user drags", () => {
    expect(dockedSidebarWidth(null, 1600)).toBe(280)
    expect(dockedSidebarWidth(null, 1200)).toBe(240)
  })

  it('docks only the rail on the drawer tiers, whatever was dragged or folded', () => {
    expect(dockedSidebarWidth(400, 900)).toBe(0)
    expect(sidebarFootprint(400, true, 900)).toBe(SIDEBAR_RAIL_WIDTH)
    expect(sidebarFootprint(400, false, 900)).toBe(SIDEBAR_RAIL_WIDTH)
    expect(sidebarFootprint(null, false, 560)).toBe(SIDEBAR_RAIL_WIDTH)
  })

  it('clamps a dragged width between the minimum and 32% of the window (480px max)', () => {
    expect(clampSidebarWidth(100, 1600)).toBe(SIDEBAR_MIN_WIDTH)
    expect(clampSidebarWidth(900, 1600)).toBe(480)
    expect(clampSidebarWidth(900, 1100)).toBe(352)
    expect(clampSidebarWidth(333.6, 1600)).toBe(334)
  })

  it('shrinks with the window but keeps the preference for when it widens', () => {
    expect(dockedSidebarWidth(450, 1100)).toBe(352)
    expect(dockedSidebarWidth(450, 1800)).toBe(450)
  })

  it('takes the rail width when folded', () => {
    expect(sidebarFootprint(450, true, 1600)).toBe(SIDEBAR_RAIL_WIDTH)
    expect(sidebarFootprint(450, false, 1600)).toBe(450)
  })
})

describe('review columns', () => {
  it('dock on xl/lg and become drawers on md/sm', () => {
    expect(reviewColumnsAreDrawers('xl')).toBe(false)
    expect(reviewColumnsAreDrawers('lg')).toBe(false)
    expect(reviewColumnsAreDrawers('md')).toBe(true)
    expect(reviewColumnsAreDrawers('sm')).toBe(true)
  })
})

describe('clampContextWidth', () => {
  it('leaves the center its minimum next to everything docked on the left', () => {
    // 1600 * 40% = 640 beats 1600 - 296 (rail + navigator) - 420 = 884.
    expect(clampContextWidth(2000, 1600, SIDEBAR_RAIL_WIDTH + 240)).toBe(640)
    // A wide sidebar and navigator: 1600 - 480 - 360 - 420 = 340.
    expect(clampContextWidth(2000, 1600, 480 + 360)).toBe(340)
    expect(clampContextWidth(300, 1600, SIDEBAR_RAIL_WIDTH + 240)).toBe(300)
  })

  it('keeps the tier fraction and never goes under the 260px floor', () => {
    // 1100 (lg): 32% = 352 beats 1100 - 296 - 420 = 384.
    expect(clampContextWidth(2000, 1100, SIDEBAR_RAIL_WIDTH + 240)).toBe(352)
    expect(clampContextWidth(100, 1100, SIDEBAR_RAIL_WIDTH + 240)).toBe(260)
    expect(clampContextWidth(2000, 900, sidebarFootprint(null, false, 900) + 600)).toBe(260)
  })
})

describe('clampNavigatorWidth', () => {
  it('keeps a dragged navigator between 200 and 360px', () => {
    expect(clampNavigatorWidth(100)).toBe(200)
    expect(clampNavigatorWidth(250.4)).toBe(250)
    expect(clampNavigatorWidth(900)).toBe(360)
  })
})

describe('drawerWidth', () => {
  it('keeps the preferred width while the container has room', () => {
    expect(drawerWidth(DRAWER_WIDTH.sidebar, 900)).toBe(300)
  })

  it('never covers more than 85% of its container', () => {
    expect(drawerWidth(DRAWER_WIDTH.context, 400)).toBe(340)
    expect(drawerWidth(DRAWER_WIDTH.navigator, 280)).toBe(238)
  })

  it('uses the preferred width before the container is measured', () => {
    expect(drawerWidth(DRAWER_WIDTH.navigator, null)).toBe(280)
  })
})
