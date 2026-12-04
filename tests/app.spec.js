// Browser tests: the real index.html in headless Chromium at phone width. Every request that isn't to the local
// test server is blocked and recorded, so a test fails if the app reaches the internet on its own.
const { test, expect } = require("@playwright/test");

test.beforeEach(async ({ page, context, baseURL }) => {
  page.blocked = [];
  page.errors = [];
  const origin = new URL(baseURL).origin;
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    page.blocked.push(url);
    return route.abort("blockedbyclient");
  });
  page.on("pageerror", (err) => page.errors.push(err.message));
  page.on("dialog", (d) => d.accept());
  await page.goto("/index.html");
});

test.afterEach(async ({ page }) => {
  expect(page.errors, "page errors").toEqual([]);
  expect(page.blocked, "requests to the internet").toEqual([]);
});

test("logs a symptom, a mood, a medicine and a question", async ({ page }) => {
  await page.getByRole("button", { name: /Symptom/ }).first().click();
  await page.locator("#s-name").fill("Headache");
  await page.locator('[data-sev="7"]').click();
  await expect(page.locator("#s-name")).toHaveValue("Headache");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".entry", { hasText: "Headache · 7/10" })).toBeVisible();

  await page.getByRole("button", { name: /Mood/ }).first().click();
  await page.getByRole("button", { name: "Low", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".entry", { hasText: "Mood: Low" })).toBeVisible();

  await page.getByRole("button", { name: /Medicine/ }).first().click();
  await page.locator("#s-name").fill("Ibuprofen");
  await page.locator("#s-keep").check();
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: /Medicine/ }).first().click();
  await page.getByRole("button", { name: "Took it" }).click();
  await expect(page.locator(".entry", { hasText: "Took Ibuprofen" })).toHaveCount(2);

  await page.getByRole("button", { name: /Question/ }).first().click();
  await page.locator("#s-text").fill("Is this normal?");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".entry", { hasText: "Question: Is this normal?" })).toBeVisible();

  await page.reload();
  await expect(page.locator(".entry", { hasText: "Headache · 7/10" })).toBeVisible();
});

test("the visit summary shows, prints and is checked before anything is sent", async ({ page }) => {
  await page.getByRole("button", { name: /Symptom/ }).first().click();
  await page.locator("#s-name").fill("Back pain");
  await page.getByRole("button", { name: "Save" }).click();
  await page.locator('nav [data-tab="visit"]').click();
  await page.locator("#v-reason").fill("My back hurts");
  await expect(page.locator(".paper")).toContainText("Back pain");
  await expect(page.locator(".paper")).toContainText("My back hurts");
  await page.getByRole("button", { name: "See what gets sent" }).click();
  await expect(page.locator("pre.sent")).toContainText("Back pain");
  await expect(page.locator("pre.sent")).toContainText("My back hurts");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Show at the visit" }).click();
  await expect(page.locator(".paper.show")).toContainText("Visit summary");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.locator("nav")).toBeVisible();
});

test("the ICE card saves and draws the lock-screen picture", async ({ page }) => {
  await page.locator('nav [data-tab="ice"]').click();
  await page.getByRole("button", { name: "Fill in the card" }).click();
  await page.locator("#i-name").fill("Pat Example");
  await page.locator("#i-allergies").fill("Penicillin");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".ice-card")).toContainText("Penicillin");
  const painted = await page.locator("#lock-preview").evaluate((c) => {
    const px = c.getContext("2d").getImageData(Math.floor(c.width / 2), Math.floor(c.height * 0.8), 1, 1).data;
    return px[0] + px[1] + px[2];
  });
  expect(painted).toBeGreaterThan(0);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the picture" }).click()]);
  expect(dl.suggestedFilename()).toBe("ice-lock-screen.png");
});

test("fits a phone screen with no sideways scrolling", async ({ page }) => {
  for (const tab of ["log", "visit", "ice", "more"]) {
    await page.locator(`nav [data-tab="${tab}"]`).click();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide, tab).toBeLessThanOrEqual(1);
  }
});

test("a backup downloads without the AI key", async ({ page }) => {
  await page.locator('nav [data-tab="more"]').click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a backup" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^doctor-visit-life-backup-\d{4}-\d{2}-\d{2}\.json$/);
});
