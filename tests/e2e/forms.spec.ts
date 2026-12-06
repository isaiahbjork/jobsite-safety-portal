import { expect, test } from "@playwright/test";
import { sign, signInAs } from "./helpers";

test("toolbox talk: topic, crew, multi-signer signatures, autosave, submit, PDF", async ({ page }) => {
  await signInAs(page, "foreman");
  await page.goto("forms/");
  await page.getByTestId("start-toolbox-talk").click();
  await page.waitForURL(/forms\/fill/);

  // System context is captured and locked.
  const ctx = page.getByTestId("context-block");
  await expect(ctx).toContainText("Marcus Reyes");
  await expect(ctx).toContainText(/Location/);

  // Submitting empty points at what's missing.
  await page.getByTestId("submit-form").click();
  await expect(page.getByText("Required").or(page.getByText("Signature required")).first()).toBeVisible();

  await page.getByRole("button", { name: "Choose a topic" }).click();
  await page.getByRole("dialog").getByRole("button").nth(1).click();
  await page.getByLabel("Length of talk").fill("15");

  // A photo is compressed and kept on the phone (bytes, not a Blob, so Safari can store it).
  await page.getByTestId("file-photos").setInputFiles("tests/e2e/fixtures/site.jpg");
  await expect(page.getByText(/Compressed on this (phone|device)/)).toBeVisible();

  // Autosave survives a reload.
  await expect(page.getByTestId("autosave")).toContainText(/Saved on this (phone|device)/);
  await page.reload();
  await expect(page.getByLabel("Length of talk")).toHaveValue("15");

  await page.getByTestId("sign-presenter").click();
  await sign(page);
  // Keep two attendees, then pass the phone: the sheet moves to the next person by itself.
  const attendees = page.getByRole("list", { name: "Attendees" }).getByRole("checkbox");
  const n = await attendees.count();
  for (let i = n - 1; i >= 0; i--) {
    const box = attendees.nth(i);
    const name = (await box.textContent()) ?? "";
    if (/Marcus Reyes/.test(name)) continue;
    if ((await page.getByRole("list", { name: "Attendees" }).getByRole("checkbox", { checked: true }).count()) <= 3) break;
    if ((await box.getAttribute("aria-checked")) === "true") await box.click();
  }
  await page.getByTestId("sign-crew").click();
  for (let i = 0; i < 2; i++) {
    await expect(page.getByTestId("current-signer")).toBeVisible();
    await sign(page, false);
  }
  await expect(page.getByTestId("signature-pad")).toBeHidden();
  await expect(page.getByTestId("signature-row")).toHaveCount(3);

  await page.getByTestId("submit-form").click();
  await page.waitForURL(/tab=mine/);
  await expect(page.locator('[data-sync-state="synced"]').first().or(page.getByTestId("sent-row").first())).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("sent-row").first()).toContainText("Toolbox Talk", { timeout: 15_000 });

  await page.getByTestId("sent-row").first().click();
  await expect(page.getByText("Complete").first()).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-pdf").filter({ visible: true }).click()]);
  expect(dl.suggestedFilename()).toMatch(/_TT_.*\.pdf$/);
});
