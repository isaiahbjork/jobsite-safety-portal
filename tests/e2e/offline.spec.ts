import { expect, test } from "@playwright/test";
import { sign, signInAs, swReady } from "./helpers";

test("offline: a near miss saves on the phone, then syncs once with no duplicate", async ({ page, context, browserName }) => {
  // Playwright's WebKit offline mode also fails requests the service worker would answer, which
  // real Safari doesn't do, so this runs on Chromium; the iPhone run covers forms and records.
  test.skip(browserName === "webkit", "WebKit offline emulation bypasses the service worker");
  await signInAs(page, "employee");
  await page.goto("forms/?cat=incident");
  await page.getByTestId("start-near-miss").click();
  await page.waitForURL(/forms\/fill/);
  await swReady(page);

  await context.setOffline(true);
  await page.getByLabel("Where on site").fill("Level 3 east stair");
  await page.getByRole("radio", { name: "Fall / dropped object" }).click();
  await page.getByLabel("Describe it").fill("Unsecured deck screws kicked off the slab edge.");
  await page.getByRole("radio", { name: "Serious injury" }).click();
  await page.getByTestId("sign-reporter").click();
  await sign(page);
  await page.getByTestId("submit-form").click();
  await page.waitForURL(/tab=mine/);

  const row = page.getByTestId("outbox-row").first();
  await expect(row).toContainText("Near Miss Report");
  await expect(row.locator("[data-sync-state]")).toHaveAttribute("data-sync-state", /saved|failed/);
  await expect(page.getByTestId("sync-indicator").first()).toHaveAttribute("data-online", "false");

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByTestId("outbox-row")).toHaveCount(0, { timeout: 30_000 });
  const sent = page.getByTestId("sent-row").filter({ hasText: "Near Miss Report" }).filter({ hasText: "Level 3" });
  await expect(page.getByTestId("sent-row").filter({ hasText: "Near Miss Report" }).first()).toBeVisible();
  // Exactly one record exists for this submission, even after reconnect retries.
  await page.reload();
  await expect(page.getByTestId("sent-row").filter({ hasText: /Near Miss Report/ }).filter({ hasText: /Fall/ })).toHaveCount(1);
  void sent;
});
