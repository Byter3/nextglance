import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {chromium} from 'playwright'
import {createServer} from 'vite'
import {plannerFixture} from './fixtures.mjs'

const expected = ['Details', 'Schedule', 'Dependencies', 'Attachments', 'Comments']
const server = await createServer({
  configFile: fileURLToPath(new URL('../win/vite.config.ts', import.meta.url)),
  server: {host: '127.0.0.1', port: 0},
  logLevel: 'error',
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({channel: 'msedge'})
  for (const [width, height, theme, touch] of [[1440, 900, 'dark', false], [768, 1024, 'light', true], [360, 800, 'dark', true]]) {
    const page = await browser.newPage({viewport: {width, height}, hasTouch: touch, colorScheme: theme})
    try {
      const fixture = plannerFixture()
      fixture.workspace.appearance.mode = theme
      await page.addInitScript(state => {
        window.workspaceApi = {getState: async () => structuredClone(state)}
      }, fixture)
      await page.goto(server.resolvedUrls.local[0])
      const card = page.locator('.timeline-row-label[data-record-id="card-mine"]')
      await card.waitFor()
      const hideSidebar = page.getByRole('button', {name: 'Hide unscheduled sidebar'})
      if (width < 400 && await hideSidebar.isVisible()) await hideSidebar.click()
      await card.click()
      const tabs = page.getByRole('tablist', {name: 'Item information'})
      const selected = name => tabs.getByRole('tab', {name, exact: true, selected: true})
      await selected('Details').focus()
      await page.keyboard.press('Home')
      assert.deepEqual(await tabs.getByRole('tab').allTextContents(), expected)
      const paths = new Set()
      for (const [index, name] of expected.entries()) {
        if (index) await page.keyboard.press('ArrowRight')
        const tab = selected(name)
        const panel = page.getByRole('tabpanel', {name, exact: true})
        await panel.waitFor()
        const geometry = await tab.evaluate(button => {
          const icon = button.querySelector('svg')
          const rect = button.getBoundingClientRect()
          const bar = button.parentElement.getBoundingClientRect()
          return {
            focused: document.activeElement === button,
            visible: rect.left >= bar.left - 1 && rect.right <= bar.right + 1,
            tabStop: button.tabIndex,
            themed: getComputedStyle(icon).stroke === getComputedStyle(button).color,
            iconHeight: icon.getBoundingClientRect().height,
            outline: getComputedStyle(button).outlineStyle,
            iconHidden: icon.getAttribute('aria-hidden'),
            pointerHeight: rect.height,
            shape: icon.innerHTML,
          }
        })
        assert.ok(geometry.focused && geometry.visible && geometry.themed, JSON.stringify({width, name, geometry}))
        assert.equal(geometry.tabStop, 0)
        assert.equal(geometry.iconHidden, 'true')
        assert.ok(geometry.iconHeight > 0 && geometry.outline !== 'none', JSON.stringify({width, name, geometry}))
        if (touch) assert.ok(geometry.pointerHeight >= 44)
        paths.add(geometry.shape)
      }
      assert.equal(paths.size, expected.length)
      await page.keyboard.press('ArrowRight')
      await selected('Details').waitFor()
      await page.keyboard.press('End')
      await selected('Comments').waitFor()
      await page.keyboard.press('Home')
      await selected('Details').waitFor()
      await tabs.getByRole('tab', {name: 'Dependencies', exact: true}).click()
      await page.getByRole('tabpanel', {name: 'Dependencies', exact: true}).waitFor()
      console.log('Inspector tabs verified at %d px (%s, %s)', width, theme, touch ? 'touch' : 'mouse')
    } finally {
      await page.close()
    }
  }
} finally {
  await browser?.close()
  await server.close()
}
