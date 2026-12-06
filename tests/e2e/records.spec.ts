import { expect, test } from "@playwright/test";
import { footerFits, isPhone, sign, signInAs } from "./helpers";

test("records: calendar by project, filters, bulk ZIP", async ({ page }) => {
  await signInAs(page, "admin");
  await page.goto("records/");
  // The calendar folds above the list below 1536 px; open it.
  if ((page.viewportSize()?.width ?? 1440) < 1536) await page.getByRole("button", { name: /Pick a day/ }).click();
  await expect(page.getByTestId("calendar").filter({ visible: true })).toBeVisible();
  await page.keyboard.press("Escape"); // the popover closes; the 2xl calendar stays put
  const project = page.getByTestId("records-project");
  await project.selectOption((await project.locator("option", { hasText: "25-114" }).getAttribute("value"))!);
  const rows = isPhone(page) ? page.getByTestId("record-row") : page.getByTestId("records-table").locator("tbody tr");
  await expect(rows.first()).toBeVisible();

  await page.getByRole("checkbox", { name: "Select all shown" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 45_000 }), page.getByTestId("download-zip").click()]);
  expect(dl.suggestedFilename()).toMatch(/^halvard-records-.*\.zip$/);

  await page.getByTestId("records-filters").click();
  await page.waitForTimeout(500);
  await footerFits(page);
  await page.getByRole("dialog").getByRole("radio", { name: "Revised", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Show/ }).click();
});

test("revision: diff, history and forced re-signing", async ({ page }) => {
  await signInAs(page, "superintendent");
  await page.goto("forms/?tab=mine");
  // Find a submitted daily report and revise the work description.
  await page.getByTestId("sent-row").filter({ hasText: "Daily Report" }).first().click();
  await page.getByTestId("revise").filter({ visible: true }).click();
  await page.waitForURL(/forms\/fill/);
  const what = page.getByLabel("What got done today");
  await what.fill(`${await what.inputValue()} Corrected after walk-through.`);
  await page.getByTestId("submit-form").click();
  await page.waitForTimeout(500);
  await footerFits(page);
  await page.getByPlaceholder(/Corrected crew count/).fill("Added walk-through note");
  await expect(page.getByRole("dialog")).toContainText("What got done today");
  await page.getByTestId("confirm-revision").click();
  await page.waitForURL(/forms\/view/);
  await expect(page.getByText(/Version 2|Version \d/).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Added walk-through note")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Needs signatures").first()).toBeVisible();
  await expect(page.getByTestId("collect-signatures")).toBeVisible();

  // Re-sign: the voided slot is collected again and the record is complete.
  await page.getByTestId("collect-signatures").click();
  await page.getByTestId("sign-submitter").last().click();
  await sign(page);
  await page.getByTestId("send-signatures").click();
  await expect(page.getByText("Complete").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("collect-signatures")).toBeHidden();
});

test("records keep their filters after opening a record", async ({ page }) => {
  await signInAs(page, "admin");
  await page.goto("records/");
  const project = page.getByTestId("records-project");
  const v = (await project.locator("option", { hasText: "25-114" }).getAttribute("value"))!;
  await project.selectOption(v);
  await expect(page).toHaveURL(/project=/);
  const rows = isPhone(page) ? page.getByTestId("record-row") : page.getByTestId("records-table").locator("tbody tr");
  await rows.first().click();
  await page.waitForURL(/forms\/view/);
  await page.goBack();
  await expect(page.getByTestId("records-project")).toHaveValue(v);
});

test("someone else's revision waits on the person who filed it to re-sign", async ({ page }) => {
  await signInAs(page, "admin");
  await page.goto("records/?form=daily-report");
  const rows = isPhone(page) ? page.getByTestId("record-row") : page.getByTestId("records-table").locator("tbody tr");
  await rows.filter({ hasText: "Daily Report" }).first().click();
  await page.waitForURL(/forms\/view/);
  await page.getByTestId("revise").filter({ visible: true }).click();
  await page.waitForURL(/forms\/fill/);
  // The admin sees whose slot it is, and gets no way to sign it.
  const what = page.getByLabel("What got done today");
  await what.fill(`${await what.inputValue()} Checked by the office.`);
  await expect(page.getByTestId("waiting-on-submitter")).toBeVisible();
  await expect(page.getByTestId("sign-submitter")).toHaveCount(0);
  await page.getByTestId("submit-form").click();
  await page.getByPlaceholder(/Corrected crew count/).fill("Office check");
  await page.getByTestId("confirm-revision").click();
  await page.waitForURL(/forms\/view/);
  await expect(page.getByText("Needs signatures").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("waiting-on-submitter")).toBeVisible();
  await expect(page.getByTestId("collect-signatures")).toHaveCount(0);
});
