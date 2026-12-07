import { test, expect, type Page } from "@playwright/test";

// Login is rate-limited (good), so sessions are created once in e2e/auth.setup.ts and reused here.
async function login(page: Page, email: string) {
  await page.context().addCookies((await import("node:fs")).existsSync(`e2e/.auth/${email}.json`)
    ? JSON.parse((await import("node:fs")).readFileSync(`e2e/.auth/${email}.json`, "utf8")).cookies
    : []);
  await page.goto("/");
  await expect(page).not.toHaveURL(/\/login/);
}

test("unauthenticated users are sent to login; wrong password is refused", async ({ page }) => {
  await page.goto("/students");
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[name="email"]').fill("fm@example.test");
  await page.locator('input[name="password"]').fill("wrong-password-1");
  await page.getByRole("button", { name: "ဝင်မည်" }).click();
  await expect(page.getByText("စကားဝှက် မှားနေပါသည်")).toBeVisible();
});

test("finance manager creates a G10 boarding student with fee, finds them, sees 5,000,000 outstanding", async ({ page }) => {
  await login(page, "fm@example.test");
  const name = `စမ်းသပ် ကျောင်းသား ${Date.now() % 100000}`;
  await page.goto("/students/new");
  await page.locator('input[name="nameMy"]').fill(name);
  await page.locator('input[name="guardianName"]').fill("ဒေါ်စမ်းသပ်");
  await page.locator('input[name="guardianPhone"]').fill("09 777 000 111");
  await page.locator('select[name="gradeId"]').selectOption({ label: "G10" });
  await page.locator('select[name="studentType"]').selectOption("BOARDING");
  await page.getByRole("button", { name: "သိမ်းမည်" }).click();
  await page.waitForURL(/\/students\/[a-z0-9]+$/);
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("5,000,000").first()).toBeVisible();
  await expect(page.getByText("ကျောင်းလခပိုင်း: 1,000,000 · အဆောင်ပိုင်း: 4,000,000")).toBeVisible();
  await page.screenshot({ path: "test-results/student-profile.png", fullPage: true });

  await page.goto(`/students?q=${encodeURIComponent("ဒေါ်စမ်းသပ်")}`);
  await expect(page.getByRole("link", { name: /^S\d+/ }).first()).toBeVisible();
  await expect(page.getByText(name)).toBeVisible();
  await page.goto("/students?q=09777000111");
  await expect(page.getByText(name)).toBeVisible();
});

test("language switcher changes the UI to English", async ({ page }) => {
  await login(page, "fm@example.test");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.getByRole("link", { name: "Students" }).first()).toBeVisible();
  await page.getByRole("button", { name: "မြန်မာ" }).click();
  await expect(page.getByRole("link", { name: "ကျောင်းသားများ" }).first()).toBeVisible();
});

test("cashier sees students but cannot open the new-student page", async ({ page }) => {
  await login(page, "cashier@example.test");
  await page.goto("/students");
  await expect(page.getByRole("link", { name: "ကျောင်းသားအသစ်" })).toHaveCount(0);
  await page.goto("/students/new");
  await expect(page).toHaveURL(/\/forbidden/);
});
