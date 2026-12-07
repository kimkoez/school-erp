import { test as setup, expect } from "@playwright/test";

const PASSWORD = process.env.E2E_PASSWORD ?? "DevPassword123";
const USERS = ["admin@example.test", "fm@example.test", "cashier@example.test"];

for (const email of USERS) {
  setup(`login ${email}`, async ({ page }) => {
    await page.goto("/login");
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(PASSWORD);
    await page.getByRole("button", { name: "ဝင်မည်" }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    await expect(page.getByRole("button", { name: "ထွက်မည်" })).toBeVisible();
    await page.context().storageState({ path: `e2e/.auth/${email}.json` });
  });
}
