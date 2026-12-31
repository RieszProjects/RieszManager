// Opt in only with an isolated gateway backed by an echo CLI. This sends a test message.
import { strict as assert } from 'node:assert'
import { chromium } from 'playwright-core'
import { mockSideChat } from './sidechat.mjs'
const { LAB_ORIGIN, LAB_USER, LAB_PASSWORD, LAB_SESSION, LAB_FILE, CHROME_BIN } = process.env
assert.match(LAB_ORIGIN || '', /^http:\/\/127\.0\.0\.1:\d+$/)
assert(LAB_SESSION && LAB_FILE && LAB_USER && LAB_PASSWORD && CHROME_BIN)
// The room title appears at the threshold. Keep walking until the folder prompt
// is actually painted (two rows of eight amber pixels between brown strokes).
async function approachCabinet(page) {
  await page.locator('canvas.world[aria-label$="仓库"]').waitFor()
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas.world')
    const { width, height } = canvas
    const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data
    const color = (i) => (rgba[4 * i] << 16) | (rgba[4 * i + 1] << 8) | rgba[4 * i + 2]
    const stripe = (i) => {
      if (color(i) !== 0x543c33 || color(i + 9) !== 0x543c33) return false
      for (let x = 1; x <= 8; x++) if (color(i + x) !== 0xf8c568) return false
      return true
    }
    for (let i = 0; i < width * (height - 1); i++) if (stripe(i) && stripe(i + width)) return true
    return false
  })
}
const browser = await chromium.launch({
  executablePath: CHROME_BIN,
  args: ['--disable-dev-shm-usage', '--no-sandbox'],
})
try {
  for (const narrow of [false, true]) {
    const page = await browser.newPage({
      viewport: narrow ? { width: 390, height: 844 } : { width: 1280, height: 788 },
      isMobile: narrow,
      hasTouch: narrow,
    })
    page.setDefaultTimeout(75000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true }).first()
    const bag = page.locator('.journal-bag')
    const arrive = (name) => page.locator(`canvas.world[aria-label$="${name}"]`).waitFor()
    const opened = page.locator('.reading:not(.stored)').locator('iframe').contentFrame()
    const sideChat = await mockSideChat(page)
    await page.goto(LAB_ORIGIN + '/')
    await page.getByLabel('用户名').fill(LAB_USER)
    await page.locator('input[name=password]').fill(LAB_PASSWORD)
    await button('刷卡入园').click()
    await page.locator('.journal-bag,.card').first().waitFor()
    if (await page.locator('.card').count()) await button('保存工牌').click()
    await bag.waitFor()
    const canvas = page.locator('canvas.world')
    const node = await canvas.elementHandle()
    const archive = page.locator('.stored iframe')
    await archive.contentFrame().locator('.rz-tree-row').first().waitFor({ state: 'attached' })
    assert.equal(await archive.isVisible(), false)
    const initial = await archive.elementHandle()
    // Cross the internal doorway. The journal cannot take this step on behalf of the player.
    if (narrow) {
      const client = await page.context().newCDPSession(page)
      for (const [type, x] of [
        ['touchStart', 150],
        ['touchMove', 120],
      ])
        await client.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x, y: 450 }] })
      await approachCabinet(page)
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await page.keyboard.down('a')
      await approachCabinet(page)
      await page.keyboard.up('a')
    }
    await page.keyboard.press('e')
    await opened.getByText(LAB_FILE, { exact: true }).first().click()
    assert.equal(await initial.evaluate((el) => el === document.querySelector('.reading:not(.stored) iframe')), true)
    await opened.locator('.rz-fileviewer-body').waitFor()
    await opened.locator('.rz-fileviewer-md').waitFor()
    assert.equal(page.url(), LAB_ORIGIN + '/')
    if (narrow) {
      // Closing the whole archive must keep the preview but remove its history entry.
      await button('收起').click()
      await bag.waitFor()
      await bag.tap()
      await page.locator('.jn-book').waitFor()
      await page.evaluate(() => history.back())
      await bag.waitFor()
      await page.locator('.nametag').filter({ hasText: '查阅文件' }).waitFor()
      await page.keyboard.press('e')
      await opened.locator('.rz-fileviewer-md').waitFor()
    }
    await opened.locator('.rz-fileviewer-md').click()
    if (narrow) await page.evaluate(() => history.back())
    else await page.keyboard.press('Escape')
    await opened.locator('.rz-fileviewer-md').waitFor({ state: 'hidden' })
    await opened.locator('.rz-tree-row').first().focus()
    await page.keyboard.press('Escape')
    await bag.waitFor()
    for (const area of ['实习室', '茶水间', '花园']) {
      await bag.click()
      await button(area).click()
      await arrive(area)
    }
    await bag.click()
    if (narrow) await button('通讯录').click()
    const location = await canvas.getAttribute('aria-label')
    const journal = await page.locator('.jn-book').elementHandle()
    await page.locator('.jn-person .jn-line').filter({ hasText: LAB_SESSION }).first().click()
    await page.locator('.id-facts').waitFor()
    assert.equal(await canvas.getAttribute('aria-label'), location)
    await button('关闭').click()
    await page.locator('.jn-book').waitFor()
    assert.equal(await journal.evaluate((el) => el === document.querySelector('.jn-book')), true)
    await button('步行去找' + LAB_SESSION).click()
    await page.locator('.id-facts').waitFor()
    assert.notEqual(await canvas.getAttribute('aria-label'), location)
    const card = await page.locator('.id-facts').elementHandle()
    await sideChat.ask()
    await button('查看屏幕').click()
    const text = '演练 ' + Date.now()
    await opened.locator('.rz-composer textarea').first().fill(text)
    await opened.locator('.rz-send').first().click()
    await opened
      .getByText('收到：' + text, { exact: false })
      .first()
      .waitFor()
    if (!narrow) {
      // Observe the same resize delivery as the renderer, before another animation frame can mask a clear.
      const resized = canvas.evaluate(
        (el) =>
          new Promise((resolve) => {
            const observer = new ResizeObserver(() => {
              if (el.clientWidth !== 390) return
              observer.disconnect()
              const pixels = el.getContext('2d').getImageData(0, 0, el.width, 20).data
              resolve(pixels.some((v, i) => i % 4 !== 3 && v > 0))
            })
            observer.observe(el)
          }),
      )
      await page.setViewportSize({ width: 390, height: 844 })
      assert.equal(await resized, true)
      await page.setViewportSize({ width: 1280, height: 788 })
      await opened.getByRole('button', { name: '展开侧栏' }).click()
      const other = opened.locator('.rz-session-row:not(.active) .rz-session-title:visible').first()
      const label = await other.innerText()
      await other.click()
      await opened.locator('.rz-chat-title-text').filter({ hasText: label }).first().waitFor()
      assert.equal(await page.locator('.reading:not(.stored) .folio header strong').count(), 0)
    }
    await opened.locator('.rz-composer textarea').first().focus()
    await page.keyboard.press('Escape')
    await page.locator('.id-facts').waitFor()
    assert.equal(await card.evaluate((el) => el === document.querySelector('.id-facts')), true)
    await sideChat.verifyReturn()
    await button('关闭').click()
    await bag.waitFor()
    assert.equal(await node.evaluate((el) => el === document.querySelector('.world')), true)
    const mini = button('展开园区总图')
    if (narrow) await mini.tap()
    else await page.keyboard.press('g')
    await button('直达中央庭院').click()
    await arrive('中央庭院')
    assert.equal(await node.evaluate((el) => el === document.querySelector('.world')), true)
    await page.reload()
    await mini.waitFor()
    await arrive('中央庭院')
    await mini.click()
    await page.getByRole('button', { name: /^直达 .+ 办公室$/ }).first().click()
    await arrive('办公室')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    assert.deepEqual(errors, [])
    await page.close()
    console.log(narrow ? '窄屏通过' : '桌面通过')
  }
} finally {
  await browser.close()
}
