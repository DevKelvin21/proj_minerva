import type { KeyboardEvent } from 'react'
import { rovingTarget } from '../../lib/roving-focus'

/**
 * Arrow keys in a navigator list: Up / Down move the focus between its
 * buttons (wrapping), Home / End jump to the ends; Enter and Space are the
 * buttons' own. Spread on the list container as `onKeyDown`.
 */
export function moveFocusInList(event: KeyboardEvent<HTMLElement>): void {
  if (event.altKey || event.metaKey || event.ctrlKey) return
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled])'),
  )
  const current = items.indexOf(document.activeElement as HTMLElement)
  if (current < 0) return
  const target = rovingTarget(event.key, current, items.length, 'vertical')
  if (target === null) return
  event.preventDefault()
  items[target].focus()
}
