import { test, expect, attachScreenshot, contextTab, setViewport } from './fixtures'
import type { Page } from './fixtures'

/**
 * The layer view (the walkthrough, no longer a full-screen mode): the
 * verdict bar and its keys, judged counts in the navigator, and gathering
 * diff lines and threads for Ask AI from a layer's diff.
 */

const verdictBar = (page: Page) => page.getByTestId('layer-verdict-bar')
const layers = (page: Page) => page.getByTestId('layer-item')

async function openFirstLayer(window: Page): Promise<void> {
  await setViewport(window, 1600, 1000)
  await window.getByText('Add POST /carts/:id/apply-coupon').first().click()
  await window.getByTestId('layers-placeholder').getByRole('button', { name: 'Analyze PR' }).click()
  await expect(window.getByTestId('overview-status')).toHaveText('Ready', { timeout: 90_000 })
  await layers(window).first().click()
  await expect(verdictBar(window)).toBeVisible()
}

test('verdicts by key and by button, kept across views; the review stays around the layer', async ({
  window,
}, testInfo) => {
  await openFirstLayer(window)

  // The layer is one view of the review: header, navigator and context panel stay.
  await expect(window.getByTestId('review-header')).toContainText('Add POST /carts/:id/apply-coupon')
  await expect(window.getByTestId('review-navigator')).toBeVisible()
  await expect(window.getByTestId('context-panel')).toBeVisible()
  await expect(layers(window).nth(0)).toHaveAttribute('aria-current', 'step')
  await expect(window.getByTestId('walkthrough-judged')).toHaveText('0 of 3 layers judged')
  await attachScreenshot(window, testInfo, 'layer-view')

  // 1 = looks good on the layer on screen; J moves on; the button sets one too.
  await window.keyboard.press('1')
  await expect(layers(window).nth(0)).toHaveAttribute('data-verdict', 'good')
  await window.keyboard.press('j')
  await expect(window.getByTestId('layer-context')).toContainText('Layer 2 of 3')
  await verdictBar(window).getByRole('button', { name: /Question/ }).click()
  await expect(layers(window).nth(1)).toHaveAttribute('data-verdict', 'question')
  await expect(window.getByTestId('walkthrough-judged')).toHaveText('2 of 3 layers judged')
  // The same key again clears it.
  await window.keyboard.press('3')
  await expect(window.getByTestId('walkthrough-judged')).toHaveText('1 of 3 layers judged')

  // Typing in a field never judges a layer.
  await window.getByTestId('ask-layer').getByRole('textbox').fill('2')
  await expect(layers(window).nth(1)).not.toHaveAttribute('data-verdict', 'changes')

  // Another view and back: the verdicts are kept for the session.
  await window.locator('[data-testid="nav-item"][data-view="overview"]').click()
  await expect(layers(window).nth(0)).toHaveAttribute('data-verdict', 'good')
  await expect(window.getByTestId('layers-judged')).toHaveText('1 of 3 layers judged')
})

test('in a layer, lines and threads go to the chat draft and Ask AI shows them', async ({
  window,
}, testInfo) => {
  await openFirstLayer(window)

  // The coupon service layer: a note on line 18 (new side). Enter adds it and closes the input.
  const lineButton = window.getByRole('button', { name: 'Add line 18 to the AI chat' }).first()
  await lineButton.click()
  const input = window.getByRole('textbox', { name: 'Note for the AI about line 18' })
  await expect(input).toBeFocused()
  await input.fill('Why multiply by (1 - discountRate) here?')
  await input.press('Enter')
  await expect(window.getByTestId('line-chat-input')).toHaveCount(0)
  await expect(lineButton).toHaveAttribute('data-pending', 'true')

  // Esc closes the input without adding anything.
  await window.getByRole('button', { name: 'Add line 9 to the AI chat' }).first().click()
  await window.getByRole('textbox', { name: 'Note for the AI about line 9' }).press('Escape')
  await expect(window.getByTestId('line-chat-input')).toHaveCount(0)
  await expect(verdictBar(window)).toBeVisible()

  // The thread sparkle toggles: lit while the thread is in the draft.
  const thread = window.getByTestId('layer-view').locator('[data-thread-id="thread-482-1"]')
  await thread.getByRole('button', { name: 'Add this thread to the AI chat' }).click()
  const remove = thread.getByRole('button', { name: 'Remove this thread from the AI chat' })
  await expect(remove).toHaveAttribute('aria-pressed', 'true')
  await remove.click()
  await expect(
    thread.getByRole('button', { name: 'Add this thread to the AI chat' }),
  ).toHaveAttribute('aria-pressed', 'false')
  await thread.getByRole('button', { name: 'Add this thread to the AI chat' }).click()
  await attachScreenshot(window, testInfo, 'layer-chat-pending')

  // Ask AI is on screen with both chips, and offers the layer as the question's scope.
  const composer = window.getByTestId('chat-composer')
  await expect(contextTab(window, 'Ask AI')).toHaveAttribute('aria-selected', 'true')
  await expect(composer.getByTestId('chat-chip')).toHaveCount(2)
  await expect(composer.getByTestId('chat-chip').nth(0)).toContainText('coupon-service.ts:18')
  await expect(composer.getByTestId('chat-chip').nth(0)).toContainText('discountRate')
  await expect(composer.getByTestId('chat-chip').nth(1)).toContainText(
    'Thread · coupon-service.ts:16',
  )
  const scope = window.getByTestId('ask-scope')
  await expect(scope).toContainText('Layer 1 · Coupon validation service')
  await scope.getByRole('button', { name: 'Ask about this' }).click()
  await expect(
    window.getByRole('textbox', { name: 'Your question about this pull request' }),
  ).toHaveValue(/About layer 1, “Coupon validation service” \(src\/services\/coupon-service\.ts:3-7, 9-21\):/)
})
