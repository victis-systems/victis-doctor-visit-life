// Browser tests for the undo copy: "Delete everything" keeps a copy on this phone for 30 days, a delete of one entry
// deletes only that entry, and inside Victis Dev (where every app shares one storage) there's no "Delete everything"
// at all. Made-up notes only.
const { test, expect } = require("@playwright/test");

const KEY = "victis-doctor-visit-life";
const UNDO_KEY = KEY + ".undo";

async function addSymptom(page, name, sev) {
  await page.locator('nav [data-tab="log"]').click();
  await page.getByRole("button", { name: /Symptom/ }).first().click();
  await page.locator("#s-name").fill(name);
  await page.locator(`[data-sev="${sev}"]`).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".entry", { hasText: name + " · " + sev + "/10" })).toBeVisible();
}
async function addNote(page, text) {
  await page.locator('nav [data-tab="log"]').click();
  await page.getByRole("button", { name: /Note/ }).first().click();
  await page.locator("#s-text").fill(text);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".entry", { hasText: text })).toBeVisible();
}
async function fillIce(page, allergies) {
  await page.locator('nav [data-tab="ice"]').click();
  await page.locator('[data-act="ice-edit"]').click();
  await page.locator("#i-allergies").fill(allergies);
  await page.locator('[data-act="ice-save"]').click();
}

test.beforeEach(async ({ page, context, baseURL }) => {
  page.blocked = [];
  page.errors = [];
  page.dialogs = [];
  const origin = new URL(baseURL).origin;
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    page.blocked.push(url);
    return route.abort("blockedbyclient");
  });
  page.on("pageerror", (err) => page.errors.push(err.message));
  page.on("dialog", (d) => { page.dialogs.push(d.message()); d.accept(); });
  await page.goto("/index.html");
  await page.getByRole("button", { name: "Start my log" }).click();
});

test.afterEach(async ({ page }) => {
  expect(page.errors, "page errors").toEqual([]);
  expect(page.blocked, "requests to the internet").toEqual([]);
});

test("delete everything, then Undo brings it all back", async ({ page }) => {
  await addSymptom(page, "Example ache", 6);
  await addNote(page, "Made-up note for undo");
  await fillIce(page, "Example dust");
  await page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); d.settings.aiKey = "vk_test_key"; localStorage.setItem(k, JSON.stringify(d)); }, KEY);
  await page.reload();
  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="wipe"]').click();
  expect(page.dialogs[0]).toContain("kept on this phone for 30 days");
  expect(page.dialogs[0]).not.toContain("can't be undone");
  await expect(page.locator(".entry")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), UNDO_KEY)).not.toContain("vk_test_key");
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await page.locator('nav [data-tab="log"]').click();
  await expect(page.locator(".entry", { hasText: "Example ache · 6/10" })).toBeVisible();
  await expect(page.locator(".entry", { hasText: "Made-up note for undo" })).toBeVisible();
  await page.locator('nav [data-tab="ice"]').click();
  await expect(page.getByText("Example dust").first()).toBeVisible();
  // An AI key left from before 1.3.0 is dropped on load and never comes back.
  expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).not.toContain("vk_test_key");
});

test("after delete everything, More can bring it back later, or clear the undo copy", async ({ page }) => {
  await addNote(page, "Note to bring back");
  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="wipe"]').click();
  await page.reload();
  await page.locator('nav [data-tab="more"]').click();
  const card = page.locator("#undo-card");
  await expect(card).toContainText("Everything in the app");
  await card.getByRole("button", { name: "Bring it back" }).click();
  await page.locator('nav [data-tab="log"]').click();
  await expect(page.locator(".entry", { hasText: "Note to bring back" })).toBeVisible();

  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="wipe"]').click();
  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="undo-clear"]').click();
  await expect(page.locator("#undo-card")).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), UNDO_KEY)).toBeNull();
});

test("deleting one entry deletes only that entry", async ({ page }) => {
  await addSymptom(page, "Example ache", 3);
  await addSymptom(page, "Example ache", 5);
  await addNote(page, "Note that stays");
  await page.locator(".entry", { hasText: "Example ache · 3/10" }).click();
  await page.locator('[data-act="sheet-delete"]').click();
  await expect(page.locator(".entry", { hasText: "Example ache · 3/10" })).toHaveCount(0);
  await expect(page.locator(".entry", { hasText: "Example ache · 5/10" })).toBeVisible();
  await expect(page.locator(".entry", { hasText: "Note that stays" })).toBeVisible();
  await page.reload();
  await expect(page.locator(".entry", { hasText: "Example ache · 5/10" })).toBeVisible();
  await expect(page.locator(".entry", { hasText: "Note that stays" })).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), UNDO_KEY)).toBeNull();
});

test("inside Victis Dev there is no Delete everything, and the wipe action does nothing", async ({ page }) => {
  await addNote(page, "Kept inside Dev");
  await page.evaluate(() => { window.__victisDevTab = true; });
  await page.locator('nav [data-tab="more"]').click();
  await expect(page.locator('[data-act="wipe"]')).toHaveCount(0);
  await page.evaluate(() => { const b = document.createElement("button"); b.setAttribute("data-act", "wipe"); b.id = "fake-wipe"; document.getElementById("app").appendChild(b); });
  await page.locator("#fake-wipe").click();
  expect(page.dialogs).toEqual([]);
  await page.locator('nav [data-tab="log"]').click();
  await expect(page.locator(".entry", { hasText: "Kept inside Dev" })).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), UNDO_KEY)).toBeNull();
  await page.evaluate(() => { window.__victisDevTab = false; });
  await page.locator('nav [data-tab="more"]').click();
  await expect(page.locator('[data-act="wipe"]')).toHaveCount(1);
});

test("a backup never holds the undo copy", async ({ page }) => {
  await addNote(page, "Note that was deleted");
  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="wipe"]').click();
  await addNote(page, "Note written after");
  await page.locator('nav [data-tab="more"]').click();
  await expect(page.locator("#undo-card")).toBeVisible();
  await page.getByRole("button", { name: "Save a backup" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save without a password" }).click()]);
  const text = require("fs").readFileSync(await dl.path(), "utf8");
  expect(text).toContain("Note written after");
  expect(text).not.toContain("Note that was deleted");
  expect(text).not.toMatch(/undo/i);
});

test("restoring a backup over a log keeps an undo copy of what was there", async ({ page }) => {
  await addNote(page, "In the backup");
  await page.locator('nav [data-tab="more"]').click();
  await page.getByRole("button", { name: "Save a backup" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save without a password" }).click()]);
  const file = await dl.path();
  await addNote(page, "Written after the backup");
  await page.locator('nav [data-tab="more"]').click();
  await page.locator("#f-import").setInputFiles(file);
  await expect(page.getByText("Restored.")).toBeVisible();
  await expect(page.locator("#undo-card")).toContainText("before restoring a backup");
  await page.locator('nav [data-tab="log"]').click();
  await expect(page.locator(".entry", { hasText: "Written after the backup" })).toHaveCount(0);
  await page.locator('nav [data-tab="more"]').click();
  await page.locator("#undo-card").getByRole("button", { name: "Bring it back" }).click();
  await page.locator('nav [data-tab="log"]').click();
  await expect(page.locator(".entry", { hasText: "Written after the backup" })).toBeVisible();
});
