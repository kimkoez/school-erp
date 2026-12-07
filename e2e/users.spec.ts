import { test, expect } from "@playwright/test";
import fs from "node:fs";

test("super admin adds a cashier; the cashier must set a new password at first login", async ({ browser, page }) => {
  await page.context().addCookies(JSON.parse(fs.readFileSync("e2e/.auth/admin@example.test.json", "utf8")).cookies);
  const email = `cashier${Date.now()}@example.test`;
  await page.goto("/settings/users");
  await page.getByRole("link", { name: "ဝန်ထမ်းအသစ်ထည့်မည်" }).click();
  await page.locator('input[name="name"]').fill("ငွေကိုင် စမ်းသပ်");
  await page.locator('input[name="email"]').fill(email);
  await page.getByLabel("ငွေကိုင်").check();
  await page.getByRole("button", { name: "သိမ်းမည်" }).click();
  const temp = (await page.getByTestId("temp-password").innerText()).trim();
  expect(temp).toMatch(/^\w{4}-\w{4}-\w{4}$/);
  await page.goto("/settings/users");
  await expect(page.getByRole("cell", { name: email })).toBeVisible();

  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto("/login");
  await p.locator('input[name="email"]').fill(email);
  await p.locator('input[name="password"]').fill(temp);
  await p.getByRole("button", { name: "ဝင်မည်" }).click();
  await expect(p).toHaveURL(/\/account\/password/);
  await p.goto("/students");
  await expect(p).toHaveURL(/\/account\/password/); // cannot skip
  await p.locator('input[name="current"]').fill(temp);
  await p.locator('input[name="next"]').fill("MyOwnPassword2026");
  await p.locator('input[name="confirm"]').fill("MyOwnPassword2026");
  await p.getByRole("button", { name: "သိမ်းမည်" }).click();
  await expect(p).toHaveURL("http://localhost:3000/");
  await p.goto("/settings/users");
  await expect(p).toHaveURL(/\/forbidden/); // cashier is not an admin
  await ctx.close();
});

test("only Super Admin sees staff accounts in the menu", async ({ page }) => {
  await page.context().addCookies(JSON.parse(fs.readFileSync("e2e/.auth/fm@example.test.json", "utf8")).cookies);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "ဝန်ထမ်းအကောင့်များ" })).toHaveCount(0);
});
