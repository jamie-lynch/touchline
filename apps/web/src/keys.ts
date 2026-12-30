import type { MouseEvent } from 'react'

/** Whether a key press belongs to a field or dialog rather than to the match. */
export const typing = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  t.closest('input:not([type=checkbox]), select, textarea, dialog') !== null

/**
 * For screens run by keyboard shortcut. A click on anything but a field must not take focus, or
 * the next Space or Enter would press it again. It also has to release a field that has focus,
 * or shortcuts would go on being typed into it.
 */
export function keepKeysFree(e: MouseEvent) {
  if (typing(e.target)) return
  e.preventDefault()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}
