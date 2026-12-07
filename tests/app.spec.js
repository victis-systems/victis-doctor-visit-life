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

test("Prepare my visit writes the report from the answers, one question per screen", async ({ page }) => {
  await page.getByRole("button", { name: /Symptom/ }).first().click();
  await page.locator("#s-name").fill("Back pain");
  await page.getByRole("button", { name: "Save" }).click();
  await page.locator('nav [data-tab="visit"]').click();
  await page.getByRole("button", { name: "Prepare my visit" }).click();
  await expect(page.locator("nav")).toBeHidden();
  await expect(page.getByRole("heading", { name: "What do you most want help with?" })).toBeVisible();
  await expect(page.locator("#prep-count")).toHaveText("Question 1 of 11");
  await page.getByLabel("I'm here about …").fill("my back, which hurts when I bend");
  await expect(page.locator("#prep-sentence")).toHaveText("I'm here about my back, which hurts when I bend.");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "When did it start?" })).toBeVisible();
  // Filled in from the log, and it can be changed.
  await expect(page.getByLabel("It started …")).toHaveValue(/the first day I logged it/);
  await page.getByLabel("It started …").fill("after I moved house");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByLabel("It happens …")).toHaveValue(/^on 1 of the 30 days from /);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("It started …")).toHaveValue("after I moved house");
  // Skipping the rest is fine: Next with nothing typed.
  for (let i = 0; i < 9; i++) await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "Your questions" })).toBeVisible();
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.locator("#s-text").fill("Should I see someone else about it?");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator(".entry", { hasText: "Should I see someone else about it?" })).toBeVisible();
  await page.getByRole("button", { name: "See my report" }).click();
  await expect(page.locator("nav")).toBeVisible();
  const paper = page.locator(".paper");
  await expect(paper).toContainText("In my words");
  await expect(paper).toContainText("I'm here about my back, which hurts when I bend. It started after I moved house.");
  await expect(paper).toContainText("Back pain");
  await expect(paper).toContainText("Should I see someone else about it?");
  await expect(paper).not.toContainText("undefined");
  // The same report shows full screen, and saves as a file.
  await page.getByRole("button", { name: "Show at the visit" }).click();
  await expect(page.locator(".paper.show")).toContainText("My visit report");
  await expect(page.locator(".paper.show")).toContainText("I'm here about my back");
  await page.getByRole("button", { name: "Done" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save the page as a file" }).click()]);
  const html = require("fs").readFileSync(await dl.path(), "utf8");
  expect(html).toContain("It started after I moved house.");
  // Answers are kept on the phone.
  await page.reload();
  await page.locator('nav [data-tab="visit"]').click();
  await expect(page.locator(".paper")).toContainText("It started after I moved house.");
});

test("medicines, missed doses and allergies come from the log and the ICE card", async ({ page }) => {
  await page.locator('nav [data-tab="ice"]').click();
  await page.getByRole("button", { name: "Fill in the card" }).click();
  await page.locator("#i-name").fill("Pat Example");
  await page.locator("#i-allergies").fill("Penicillin");
  await page.getByRole("button", { name: "Save" }).click();
  await page.locator('nav [data-tab="log"]').click();
  await page.getByRole("button", { name: /Medicine/ }).first().click();
  await page.locator("#s-name").fill("Testamine");
  await page.locator("#s-dose").fill("10 mg");
  await page.locator("#s-missed").check();
  await page.locator("#s-keep").check();
  await page.getByRole("button", { name: "Save" }).click();
  await page.locator('nav [data-tab="visit"]').click();
  await page.getByRole("button", { name: "Prepare my visit" }).click();
  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "Your medicines" })).toBeVisible();
  await expect(page.getByLabel("I take …")).toHaveValue("Testamine 10 mg");
  await expect(page.getByLabel("I missed …")).toHaveValue(/^Testamine 10 mg on /);
  await page.getByLabel("I missed …").fill("");
  await expect(page.locator("#prep-sentence")).toHaveText("I take Testamine 10 mg.");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Use what's in my log" }).click();
  await expect(page.getByLabel("I missed …")).toHaveValue(/^Testamine 10 mg on /);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByLabel("I'm allergic to …")).toHaveValue("Penicillin");
  await page.getByRole("button", { name: "Close" }).click();
  const paper = page.locator(".paper");
  await expect(paper).toContainText("I take Testamine 10 mg. I missed Testamine 10 mg on ");
  await expect(paper).toContainText("I'm allergic to Penicillin.");
  await expect(paper).toContainText("Pat Example");
  await page.locator('[data-visitbox="showName"]').uncheck();
  await expect(page.locator(".paper")).not.toContainText("Pat Example");
});

test("Android back steps back through the questions, then closes them", async ({ page }) => {
  await page.locator('nav [data-tab="visit"]').click();
  await page.getByRole("button", { name: "Prepare my visit" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.locator("#prep-count")).toHaveText("Question 3 of 11");
  expect(await page.evaluate(() => window.doctorVisitBack())).toBe(true);
  await expect(page.locator("#prep-count")).toHaveText("Question 2 of 11");
  await page.evaluate(() => window.doctorVisitBack());
  await page.evaluate(() => window.doctorVisitBack());
  await expect(page.locator("nav")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your next visit" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.doctorVisitBack());
  await expect(page.getByText("Write it down when it happens")).toBeVisible();
});

test("the app never calls fetch, XHR or a WebSocket", async ({ page }) => {
  await page.evaluate(() => {
    window.__net = [];
    const note = (what) => function () { window.__net.push(what); throw new Error("no network in this app"); };
    window.fetch = note("fetch");
    window.XMLHttpRequest = note("XMLHttpRequest");
    window.WebSocket = note("WebSocket");
    navigator.sendBeacon = note("sendBeacon");
  });
  await page.getByRole("button", { name: /Symptom/ }).first().click();
  await page.locator("#s-name").fill("Cough");
  await page.getByRole("button", { name: "Save" }).click();
  for (const tab of ["log", "visit", "ice", "more"]) await page.locator(`nav [data-tab="${tab}"]`).click();
  await page.locator('nav [data-tab="visit"]').click();
  await page.getByRole("button", { name: "Prepare my visit" }).click();
  for (let i = 0; i < 10; i++) await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "See my report" }).click();
  await page.getByRole("button", { name: "Show at the visit" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  expect(await page.evaluate(() => window.__net)).toEqual([]);
  await expect(page.locator("body")).not.toContainText(/AI block|AI write-up|Write it up with AI/);
});

test("old saved data from the AI version opens without errors", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("victis-doctor-visit-life", JSON.stringify({
    version: 1, people: [{ id: "me", name: "" }], activePerson: "me", meds: [], ice: {},
    entries: [{ id: "a1", personId: "me", kind: "symptom", name: "Rash", severity: 4, at: new Date().toISOString() }],
    visits: [{ id: "v1", personId: "me", date: "", doctor: "", reason: "An itchy rash", range: "30", ai: "Old text", aiAt: "", aiText: "", showAi: true, showName: true, done: false }],
    settings: { aiKey: "vk_made_up", balance: 500, welcomed: true },
  })));
  await page.reload();
  await page.locator('nav [data-tab="visit"]').click();
  await expect(page.locator(".paper")).toContainText("I'm here about an itchy rash.");
  await expect(page.locator(".paper")).not.toContainText("Old text");
  const saved = await page.evaluate(() => localStorage.getItem("victis-doctor-visit-life"));
  expect(saved).not.toContain("vk_made_up");
  await page.locator('nav [data-tab="more"]').click();
  await expect(page.getByRole("heading", { name: "Backup" })).toBeVisible();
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
  await page.locator('nav [data-tab="visit"]').click();
  await page.getByRole("button", { name: "Prepare my visit" }).click();
  for (let i = 0; i < 11; i++) {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(wide, "question " + (i + 1)).toBeLessThanOrEqual(1);
    if (i < 10) await page.getByRole("button", { name: "Next" }).click();
  }
});

test("a backup downloads with the visit answers in it", async ({ page }) => {
  await page.locator('nav [data-tab="visit"]').click();
  await page.getByRole("button", { name: "Prepare my visit" }).click();
  await page.getByLabel("I'm here about …").fill("a cough that won't go away");
  await page.getByRole("button", { name: "Close" }).click();
  await page.locator('nav [data-tab="more"]').click();
  await page.getByRole("button", { name: "Save a backup" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save without a password" }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^doctor-visit-life-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const text = require("fs").readFileSync(await dl.path(), "utf8");
  expect(JSON.parse(text).data.visits[0].form.concern).toBe("a cough that won't go away");
  expect(text).not.toContain("aiKey");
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
  await page.getByRole("button", { name: "Prepare my visit" }).click();
  await page.getByLabel("I'm here about …").fill("my knee");
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "The visit is done" }).click();
  await page.getByLabel(/What the doctor said/).fill("Cut back on coffee");
  await page.getByRole("button", { name: "Mark the visit done" }).click();
  await expect(page.getByRole("heading", { name: "Past visits" })).toBeVisible();
  await expect(page.locator("details.past")).toContainText("Cut back on coffee");
  await expect(page.locator("details.past")).toContainText("I'm here about my knee.");
  await expect(page.locator(".paper")).toContainText("Cut back on coffee");
  // The next visit starts with a fresh form.
  await expect(page.locator(".paper")).not.toContainText("my knee");
  await expect(page.getByRole("button", { name: "Prepare my visit" })).toBeVisible();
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
  for (const tab of ["log", "visit", "ice", "more", "prep"]) {
    if (tab === "prep") { await page.locator('nav [data-tab="visit"]').click(); await page.getByRole("button", { name: "Prepare my visit" }).click(); }
    else await page.locator(`nav [data-tab="${tab}"]`).click();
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
  await expect(box.locator(".vrb-what")).toContainText("1.3.1");
  expect(posts).toHaveLength(0); // nothing goes before Send
  await box.locator(".vrb-send").click();
  await expect(box.getByRole("status")).toContainText("it is sent");
  expect(posts).toHaveLength(1);
  expect(posts[0].url).toBe("https://bugs.victis.systems/report");
  expect(Object.keys(posts[0].body).sort()).toEqual(["android", "app", "description", "version"]);
  expect(posts[0].body).toMatchObject({ app: "victis-doctor-visit-life", version: "1.3.1", description: "Saved a made-up symptom and the Log list went blank." });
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

// "Created by Victis Systems": a plain link at the bottom of the first screen (the welcome, then Log). The phone's
// browser opens it (a new tab here); the app's own page stays put. The site is faked: nothing reaches victis.systems.
const madeBy = (page) => page.getByRole("link", { name: "Created by Victis Systems" });
async function expectMadeBy(page) {
  await expect(madeBy(page)).toHaveCount(1);
  await expect(madeBy(page)).toHaveAttribute("href", "https://victis.systems");
  await expect(madeBy(page)).toHaveAttribute("target", "_blank");
  expect((await madeBy(page).getAttribute("rel")).split(/\s+/)).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
  // Scrolled to the very bottom, nothing (the tab bar included) covers it.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await madeBy(page).evaluate((a) => {
    const r = a.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && a.contains(hit);
  })).toBe(true);
}

test("welcome screen ends with the Created by Victis Systems link", async ({ page }) => {
  await expectMadeBy(page);
});

test("Log ends with the Created by Victis Systems link, in every look and text size, and only on Log", async ({ page }) => {
  await expectMadeBy(page);
  for (const size of ["large", "xl"]) {
    await page.evaluate((s) => document.documentElement.setAttribute("data-size", s), size);
    await expectMadeBy(page);
  }
  for (const tab of ["visit", "ice", "more"]) {
    await page.locator(`nav [data-tab="${tab}"]`).click();
    await expect(madeBy(page)).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await page.locator('nav [data-tab="log"]').click();
  await expectMadeBy(page);
  const [fg, bg] = await madeBy(page).evaluate((a) => [getComputedStyle(a).color, getComputedStyle(document.body).backgroundColor]);
  expect(fg).not.toBe(bg);
});

test("tapping Created by Victis Systems opens victis.systems in a new tab and leaves the app where it was", async ({ page, context }) => {
  const asked = [];
  await context.route("https://victis.systems/**", (route) => {
    asked.push({ url: route.request().url(), referer: route.request().headers().referer || "" });
    return route.fulfill({ status: 200, contentType: "text/html", body: "<title>Victis Systems</title>" });
  });
  const appUrl = page.url();
  const [tab] = await Promise.all([context.waitForEvent("page"), madeBy(page).click()]);
  await tab.waitForLoadState();
  expect(tab.url()).toBe("https://victis.systems/");
  expect(page.url()).toBe(appUrl);
  expect(asked).toEqual([{ url: "https://victis.systems/", referer: "" }]);
  await expect(page.getByText("Your log is empty.")).toBeVisible();
});
