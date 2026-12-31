import { strict as assert } from 'node:assert'

// Intercept before login. Exercise the first request and follow-ups without
// requiring credentials for an external model or sending it a transcript.
export async function mockSideChat(page) {
  const questions = []
  const marker = '侧聊试问' + Date.now()
  let leaked = false
  let resume
  const held = new Promise((resolve) => {
    resume = resolve
  })
  page.on('websocket', (socket) =>
    socket.on('framesent', ({ payload }) => {
      if (payload.toString().includes(marker)) leaked = true
    }),
  )
  await page.route('**/campus/profile', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), askEnabled: true } })
  })
  await page.route('**/campus/ask', async (route) => {
    const body = route.request().postDataJSON()
    questions.push(body.question)
    if (questions.length === 4) await held
    if (questions.length === 1) await route.fulfill({ status: 503 })
    else await route.fulfill({ json: { reply: '答复' + questions.length } })
  })

  const chat = page.locator('.sidechat')
  const button = (name) => chat.getByRole('button', { name, exact: true })
  const field = chat.getByLabel('侧聊问题')
  const draft = '暂不发送'
  return {
    async ask() {
      await field.fill(draft)
      assert.equal(questions.length, 0)
      await button('你在做什么？').click()
      await chat.getByRole('alert').waitFor()
      assert.equal(await field.inputValue(), draft)
      assert.deepEqual(questions, ['你在做什么？'])
      await button('重试').click()
      await chat.getByText('答复2').waitFor()
      assert.deepEqual(questions, ['你在做什么？', '你在做什么？'])
      await field.fill(marker + ' 前端/后端进度？ /private/notes')
      await field.press('Enter')
      await chat.getByText('答复3').waitFor()
      assert.ok(questions[2].includes('答复2') && questions[2].includes(marker))
      assert.ok(questions[2].includes('前端/后端进度？') && !questions[2].includes('private'))
      await field.fill(draft)
      const request = page.waitForRequest('**/campus/ask')
      await field.press('Enter')
      await request
      await button('取消').waitFor()
      await page.keyboard.press('Escape')
      await button('取消').waitFor({ state: 'hidden' })
      assert.equal(await field.inputValue(), draft)
      resume()
      await field.blur()
    },
    async verifyReturn() {
      assert.equal(await field.inputValue(), draft)
      assert.equal(await chat.getByText('答复3').count(), 1)
      assert.equal(leaked, false)
      assert.equal(questions.length, 4)
      assert.equal(await chat.getByText('答复4').count(), 0)
    },
  }
}
