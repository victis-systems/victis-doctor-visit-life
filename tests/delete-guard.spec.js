// Browser tests for Delete protection (js/victis-delete-guard.js, the shared _kits/delete-guard kit): the optional
// delete PIN asked before anything is deleted, and Recently deleted, which keeps what's deleted for 30 days on this
// phone. Derek, 2026-12-08: "Add it to all apps". Made-up notes only.
const { test, expect } = require("@playwright/test");

const KEY = "victis-doctor-visit-life";
const TRASH = "victis-delete-guard.victis-doctor-visit-life.trash";

async function addNote(page, text) {
  await page.locator('nav [data-tab="log"]').click();
  await page.getByRole("button", { name: /Note/ }).first().click();
  await page.locator("#s-text").fill(text);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".entry", { hasText: text })).toBeVisible();
}
async function setPin(page, pin) {
  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="guard-settings"]').click();
  const s = page.locator('.vdg-back[data-vdg="settings"]');
  await s.getByRole("button", { name: "Set a PIN" }).click();
  const set = page.locator('.vdg-back[data-vdg="set-pin"]');
  await set.locator("input").nth(0).fill(pin);
  await set.locator("input").nth(1).fill(pin);
  await set.getByRole("button", { name: "Save the PIN" }).click();
  await expect(set).toHaveCount(0);
  await s.getByRole("button", { name: "Close" }).click();
}
const pinSheet = (page) => page.locator('.vdg-back[data-vdg="pin"]');
async function typePin(page, pin, button = "Delete") {
  await pinSheet(page).locator("input").fill(pin);
  await pinSheet(page).getByRole("button", { name: button }).click();
}
async function openTrash(page) {
  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="guard-trash"]').click();
  return page.locator('.vdg-back[data-vdg="trash"]');
}
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);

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

test("More has Delete protection; a wrong PIN deletes nothing, the right one deletes, and Recently deleted brings it back", async ({ page }) => {
  await addNote(page, "Example headache after lunch");
  await page.locator('nav [data-tab="more"]').click();
  await expect(page.locator("#guard-card")).toContainText("An optional PIN before anything is deleted, and Recently deleted keeps what you delete for 30 days, on this phone only.");
  await expect(page.locator("#guard-card")).toContainText("Delete PIN is off.");
  await setPin(page, "2580");
  await expect(page.locator("#guard-card")).toContainText("Delete PIN is on.");
  expect(await page.evaluate(() => localStorage.getItem("victis-delete-guard.victis-doctor-visit-life.pin"))).not.toContain("2580");

  await page.locator('nav [data-tab="log"]').click();
  await page.locator(".entry", { hasText: "Example headache after lunch" }).click();
  await page.locator('[data-act="sheet-delete"]').click();
  await expect(pinSheet(page)).toContainText("To delete this note, enter the delete PIN.");
  await typePin(page, "0000");
  await expect(pinSheet(page)).toContainText("That PIN isn't right.");
  await pinSheet(page).getByRole("button", { name: "Cancel" }).click();
  expect((await stored(page)).entries.length).toBe(1);
  expect(await page.evaluate((k) => localStorage.getItem(k), TRASH)).toBeNull();

  await page.locator('[data-act="sheet-delete"]').click();
  await typePin(page, "2580");
  await expect(page.locator(".entry", { hasText: "Example headache after lunch" })).toHaveCount(0);
  const trash = await openTrash(page);
  await expect(trash).toContainText("Note: Example headache after lunch (");
  await expect(trash).toContainText("Deleted today, kept until");
  await trash.getByRole("button", { name: /^Bring back Note: Example headache/ }).click();
  await expect(trash).toContainText("Brought back: Note: Example headache after lunch");
  await trash.getByRole("button", { name: "Close" }).click();
  await page.locator('nav [data-tab="log"]').click();
  await expect(page.locator(".entry", { hasText: "Example headache after lunch" })).toBeVisible();
});

test("Undo on a single delete still works, and leaves no stray copy in Recently deleted", async ({ page }) => {
  await addNote(page, "Undo me");
  await page.locator(".entry", { hasText: "Undo me" }).click();
  await page.locator('[data-act="sheet-delete"]').click();
  expect(JSON.parse(await page.evaluate((k) => localStorage.getItem(k), TRASH)).length).toBe(1);
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".entry", { hasText: "Undo me" })).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), TRASH)).toBeNull();
});

test("Delete everything asks the PIN after its own two questions, and Recently deleted brings it all back", async ({ page }) => {
  await addNote(page, "Whole log note");
  await page.locator('nav [data-tab="ice"]').click();
  await page.locator('[data-act="ice-edit"]').click();
  await page.locator("#i-allergies").fill("Example dust");
  await page.locator('[data-act="ice-save"]').click();
  await setPin(page, "8642");
  await page.locator('[data-act="wipe"]').click();
  expect(page.dialogs.length).toBe(2);
  await expect(pinSheet(page)).toContainText("To delete everything in Doctor Visit Life");
  await pinSheet(page).getByRole("button", { name: "Cancel" }).click();
  expect((await stored(page)).entries.length).toBe(1);
  await page.locator('[data-act="wipe"]').click();
  await typePin(page, "8642");
  await expect(page.locator(".entry")).toHaveCount(0);
  const trash = await openTrash(page);
  await trash.getByRole("button", { name: /^Bring back Everything in the app/ }).click();
  await expect(trash).toContainText("Brought back: Everything in the app");
  await trash.getByRole("button", { name: "Close" }).click();
  await page.locator('nav [data-tab="log"]').click();
  await expect(page.locator(".entry", { hasText: "Whole log note" })).toBeVisible();
  await page.locator('nav [data-tab="ice"]').click();
  await expect(page.getByText("Example dust").first()).toBeVisible();
});

test("restoring a backup over the log and clearing the undo copy ask the PIN too", async ({ page }) => {
  await addNote(page, "In the backup");
  await page.locator('nav [data-tab="more"]').click();
  await page.getByRole("button", { name: "Save a backup" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save without a password" }).click()]);
  const file = await dl.path();
  await addNote(page, "Written after the backup");
  await setPin(page, "1357");
  await page.locator("#f-import").setInputFiles(file);
  await expect(pinSheet(page)).toContainText("what's on this phone now (the backup replaces it)");
  await typePin(page, "1357", "Restore");
  await expect(page.getByText("Restored.")).toBeVisible();
  expect((await stored(page)).entries.map((x) => x.text)).toEqual(["In the backup"]);
  const trash = await openTrash(page);
  await trash.getByRole("button", { name: /^Bring back What was here before restoring a backup/ }).click();
  await expect(trash).toContainText("Brought back:");
  await trash.getByRole("button", { name: "Close" }).click();
  expect((await stored(page)).entries.map((x) => x.text).sort()).toEqual(["In the backup", "Written after the backup"]);
  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="undo-clear"]').click();
  await expect(pinSheet(page)).toContainText("To delete the undo copy");
  await typePin(page, "1357");
  await expect(page.locator("#undo-card")).toHaveCount(0);
});

test("when Recently deleted can't keep a copy (phone full), nothing is deleted", async ({ page }) => {
  await addNote(page, "Must not be lost");
  await page.locator(".entry", { hasText: "Must not be lost" }).click();
  await page.evaluate(() => {
    let i = 0, size = 1 << 20;
    while (size >= 256) { try { localStorage.setItem("junk" + i++, "x".repeat(size)); } catch (e) { size >>= 1; } }
  });
  await page.locator('[data-act="sheet-delete"]').click();
  await expect(page.locator("#toast")).toContainText("nothing was deleted");
  await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("junk")).forEach((k) => localStorage.removeItem(k)));
  expect((await stored(page)).entries.map((x) => x.text)).toEqual(["Must not be lost"]);
});

test("Back closes the PIN sheet first, and inside Victis Dev the row stays but Delete everything doesn't", async ({ page }) => {
  await addNote(page, "Back button note");
  await setPin(page, "2468");
  await page.locator('nav [data-tab="log"]').click();
  await page.locator(".entry", { hasText: "Back button note" }).click();
  await page.locator('[data-act="sheet-delete"]').click();
  await expect(pinSheet(page)).toBeVisible();
  expect(await page.evaluate(() => window.doctorVisitBack())).toBe(true);
  await expect(pinSheet(page)).toHaveCount(0);
  await expect(page.locator(".sheet")).toBeVisible();
  await page.evaluate(() => { window.__victisDevTab = true; });
  await page.locator('[data-act="close-sheet-btn"]').first().click();
  await page.locator('nav [data-tab="more"]').click();
  await expect(page.locator("#guard-card")).toBeVisible();
  await expect(page.locator('[data-act="wipe"]')).toHaveCount(0);
});
