import { expect, test } from "@playwright/test";

const hasCreds = Boolean(process.env.E2E_TEST_EMAIL && process.env.E2E_TEST_PASSWORD);

test.describe("core survey flows", () => {
  test("login page is reachable without privileged test credentials", async ({ page }) => {
    await page.goto("/login");

    await expect(page.getByRole("heading", { name: "Вход в систему" })).toBeVisible();
    await expect(page.getByPlaceholder("Электронная почта")).toBeVisible();
    await expect(page.getByPlaceholder("Пароль")).toBeVisible();
  });
});

test.describe("credentialed survey flow", () => {
  test.skip(!hasCreds, "Set E2E_TEST_EMAIL and E2E_TEST_PASSWORD to run full E2E scenario");

  test("opens the builder and forms list after login", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Вход в систему" })).toBeVisible();

    // Login
    await page.getByPlaceholder("Электронная почта").fill(process.env.E2E_TEST_EMAIL!);
    await page.getByPlaceholder("Пароль").fill(process.env.E2E_TEST_PASSWORD!);
    await page.getByRole("button", { name: "Войти" }).click();

    // Open the builder
    await page.getByRole("link", { name: "Конструктор" }).click();
    await expect(page.locator(".builder-host")).toBeVisible();

    // Open dashboard and verify it is reachable.
    await page.goto("/dashboard/my");
    await expect(page.getByRole("heading", { name: "Мои формы", exact: true })).toBeVisible();
  });
});
