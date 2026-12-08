import { expect, test, type Page } from "@playwright/test";
import { openSurveyApp } from "./fixtures/surveyApp";

test.use({ isMobile: true, hasTouch: true });

async function expectPageFits(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

async function expectMenuFits(page: Page) {
  await expect.poll(() => page.getByRole("menu").evaluate(el => {
    const r = el.getBoundingClientRect();
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
  })).toBe(true);
  await expectPageFits(page);
}

async function navigateFromMenu(page: Page, name: string) {
  await page.getByRole("button", { name: "Показать меню", exact: true }).click();
  await page.getByRole("navigation", { name: "Основная навигация" }).getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Главное меню" })).toHaveCount(0);
}

for (const width of [320, 390]) {
  test(`long survey title wraps in the public form and answer preview at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const title = "Исследование специфики и компоненты содержания_ИНЖЕНЕРНЫЕ_КЛАССЫ";
    const { formId, form } = await openSurveyApp(page, {
      responseCount: 1,
      responseData: [{ name: "Анна" }],
      elements: [{ type: "text", name: "name", title: "Имя" }],
    });
    form.title = title;
    Object.assign(form.schema, { title, logo: "__APP_DEFAULT_CARD_LOGO__", logoPosition: "left", logoWidth: 120, logoHeight: 90 });

    await page.goto(`/form/${formId}`);
    const publicTitle = page.locator(".survey-runtime-surface").getByText(title, { exact: true });
    await expect(publicTitle).toBeVisible();

    const titleFits = (element: Element) => {
      const card = element.closest(".survey-runtime-surface")!.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(element);
      return Array.from(range.getClientRects()).every(rect =>
        rect.left >= Math.max(card.left, 0) - 1 && rect.right <= Math.min(card.right, innerWidth) + 1,
      );
    };
    await expect.poll(() => publicTitle.evaluate(titleFits)).toBe(true);
    await expectPageFits(page);

    await page.goto(`/dashboard/forms/${formId}/responses`);
    await page.getByRole("button", { name: "Открыть Ответ Анна", exact: true }).tap();
    const previewTitle = page.locator(".response-preview-drawer").getByText(title, { exact: true });
    await expect(previewTitle).toBeVisible();
    await expect.poll(() => previewTitle.evaluate(titleFits)).toBe(true);
    await expectPageFits(page);
  });

  test(`form deletion buttons align at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await openSurveyApp(page, { responseCount: 0 });
    await page.getByRole("button", { name: "Действия формы Карточка 1", exact: true }).tap();
    await page.getByRole("menuitem", { name: "Удалить", exact: true }).tap();
    const dialog = page.getByRole("dialog", { name: "Удаление формы" });
    const cancel = dialog.getByRole("button", { name: "Отмена", exact: true });
    const confirm = dialog.getByRole("button", { name: "Удалить", exact: true });
    await expect(cancel).toBeVisible();
    await expect(confirm).toBeVisible();
    const footer = dialog.locator(".dashboard-delete-modal-actions");
    await expect.poll(() => footer.evaluate(async element => {
      await Promise.all(element.closest("dialog")!.getAnimations().map(animation => animation.finished));
      const [cancel, confirm] = Array.from(element.querySelectorAll("button"), button => {
        const box = button.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(button);
        const label = text.getBoundingClientRect();
        return {
          x: box.x, y: box.y, width: box.width, height: box.height,
          radius: getComputedStyle(button).borderRadius,
          centered: Math.abs(label.x + label.width / 2 - (box.x + box.width / 2)) < 1,
        };
      });
      return {
        labelsCentered: cancel.centered && confirm.centered,
        sameRadius: cancel.radius === confirm.radius,
        sameSize: Math.abs(cancel.width - confirm.width) < 1 && Math.abs(cancel.height - confirm.height) < 1,
        sameRow: Math.abs(cancel.y - confirm.y) < 1 && cancel.x < confirm.x,
      };
    })).toEqual({ labelsCentered: true, sameRadius: true, sameSize: true, sameRow: true });
    await cancel.tap();
    await expect(dialog).toBeHidden();
  });
}

for (const width of [320, 390]) {
  test(`mobile navigation, filters and admin screens fit ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    const app = await openSurveyApp(page, { responseCount: 2 });
    await page.route("**/functions/v1/user-admin", route => route.fulfill({ json: { users: [{
      id: "other-user", name: "Московская Екатерина Владимировна", email: "long.email.address@example.test",
      role: "user", is_disabled: false, created_at: "2026-09-07T14:47:15Z",
    }] } }));
    await page.route("**/rest/v1/education_organizations?*", route => route.fulfill({ json: [{
      id: "organization-1", organization_type: "kindergarten", number: "373", alias: "ДОУ", email: "kindergarten373@example.test", is_archived: false,
    }] }));
    await page.route("**/functions/v1/mail-admin", route => route.fulfill({ json: {} }));
    await page.route("**/functions/v1/form-admin", route => route.request().postDataJSON().action === "get-cleanup-status"
      ? route.fulfill({ json: { lastRun: null, schedule: null } }) : route.fallback());
    await page.route("**/api/office/**", route => route.fulfill({ json: { enabled: false } }));

    await expect(page.locator(".dashboard-form-card").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Все формы", exact: true })).toBeHidden();
    expect(await page.locator(".dashboard-form-card").first().evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(260);
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath("dashboard.png") });
    await page.getByRole("button", { name: "Фильтры", exact: true }).click();
    await page.getByLabel("Тип формы", { exact: true }).selectOption("anketa");
    await page.getByLabel("Дата с", { exact: true }).fill("2026-01-01");
    await expectPageFits(page);
    await page.getByRole("button", { name: "Фильтры (2)", exact: true }).click();
    await expect(page.getByLabel("Тип формы", { exact: true })).toBeHidden();

    const trigger = page.getByRole("button", { name: "Показать меню", exact: true });
    await trigger.click();
    const drawer = page.getByRole("dialog", { name: "Главное меню" });
    await expect(drawer).toBeVisible();
    await expect(page.getByRole("button", { name: "Скрыть меню", exact: true })).toBeFocused();
    expect(await page.locator("main").evaluate(el => el.inert)).toBe(true);
    await page.keyboard.press("Shift+Tab");
    await expect(page.locator(".sidebar-account-trigger")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Скрыть меню", exact: true })).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath("navigation.png") });
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await trigger.click();
    await page.locator(".mobile-sidebar-backdrop").click({ position: { x: width - 12, y: 200 } });
    await expect(drawer).toHaveCount(0);

    await navigateFromMenu(page, "Справочник ОУ");
    await expect(page.locator(".organizations-table tbody tr")).toHaveCount(1);
    await expectPageFits(page);
    const orgScroll = page.locator(".organizations-table-shell");
    expect(await orgScroll.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("organizations.png") });
    await page.getByRole("button", { name: "Изменить", exact: true }).click();
    const edit = page.getByRole("dialog", { name: "Изменение организации" });
    await expect(edit).toBeVisible();
    expect(await edit.evaluate(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })).toBe(true);
    await expectPageFits(page);
    await edit.getByRole("button", { name: "Отмена", exact: true }).click();

    await navigateFromMenu(page, "Пользователи");
    await expect(page.locator(".users-table tbody tr")).toHaveCount(1);
    await expectPageFits(page);
    expect(await page.locator(".users-table th").first().evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(60);
    const status = page.locator(".users-status-button");
    await status.scrollIntoViewIfNeeded();
    expect(await status.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().height;
    })).toBeLessThanOrEqual(20);
    await page.screenshot({ path: testInfo.outputPath("users.png") });
    await page.getByRole("button", { name: "Сменить пароль", exact: true }).click();
    await expectPageFits(page);
    await page.getByRole("button", { name: "Отмена", exact: true }).click();

    await navigateFromMenu(page, "Администрирование");
    await expect(page.getByRole("heading", { name: "Основной логотип", exact: true })).toBeVisible();
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath("settings.png") });
    await page.getByRole("tab", { name: "ONLYOFFICE", exact: true }).click();
    await expect(page.getByLabel("JWT Secret", { exact: true })).toBeVisible();
    await expectPageFits(page);

    await navigateFromMenu(page, "Шаблоны");
    await expect(page.getByRole("tab", { name: "Публичные", exact: true })).toBeVisible();
    await expectPageFits(page);

    await page.goto(`/dashboard/forms/${app.formId}/responses`);
    await expect(page.locator(".responses-page-table-shell tbody tr")).toHaveCount(2);
    await expectPageFits(page);
    expect(await page.locator(".responses-page-table-shell").evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("responses.png") });
    await trigger.click();
    await page.locator(".sidebar-account-trigger").click();
    await page.getByRole("menuitemradio", { name: "Тёмная тема", exact: true }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Скрыть меню", exact: true }).click();
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath("responses-dark.png") });
    expect(app.pageErrors).toEqual([]);
  });
}

test("mobile builder keeps panels bounded and custom tabs and save available", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { formId, form, pageErrors } = await openSurveyApp(page, { responseCount: 0, elements: [{ type: "text", name: "name", title: "Ваше имя" }] });
  await page.goto(`/builder/${formId}`);
  await expect(page.locator(".svc-creator--mobile")).toBeVisible();
  await expect(page.locator(".svc-side-bar--mobile")).toBeHidden();
  await expectPageFits(page);
  expect(await page.locator(".svc-creator").evaluate(el => { const r = el.getBoundingClientRect(); return r.height > 400 && r.top >= 0 && r.bottom <= innerHeight + 1; })).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("builder.png") });
  const tabs = page.getByLabel("Раздел конструктора", { exact: true });
  await tabs.selectOption("runtime-preview");
  await expect(page.getByTestId("builder-preview-tab").getByRole("textbox", { name: "Ваше имя", exact: true })).toBeVisible();
  await page.getByTestId("builder-preview-tab").getByRole("textbox", { name: "Ваше имя", exact: true }).fill("Проверка");
  const preview = page.getByTestId("builder-preview-tab");
  expect(await preview.evaluate(el => {
    const outer = el.parentElement!.getBoundingClientRect();
    const inner = el.querySelector(".builder-preview-tab-surface")!.getBoundingClientRect();
    return Math.abs(inner.left - outer.left) + Math.abs(inner.right - outer.right);
  })).toBeLessThan(2);
  await expectPageFits(page);
  await page.screenshot({ path: testInfo.outputPath("builder-preview.png") });
  await tabs.selectOption("theme");
  await expectPageFits(page);
  await tabs.selectOption("logic");
  await expectPageFits(page);
  await tabs.selectOption("designer");
  await page.getByText("Добавить вопрос", { exact: true }).first().tap();
  await expect(page.locator(".svc-question__content")).toHaveCount(2);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByRole("link", { name: "Мои формы", exact: true })).toBeVisible();
  await expectPageFits(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("button", { name: "Показать меню", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Действия", exact: true }).click();
  await page.getByRole("button", { name: "Галерея фонов", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /Галерея фонов/ })).toBeVisible();
  await expectPageFits(page);
  await page.getByRole("dialog", { name: "Галерея фонов", exact: true }).getByRole("button", { name: "Закрыть", exact: true }).click();
  await page.getByRole("button", { name: "Действия", exact: true }).click();
  const saved = page.waitForRequest(request => request.url().endsWith("/functions/v1/form-admin") && request.postDataJSON().action === "update-schema");
  await page.getByLabel("Действия конструктора", { exact: true }).getByRole("button", { name: "Сохранить форму", exact: true }).click();
  await saved;
  await expect.poll(() => form.schema.pages[0].elements.length).toBe(2);
  await expect(page).toHaveURL(/dashboard/);
  expect(pageErrors).toEqual([]);
});

for (const width of [320, 390]) {
  test(`shared template and document menus stay within the viewport at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    const app = await openSurveyApp(page, { responseCount: 2 });
    const template = { ...app.form, title: "Мобильный шаблон", form_type: "template", is_public: false };
    await page.route("**/list_forms_keyset*", route => route.fulfill({ json: [template] }));
    await page.route("**/rest/v1/forms?*", route => {
      if (route.request().method() === "PATCH") Object.assign(template, route.request().postDataJSON());
      return route.fulfill({ json: template });
    });
    await page.goto("/templates");
    const templateTrigger = page.getByRole("button", { name: "Действия шаблона Мобильный шаблон", exact: true });
    await templateTrigger.tap();
    await expectMenuFits(page);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Поделиться шаблоном Мобильный шаблон", exact: true }).tap();
    await expect(page.locator(".templates-share-button > span:not([data-icon])")).toHaveText("Не показывать другим");
    await expect(page.locator(".templates-share-button")).toBeEnabled();
    await templateTrigger.tap();
    await expectMenuFits(page);
    await page.screenshot({ path: testInfo.outputPath("shared-template-menu.png") });
    const renamePrompt = page.waitForEvent("dialog");
    page.once("dialog", dialog => dialog.dismiss());
    await page.getByRole("menuitem", { name: "Переименовать", exact: true }).tap();
    expect((await renamePrompt).message()).toBe("Введите новое название шаблона");

    await page.route("**/api/office/**", route => route.fulfill({ json: {
      enabled: true, max_file_mb: 25, response_count: 2,
      documents: Array.from({ length: 3 }, (_, i) => ({
        id: `document-${i}`, form_id: app.formId, name: `Макет ${i}.xlsx`, file_type: "xlsx",
        created_by: app.form.author_id, updated_at: "2026-09-22T12:00:00Z", binding_count: 1, size_bytes: 1024,
      })),
    } }));
    await page.goto(`/dashboard/forms/${app.formId}/responses`);
    await page.getByRole("button", { name: "Документы", exact: true }).tap();
    const dialog = page.getByRole("dialog", { name: "Документы", exact: true });
    const panel = dialog.getByRole("tabpanel");
    const trigger = dialog.getByRole("button", { name: "Действия: Макет 2.xlsx", exact: true });
    await trigger.scrollIntoViewIfNeeded();
    const before = await panel.evaluate(el => ({ x: el.scrollLeft, y: el.scrollTop, width: el.scrollWidth }));
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await trigger.tap();
    await expectMenuFits(page);
    expect(await panel.evaluate(el => ({ x: el.scrollLeft, y: el.scrollTop, width: el.scrollWidth }))).toEqual(before);
    await page.screenshot({ path: testInfo.outputPath("document-menu.png") });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await trigger.tap();
    await page.setViewportSize({ width, height: 568 });
    await expectMenuFits(page);
    await page.getByRole("menuitem", { name: "Переименовать", exact: true }).tap();
    await expect(page.getByLabel("Название документа", { exact: true })).toHaveValue("Макет 2");
    expect(app.pageErrors).toEqual([]);
  });
}
