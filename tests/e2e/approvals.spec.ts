import { expect, test, type Page } from "@playwright/test";
import { isPhone, sign, signInAs } from "./helpers";

/** Sign out and in as someone else on the same device (the in-browser backend keeps one company per browser). */
async function switchTo(page: Page, role: string) {
  await page.goto("me/");
  await page.getByTestId("sign-out").click();
  const confirm = page.getByTestId("confirm-sign-out");
  // The sheet only appears while something is still unsent; otherwise sign-out is immediate.
  await Promise.race([page.waitForURL(/sign-in/), confirm.click({ timeout: 4000 }).catch(() => undefined)]);
  await page.waitForURL(/sign-in/);
  await page.getByTestId(`as-${role}`).click();
  await page.waitForURL(/\/home\/$/);
}

test("approval: a foreman's JHA goes to the superintendent, who approves it from her own sign-in", async ({ page }) => {
  await signInAs(page, "foreman");
  await page.getByTestId("quick-jha").click();
  await page.waitForURL(/forms\/fill/);

  await page.getByRole("textbox", { name: "Task", exact: true }).fill("Hang drywall on soffits from scaffold");
  await page.getByRole("group", { name: "PPE required" }).getByRole("button", { name: "Hard hat" }).click();
  // Keep Marcus and one crew member on the task.
  const crew = page.getByRole("list", { name: "Crew on this task" }).getByRole("checkbox");
  for (let i = (await crew.count()) - 1; i >= 0; i--) {
    const box = crew.nth(i);
    const name = (await box.textContent()) ?? "";
    if (/Marcus Reyes|Ben Ochoa/.test(name)) continue;
    if ((await box.getAttribute("aria-checked")) === "true") await box.click();
  }
  await page.getByRole("textbox", { name: /^Step\b/ }).fill("Set up rolling scaffold");
  await page.getByRole("textbox", { name: /^Hazards/ }).fill("Falls from the platform; tipping on an uneven slab");
  await page.getByRole("textbox", { name: /^Controls/ }).fill("Guardrails on all sides, casters locked, slab checked for level before use");
  await page.getByRole("group", { name: "Risk" }).getByRole("radio", { name: "High" }).click();

  // The approval is a request: no way for the foreman to sign it, and it names the approvers.
  await expect(page.getByTestId("approval-request-supervisor")).toContainText("Dana Whitfield or Tom Brennan");
  await expect(page.getByTestId("sign-supervisor")).toHaveCount(0);

  await page.getByTestId("sign-preparer").click();
  await sign(page);
  await page.getByTestId("sign-crew").click();
  await expect(page.getByTestId("current-signer")).toContainText("Ben Ochoa");
  await sign(page);
  await page.getByTestId("submit-form").click();
  await page.waitForURL(/tab=mine/);
  await expect(page.getByTestId("sent-row").first()).toContainText("Job Hazard Analysis", { timeout: 15_000 });
  await page.getByTestId("sent-row").first().click();
  await expect(page.getByText("Awaiting approval").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("waiting-on-approver")).toContainText("Dana Whitfield or Tom Brennan");
  // Phones show the steps as stacked rows: nothing runs off the side of the screen.
  if (isPhone(page)) expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await switchTo(page, "superintendent");
  const pending = page.getByTestId("needs-approval");
  await expect(pending).toContainText("Job Hazard Analysis");
  await pending.getByRole("link").first().click(); // newest first: the one just filed
  await page.waitForURL(/forms\/view/);
  await expect(page.getByTestId("your-approval")).toContainText("Your approval is needed");
  // Approve sits at the top of the record (the right rail on a desk) and is one sheet: sign, and it's sent.
  const approve = page.getByTestId("approve").filter({ visible: true });
  await expect(approve).toBeInViewport();
  await approve.click();
  await expect(page.getByRole("dialog")).toContainText("Signing as Dana Whitfield");
  await sign(page);
  await expect(page.getByText("Complete").first()).toBeVisible({ timeout: 20_000 });
  // An approval is a signature on version 1, not a new version.
  await expect(page.getByTestId("history-signature").first()).toContainText("Approved");
  await expect(page.getByTestId("history-signature").first()).toContainText("Dana Whitfield");
  await expect(page.getByText(/^Version 1$/).first()).toBeVisible();
  await expect(page.getByText(/^Version 2$/)).toHaveCount(0);
});

test("a visitor can't sign the crew review under a name on the roster", async ({ page }) => {
  await signInAs(page, "foreman");
  await page.getByTestId("quick-jha").click();
  await page.waitForURL(/forms\/fill/);
  // Leave only Marcus on the crew, so the crew review is a visitor sign-in.
  const crew = page.getByRole("list", { name: "Crew on this task" }).getByRole("checkbox");
  for (let i = (await crew.count()) - 1; i >= 0; i--) {
    const box = crew.nth(i);
    if (/Marcus Reyes/.test((await box.textContent()) ?? "")) continue;
    if ((await box.getAttribute("aria-checked")) === "true") await box.click();
  }
  await page.getByTestId("sign-crew").click();
  await page.getByRole("textbox", { name: "Signer name" }).fill("dana  whitfield");
  await expect(page.getByTestId("visitor-clash")).toContainText("Dana Whitfield is on the company roster");
  await expect(page.getByTestId("confirm-signature")).toBeDisabled();
  await page.getByRole("textbox", { name: "Signer name" }).fill("Ray Ellison");
  await expect(page.getByTestId("visitor-clash")).toHaveCount(0);
});

test("the person assigned reaches every action of theirs from home, overdue first", async ({ page }) => {
  await signInAs(page, "foreman");
  const assigned = page.getByTestId("assigned-to-you");
  await expect(assigned).toBeVisible();
  await assigned.getByTestId("assigned-to-you-all").click();
  await page.waitForURL(/\/actions\/$/);
  const open = page.getByTestId("my-open-actions").getByTestId("action-row");
  await expect(open.first()).toBeVisible();
  const total = await open.count();
  await expect(page.getByTestId("my-open-actions").locator("h2")).toContainText(String(total));
});

test("corrective action: closed with a note and an after photo, without touching the inspection", async ({ page }) => {
  await signInAs(page, "admin");
  await page.goto("records/?view=actions");
  await expect(page.getByTestId("actions-heading")).toContainText("Open actions");
  const first = isPhone(page) ? page.getByTestId("action-row").first() : page.getByTestId("action-tr").first();
  await first.click();
  const sheet = page.getByTestId("action-sheet");
  await expect(sheet).toBeVisible();
  const issue = (await sheet.locator("h3").textContent()) ?? "";

  // Open the inspection it came from and note its version and status.
  await sheet.getByRole("link", { name: "Open" }).click();
  await page.waitForURL(/forms\/view/);
  const recordUrl = page.url();
  const version = (await page.getByText(/^Version \d+$/).first().textContent()) ?? "";
  await expect(page.getByTestId("record-actions")).toBeVisible();
  await page.getByTestId("record-actions").getByTestId("action-row").filter({ hasText: issue.slice(0, 30) }).click();

  await page.getByTestId("close-note").fill("Fixed and walked with the foreman. Area clear.");
  await page.getByTestId("close-photo").setInputFiles("tests/e2e/fixtures/site.jpg");
  await expect(page.getByRole("dialog").getByText(/Compressed on this/)).toBeVisible();
  await page.getByTestId("close-action").click();
  await expect(page.getByTestId("action-sheet")).toBeHidden();

  // Once it syncs, the action reads as closed, with who and when, and the inspection is the same version.
  await page.goto(recordUrl);
  await expect(page.getByText(version).first()).toBeVisible({ timeout: 20_000 });
  const row = page.getByTestId("record-actions").getByTestId("action-row").filter({ hasText: issue.slice(0, 30) });
  await expect(row).toContainText(/closed/, { timeout: 20_000 });
  await row.click();
  await expect(page.getByTestId("action-sheet")).toContainText("Morgan Ellis");
  await expect(page.getByTestId("action-sheet")).toContainText("Fixed and walked with the foreman");
  await expect(page.getByTestId("action-sheet").getByText("After", { exact: true })).toBeVisible();
});

test("records: search covers every month and says why a row matched; the calendar opens under Pick a day", async ({ page }) => {
  await signInAs(page, "admin");
  await page.goto("records/");
  await page.getByTestId("records-search").fill("guardrail");
  await expect(page.getByTestId("list-count")).not.toHaveText("", { timeout: 10_000 });
  await expect(page.getByTestId("search-facets")).toBeVisible();
  await expect(page.getByTestId("match-snippet").filter({ visible: true }).first()).toContainText(/guardrail/i);
  // The filter sheet's count is the list's count.
  await page.getByTestId("records-filters").click();
  const shown = (await page.getByTestId("list-count").textContent())?.trim();
  await expect(page.getByTestId("filters-show")).toContainText(`Show ${shown} `);
  await page.getByTestId("filters-show").click();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByTestId("records-search")).toHaveValue("");

  if ((page.viewportSize()?.width ?? 1440) < 1536) {
    await page.getByRole("button", { name: "Pick a day" }).click();
    const cal = page.getByRole("dialog", { name: "Pick a day" });
    await expect(cal.getByTestId("calendar")).toBeVisible();
    await cal.getByRole("button", { name: /: [1-9]\d* records?$/ }).first().click();
    await expect(cal).toBeHidden();
    await expect(page.locator("#list-h")).not.toContainText("December 2026");
  }
});

test("a PM's office home counts only the jobs he runs", async ({ page }) => {
  await signInAs(page, "project_manager");
  const stat = page.getByTestId("office-today").locator(".tnum").first();
  await expect(stat).toHaveText(/^\d+\/2$/);
});
