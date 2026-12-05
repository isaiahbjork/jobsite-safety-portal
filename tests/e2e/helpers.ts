import { expect, type Page } from "@playwright/test";

export async function signInAs(page: Page, role: string) {
  await page.goto("sign-in/");
  await page.getByTestId(`as-${role}`).click();
  await page.waitForURL(/\/home\/$/);
}

/** Draw a short zig-zag on the open signature pad and confirm. */
export async function sign(page: Page) {
  const pad = page.getByTestId("signature-pad");
  await expect(pad).toBeVisible();
  await page.waitForTimeout(600); // let the sheet finish sliding in
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.6);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (0.15 + i * 0.05), box.y + box.height * (i % 2 ? 0.35 : 0.65), { steps: 3 });
  await page.mouse.up();
  await page.getByTestId("confirm-signature").click();
  await expect(pad).toBeHidden();
}

export function isPhone(page: Page) {
  return (page.viewportSize()?.width ?? 1440) < 800;
}

/** Wait until the service worker controls the page, so offline navigation is served from cache. */
export async function swReady(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", r, { once: true }));
  });
}
