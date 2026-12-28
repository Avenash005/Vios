import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import { chromium } from "playwright-core";

const site = process.env.TEST_WEB_URL || "http://localhost:3000";
const options = {
  channel: "chrome",
  headless: true,
  ...(process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : {}),
};

test("public feed, filters, carousel, navigation, and small-screen layout", async () => {
  const browser = await chromium.launch(options);
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 960 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(site);
    assert.equal((await page.request.get(site + "/api/health")).ok(), true);
    await page
      .getByRole("heading", { name: "Opportunity feed", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Show feature 2" }).click();
    await page
      .locator(".hero")
      .getByRole("heading", { name: "MLH Hackathon Season" })
      .waitFor();
    await page
      .getByRole("button", { name: "Explore opportunity", exact: true })
      .click();
    assert.match(
      await page
        .getByRole("dialog")
        .getByRole("link", { name: "Visit official page" })
        .getAttribute("href"),
      /^https:\/\/mlh\.io/,
    );
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByLabel("Opportunity type").selectOption("Certification");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Show \d+ opportunities/ }).click();
    assert.equal(await page.locator(".opportunity").count(), 2);
    await page.getByRole("button", { name: "Clear filters" }).click();
    await page.getByLabel("Search opportunities").fill("Azure");
    assert.equal(await page.locator(".opportunity").count(), 1);
    await page
      .getByRole("button", {
        name: "Bookmark Azure Fundamentals Certification",
        exact: true,
      })
      .click();
    await page.getByRole("button", { name: "Continue with Google" }).waitFor();
    await page.keyboard.press("Escape");
    await page
      .getByRole("button", { name: "Community hubs", exact: true })
      .click();
    assert.ok(
      await page
        .getByRole("link", { name: "Join WhatsApp" })
        .getAttribute("href"),
    );
    await page.getByRole("link", { name: "Join Discord" }).waitFor();
    await page
      .getByRole("button", { name: "Open source", exact: true })
      .click();
    assert.equal(
      await page.getByRole("link", { name: "Good first issues" }).count(),
      3,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page
      .getByRole("button", { name: "Opportunity feed", exact: true })
      .click();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("member submission, moderator approval, notification, follow and bookmark", async () => {
  const fixture = spawn(
    process.env.PYTHON || "python",
    ["-m", "tests.browser_fixture"],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  let browser;
  try {
    const line = createInterface({ input: fixture.stdout });
    const [first] = await Promise.race([
      once(line, "line"),
      once(fixture, "exit").then(() => {
        throw Error("Test API exited before startup");
      }),
    ]);
    const { port, member, reviewer } = JSON.parse(first);
    const api = "http://127.0.0.1:" + port;
    browser = await chromium.launch(options);
    async function session(token) {
      const context = await browser.newContext();
      await context.addCookies([
        {
          name: "sb_session",
          value: token,
          url: site,
          httpOnly: true,
          sameSite: "Lax",
        },
      ]);
      await context.route("**/api/**", async (route) => {
        const request = route.request();
        const response = await context.request.fetch(
          api + new URL(request.url()).pathname + new URL(request.url()).search,
          {
            method: request.method(),
            headers: await request.allHeaders(),
            data: request.postData() ?? undefined,
          },
        );
        await route.fulfill({ response });
      });
      const page = await context.newPage();
      await page.goto(site);
      return page;
    }
    const page = await session(member);
    await page
      .getByRole("button", { name: "member", exact: false })
      .first()
      .waitFor();
    await page
      .getByRole("button", { name: "Follow Google", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Unfollow Google", exact: true })
      .waitFor();
    await page
      .getByRole("button", {
        name: "Bookmark Software Engineering Internship",
        exact: true,
      })
      .click();
    await page
      .getByRole("button", {
        name: "Remove bookmark for Software Engineering Internship",
        exact: true,
      })
      .waitFor();
    await page.getByRole("button", { name: "Bookmarks", exact: true }).click();
    assert.equal(await page.locator(".opportunity").count(), 1);
    await page
      .getByRole("button", { name: "Submit opportunity", exact: true })
      .click();
    const form = page.getByRole("dialog");
    await form
      .getByLabel("Title", { exact: true })
      .fill("Browser test internship");
    await form
      .getByLabel("Description")
      .fill("A community opportunity for the browser test.");
    await form.getByLabel("Location").fill("Remote");
    await form
      .getByLabel("Official application link")
      .fill("https://example.org/apply");
    await form.getByRole("button", { name: "Submit for review" }).click();
    await page.getByText("Submitted for moderator review.").waitFor();
    const mod = await session(reviewer);
    await mod.getByRole("button", { name: "Moderation", exact: true }).click();
    await mod.getByRole("button", { name: "Approve", exact: true }).click();
    await mod.getByText("The moderation queue is empty.").waitFor();
    await page
      .getByRole("button", { name: "Notifications", exact: true })
      .click();
    await page.getByText(/Your submission .* was approved/).waitFor();
    await page.locator(".notice.unread").first().waitFor();
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await page.locator(".notice.unread").first().waitFor({ state: "hidden" });
    await page
      .getByRole("button", { name: "Opportunity feed", exact: true })
      .click();
    await page.getByLabel("Search opportunities").fill("Browser test");
    await page
      .getByRole("button", { name: "Browser test internship", exact: true })
      .waitFor();
  } finally {
    if (browser) await browser.close();
    fixture.kill();
  }
});
