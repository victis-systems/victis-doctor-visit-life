// Inter is the app's font, shipped inside the app (fonts/), so the phone's own font (Google's Roboto on Android) isn't
// used and no font is fetched from outside. Derek, 2026-12-07: "Bundle a non-Google font", then "Inter in all apps".
const { test, expect } = require("@playwright/test");

const startsWithInter = /^"?Inter"?\s*,/;

test.beforeEach(async ({ page, context, baseURL }) => {
  page.blocked = [];
  page.errors = [];
  page.requests = [];
  const origin = new URL(baseURL).origin;
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    page.blocked.push(url);
    return route.abort("blockedbyclient");
  });
  page.on("request", (r) => page.requests.push(r.url()));
  page.on("pageerror", (err) => page.errors.push(err.message));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text()); });
  await page.goto("/index.html");
  await page.getByRole("button", { name: "Start my log" }).click();
});

test.afterEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL).origin;
  const fonts = page.requests.filter((u) => /\.(woff2?|ttf|otf)(\?|$)/i.test(u));
  expect(fonts.length, "font files asked for").toBeGreaterThan(0);
  for (const u of fonts) expect(u).toMatch(new RegExp("^" + origin.replace(/[.]/g, "\\.") + "/fonts/Inter-[A-Za-z]+\\.woff2$"));
  expect(page.requests.filter((u) => !u.startsWith(origin + "/") && !/^(data|blob):/.test(u)), "requests off this computer").toEqual([]);
  expect(page.errors, "page errors").toEqual([]);
  expect(page.blocked, "requests to the internet").toEqual([]);
});

test("text is drawn in Inter, loaded from the app's own fonts/ folder", async ({ page }) => {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check("400 16px Inter"))).toBe(true);
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, "") === "Inter" && f.status === "loaded").map((f) => f.weight));
  expect(loaded).toContain("400");
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(startsWithInter);
  // The Report a bug sheet (the shared kit) is in Inter too.
  await page.evaluate(() => window.VictisReportBug.open());
  await expect(page.locator(".vrb")).toBeVisible();
  expect(await page.locator(".vrb").evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(startsWithInter);
  await page.keyboard.press("Escape");
  await expect(page.locator(".vrb")).toHaveCount(0);
});

test("the lock-screen picture is drawn once its Inter weights are loaded", async ({ page }) => {
  await page.locator('nav [data-tab="ice"]').click();
  await page.getByRole("button", { name: "Fill in the card" }).click();
  await page.locator("#i-name").fill("Pat Example");
  await page.locator("#i-allergies").fill("Penicillin");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#lock-preview")).toBeVisible();
  await page.waitForFunction(() => ["500", "600", "700"].every((w) => document.fonts.check(w + " 16px Inter")));
  const loaded = await page.evaluate(() => [...document.fonts].filter((f) => f.family.replace(/"/g, "") === "Inter" && f.status === "loaded").map((f) => f.weight));
  expect(loaded).toEqual(expect.arrayContaining(["500", "600", "700"]));
});
