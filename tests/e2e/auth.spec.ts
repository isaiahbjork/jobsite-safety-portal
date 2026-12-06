import { expect, test } from "@playwright/test";
import { signInAs } from "./helpers";

test("sign in with email and password, then out", async ({ page }) => {
  await page.goto("sign-in/");
  await page.getByLabel("Email").fill("marcus.reyes@halvard.test");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "don’t match" })).toBeVisible();
  await page.getByLabel("Password").fill("hardhat");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /Marcus/ })).toBeVisible();
});

test("password reset sets a new password", async ({ page }) => {
  await page.goto("reset/");
  await page.getByRole("textbox").first().fill("luis.ortega@halvard.test");
  await page.getByRole("button", { name: /send reset link/i }).click();
  await page.getByTestId("reset-link").click();
  await page.waitForURL(/reset\/new/);
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill("new-secret-42");
  if ((await pw.count()) > 1) await pw.nth(1).fill("new-secret-42");
  await page.getByRole("button", { name: /password/i }).last().click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  await page.goto("sign-in/");
  await page.getByLabel("Email").fill("luis.ortega@halvard.test");
  await page.getByLabel("Password").fill("new-secret-42");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /Luis/ })).toBeVisible();
});

test("tiles follow roles", async ({ page, browser }) => {
  await signInAs(page, "employee");
  await expect(page.getByTestId("tile-forms")).toBeVisible();
  await expect(page.getByRole("link", { name: "Records" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /People/ })).toHaveCount(0);
  const admin = await (await browser.newContext({ viewport: page.viewportSize()! })).newPage();
  await signInAs(admin, "admin");
  await expect(admin.getByTestId("office-today")).toBeVisible();
  await expect(admin.getByRole("link", { name: "Records" }).first()).toBeVisible();
  await admin.context().close();
});

test("manifest scope and start_url sit under the base path", async ({ request }) => {
  const m = await (await request.get("manifest.webmanifest")).json();
  expect(m.scope).toBe("/jobsite-safety-portal/");
  expect(m.start_url).toBe("/jobsite-safety-portal/home/");
  expect(m.display).toBe("standalone");
});

test("drafts stay private to the person who started them on a shared phone", async ({ page }) => {
  await signInAs(page, "employee");
  await page.goto("forms/?cat=incident");
  await page.getByTestId("start-near-miss").click();
  await page.waitForURL(/forms\/fill/);
  const url = page.url();
  await page.getByLabel("Where on site").fill("Gate 2");
  await page.waitForTimeout(800);
  await page.goto("me/");
  await page.getByTestId("sign-out").click();
  await page.getByTestId("confirm-sign-out").click();
  await page.waitForURL(/sign-in/);
  await page.getByTestId("as-foreman").click();
  await page.waitForURL(/home/);
  await expect(page.getByText(/On this (phone|device)/)).toHaveCount(0);
  await page.goto(url);
  await expect(page.getByText(/This draft isn’t on this (phone|device)/)).toBeVisible();
});
