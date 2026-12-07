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
  if (!test.info().title.startsWith("welcome")) await page.getByRole("button", { name: "Start my log" }).click();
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
  await page.getByRole("button", { name: "Save a backup" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save without a password" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^doctor-visit-life-backup-\d{4}-\d{2}-\d{2}\.json$/);
});

test("a locked backup needs its password to restore", async ({ page }) => {
  await page.locator('nav [data-tab="more"]').click();
  await page.getByRole("button", { name: "Save a backup" }).click();
  await page.getByLabel("Password", { exact: true }).fill("secret pass");
  await page.getByLabel("The same password again").fill("secret pass");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save it locked" }).click()]);
  const file = await dl.path();
  const text = require("fs").readFileSync(file, "utf8");
  expect(text).toContain("victis-care-backup-locked");
  await page.locator("#f-import").setInputFiles(file);
  await page.getByLabel("Password", { exact: true }).fill("wrong one");
  await page.getByRole("button", { name: "Open and restore" }).click();
  await expect(page.getByText("That password doesn't open this backup.")).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill("secret pass");
  await page.getByRole("button", { name: "Open and restore" }).click();
  await expect(page.getByText("Restored.")).toBeVisible();
});

test("past visits keep what the doctor said", async ({ page }) => {
  await page.locator('nav [data-tab="visit"]').click();
  await page.getByRole("button", { name: "The visit is done" }).click();
  await page.getByLabel(/What the doctor said/).fill("Cut back on coffee");
  await page.getByRole("button", { name: "Mark the visit done" }).click();
  await expect(page.getByRole("heading", { name: "Past visits" })).toBeVisible();
  await expect(page.locator("details.past")).toContainText("Cut back on coffee");
  await expect(page.locator(".paper")).toContainText("Cut back on coffee");
});

test("welcome screen sets the text size and leads into the log", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Welcome to Doctor Visit Life" })).toBeVisible();
  await expect(page.locator("nav")).toBeHidden();
  await page.getByRole("button", { name: "Large text", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-size", "large");
  await page.getByRole("button", { name: "Start my log" }).click();
  await expect(page.getByText("Your log is empty.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Your log is empty.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-size", "large");
});

test("a deleted entry comes back with Undo", async ({ page }) => {
  await page.getByRole("button", { name: /Note/ }).first().click();
  await page.locator("#s-text").fill("Slept badly");
  await page.getByRole("button", { name: "Save" }).click();
  await page.locator(".entry", { hasText: "Slept badly" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(".entry", { hasText: "Slept badly" })).toHaveCount(0);
  await page.locator("#toast").getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".entry", { hasText: "Slept badly" })).toBeVisible();
});

test("help opens from each tab and the look can change", async ({ page }) => {
  for (const tab of ["log", "visit", "ice", "more"]) {
    await page.locator(`nav [data-tab="${tab}"]`).click();
    await page.locator(".help-link").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator("details.help[open]")).toHaveCount(1);
    await page.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bg).toBe("rgb(246, 248, 251)");
});

test("every button and field has a name a screen reader can read", async ({ page }) => {
  await page.getByRole("button", { name: /Symptom/ }).first().click();
  await page.locator("#s-name").fill("Cough");
  await page.getByRole("button", { name: "Save" }).click();
  for (const tab of ["log", "visit", "ice", "more"]) {
    await page.locator(`nav [data-tab="${tab}"]`).click();
    const unnamed = await page.evaluate(() => {
      const bad = [];
      document.querySelectorAll("button, input, textarea, select, a").forEach((el) => {
        if (el.offsetParent === null && el.type !== "file") return;
        if (el.type === "file") return;
        const name = (el.getAttribute("aria-label") || el.textContent || "").trim() ||
          (el.id && document.querySelector('label[for="' + el.id + '"]') ? "label" : "") ||
          (el.closest("label") ? "label" : "") || el.getAttribute("placeholder") || el.getAttribute("aria-labelledby") || "";
        if (!name) bad.push(el.outerHTML.slice(0, 120));
      });
      return bad;
    });
    expect(unnamed, tab).toEqual([]);
  }
});

test("Report a bug sends only on Send, and one written offline waits and goes when back online", async ({ page, context }) => {
  // The Victis bug intake is faked: nothing in this test reaches bugs.victis.systems.
  const posts = [];
  let intakeUp = true;
  await page.route("https://bugs.victis.systems/**", (route) => {
    if (!intakeUp) return route.abort("internetdisconnected");
    if (route.request().method() === "POST") posts.push({ url: route.request().url(), body: JSON.parse(route.request().postData()) });
    return route.fulfill({ status: 202, contentType: "application/json", body: '{"ok":true}', headers: { "Access-Control-Allow-Origin": "*" } });
  });
  const pending = () => page.evaluate(() => window.VictisReportBug.pendingCount());

  await page.locator('nav [data-tab="more"]').click();
  await page.locator('[data-act="report-bug"]').click();
  const box = page.getByRole("dialog", { name: "Report a bug" });
  await expect(box).toBeVisible();
  await expect(box.locator(".vrb-send")).toBeDisabled();
  await box.locator("#vrb-text").fill("Saved a made-up symptom and the Log list went blank.");
  await expect(box.locator(".vrb-what")).toContainText("Doctor Visit Life");
  await expect(box.locator(".vrb-what")).toContainText("1.2.1");
  expect(posts).toHaveLength(0); // nothing goes before Send
  await box.locator(".vrb-send").click();
  await expect(box.getByRole("status")).toContainText("it is sent");
  expect(posts).toHaveLength(1);
  expect(posts[0].url).toBe("https://bugs.victis.systems/report");
  expect(Object.keys(posts[0].body).sort()).toEqual(["android", "app", "description", "version"]);
  expect(posts[0].body).toMatchObject({ app: "victis-doctor-visit-life", version: "1.2.1", description: "Saved a made-up symptom and the Log list went blank." });
  expect(await pending()).toBe(0);
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(page.locator('[data-act="report-bug"]')).toBeVisible();

  // Offline: it waits on the phone.
  intakeUp = false;
  await context.setOffline(true);
  await page.locator('[data-act="report-bug"]').click();
  await box.locator("#vrb-text").fill("The printed summary is missing last week's questions.");
  await box.locator(".vrb-send").click();
  await expect(box.getByRole("status")).toContainText("offline");
  expect(await pending()).toBe(1);
  expect(posts).toHaveLength(1);
  // Android's Back closes the report screen first.
  expect(await page.evaluate(() => window.doctorVisitBack())).toBe(true);
  await expect(box).toHaveCount(0);
  await expect(page.locator('[data-act="report-bug"]')).toBeVisible();

  // Back online: it sends by itself.
  intakeUp = true;
  await context.setOffline(false);
  await expect.poll(pending, { timeout: 15_000 }).toBe(0);
  expect(posts).toHaveLength(2);
  expect(posts[1].body.description).toBe("The printed summary is missing last week's questions.");
});
