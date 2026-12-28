// Opt-in smoke test against an isolated, seeded gateway. Never send prompts or change live data.
import { strict as assert } from "node:assert";
import { chromium } from "playwright-core";
const { CAMPUS_TEST_ORIGIN, CAMPUS_TEST_USER, CAMPUS_TEST_PASSWORD, CHROME_BIN } = process.env;
assert.match(CAMPUS_TEST_ORIGIN || "", /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(CAMPUS_TEST_USER && CAMPUS_TEST_PASSWORD && CHROME_BIN);
const browser = await chromium.launch({ executablePath: CHROME_BIN });
const failures = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(60_000);
  page.on("pageerror", (e) => failures.push(e.message));
  await page.goto(CAMPUS_TEST_ORIGIN, { waitUntil: "domcontentloaded" });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await page.getByLabel("用户名").fill(CAMPUS_TEST_USER);
  await page.getByLabel("密码").fill(CAMPUS_TEST_PASSWORD);
  await click("登录");
  await page.locator(".address").waitFor();
  await page.locator(".scene-load").waitFor({ state: "detached" });
  await page.keyboard.press("f");
  await page.locator(".rows button").filter({ hasNotText: "实习生" }).first().click();
  await page.locator(".facts").waitFor();
  assert.equal((await page.locator(".facts dd").count()) >= 5, true);
  await click("验收清单");
  const screen = page.frameLocator("iframe");
  await screen.locator(".rz-task-panel").waitFor();
  await click("返回事务所");
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ["花园", "茶水间", "实习室", "仓库"]) {
    await click(name);
    await page.waitForFunction((text) => document.querySelector(".address span")?.textContent === text, name);
    const scene = await page.locator(".scene").boundingBox();
    const nav = await page.getByRole("navigation").boundingBox();
    assert.ok(scene && nav && scene.y + scene.height <= nav.y);
  }
  await click("仓库");
  await screen.locator(".rz-tree-row").first().waitFor();
  await click("返回事务所");
  await click("手册");
  await click("退出登录");
  await click("退出登录");
  await page.locator("[name=username]").waitFor();
  assert.deepEqual(failures, []);
  console.log("Browser smoke test passed");
} finally {
  await browser.close();
}
