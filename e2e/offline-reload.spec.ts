import { test, expect } from '@playwright/test'
import { installSessionCleanup, loginStudent } from './helpers'

installSessionCleanup()

test.use({ serviceWorkers: 'allow' })

/**
 * A page opened earlier must still open when the connection is gone: reloading while offline used to show
 * "PolyCheck is offline" even for pages the student had just used.
 */
test.describe('Offline reload', () => {
  test('a signed-in page that was opened before still loads after a reload with no connection', async ({
    page,
    context,
  }) => {
    await loginStudent(page)
    await page.goto('/student')
    await expect(page).toHaveURL(/\/student/, { timeout: 20_000 })

    // Wait for the service worker to take control of the page.
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 30_000 })
    // Visit once more under the worker's control so the page is stored.
    await page.reload()
    await page.waitForLoadState('networkidle')

    await context.setOffline(true)
    try {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(page.getByText('PolyCheck is offline')).toHaveCount(0)
      await expect(page.locator('body')).not.toContainText('This page isn’t available offline')
      await expect(page).toHaveURL(/\/student/)
    } finally {
      await context.setOffline(false)
    }
  })

  test('a page never opened on this device explains itself instead of failing', async ({ page, context }) => {
    await page.goto('/login')
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller, undefined, { timeout: 30_000 }).catch(
      () => undefined,
    )
    await page.reload()
    await context.setOffline(true)
    try {
      await page.goto('/student/never-opened-before', { waitUntil: 'domcontentloaded' }).catch(() => undefined)
      await expect(page.locator('body')).toContainText(/offline|can’t load without internet/i)
    } finally {
      await context.setOffline(false)
    }
  })
})
