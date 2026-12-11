import { test, expect } from "@playwright/test";
import { openSurveyApp } from "./fixtures/surveyApp";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64");

async function isBlobAvailable(url: string | null) {
  try { await fetch(url!); return true; }
  catch { return false; }
}

test("uses the same organization placeholder in the builder and both previews for a saved form", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const organization = {
    type: "organization", name: "org", title: "Организация", placeholder: "Начните вводить название…",
  };
  const { formId } = await openSurveyApp(page, { responseCount: 0, elements: [organization] });
  await page.goto(`/builder/${formId}`);
  await expect(page.locator('.svc-creator [data-name="org"]').getByPlaceholder("Номер или название", { exact: true })).toBeVisible();
  await page.getByText("Превью", { exact: true }).click();
  await expect(page.getByTestId("builder-preview-tab").getByRole("combobox", { name: "Организация" }))
    .toHaveAttribute("placeholder", "Номер или название");
  await page.goto("/dashboard/my");
  await page.locator(".dashboard-form-card").first().click();
  await expect(page.getByRole("combobox", { name: "Организация" })).toHaveAttribute("placeholder", "Номер или название");
});

test("saves the organization placeholder edited in General and displays it in every form mode", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const organization = { type: "organization", name: "org", title: "Организация" };
  const placeholder = "Введите название школы";
  const { form, formId } = await openSurveyApp(page, {
    responseCount: 1, responseData: [{ name: "Ответ 1" }], elements: [organization],
  });
  await page.goto(`/builder/${formId}`);
  const edit = page.getByRole("button", { name: "Редактировать безопасно", exact: true });
  await edit.click();
  const question = page.locator('.svc-creator [data-name="org"]');
  await page.locator(".svc-question__content").filter({ has: page.locator('[data-name="org"]') }).click();

  const grid = page.locator(".svc-side-bar__container");
  const general = grid.getByRole("button", { name: "Общие", exact: true });
  if (await general.getAttribute("aria-expanded") !== "true") await general.click();
  const editor = grid.getByRole("group", { name: "Общие", exact: true })
    .getByRole("textbox", { name: "Подсказка в поле ввода", exact: true });
  await expect(editor).toHaveValue("Номер или название");
  await editor.fill(placeholder);
  await editor.press("Tab");
  await expect(question.getByPlaceholder(placeholder, { exact: true })).toBeVisible();

  await page.getByText("Превью", { exact: true }).click();
  await expect(page.getByTestId("builder-preview-tab").getByPlaceholder(placeholder, { exact: true })).toBeVisible();
  await page.locator("#tab-designer").click();
  await page.getByRole("button", { name: "Сохранить форму", exact: true }).click();
  await expect.poll(() => form.schema.pages[0].elements[0]).toMatchObject({ ...organization, placeholder });

  await page.goto(`/builder/${formId}`);
  await edit.click();
  await expect(question.getByPlaceholder(placeholder, { exact: true })).toBeVisible();

  await page.goto(`/form/${formId}`);
  const renderer = page.locator(".survey-renderer");
  await expect(renderer.getByRole("combobox", { name: organization.title })).toHaveAttribute("placeholder", placeholder);
  await page.route("**/list_forms_keyset*", route => route.fulfill({ json: [form] }));
  await page.goto("/dashboard/my");
  await page.locator(".dashboard-form-card").first().click();
  await expect(renderer.getByPlaceholder(placeholder, { exact: true })).toBeVisible();

  for (const renderMode of ["preview-navigable", "readonly-static"]) {
    await page.evaluate(mode => history.replaceState({
      ...history.state, usr: { ...history.state.usr, renderMode: mode },
    }, ""), renderMode);
    await page.reload();
    await expect(renderer.getByText(placeholder, { exact: true })).toBeVisible();
  }

  await page.goto(`/dashboard/forms/${formId}/responses`);
  await page.locator(".responses-table").getByRole("button", { name: /^Открыть Ответ/ }).click();
  await expect(renderer.getByText(placeholder, { exact: true })).toBeVisible();

  const template = { ...form, id: "40000000-0000-4000-8000-000000000001", title: "Шаблон с организацией", form_type: "template" };
  await page.route("**/list_forms_keyset*", route => route.fulfill({ json: [template] }));
  await page.route("**/rest/v1/forms?*", route => route.fulfill({ json: template }));
  await page.goto("/templates");
  await page.getByRole("button", { name: "Открыть превью шаблона Шаблон с организацией", exact: true }).click();
  await expect(renderer.getByText(placeholder, { exact: true })).toBeVisible();
});

test("preview keeps files local, allows required-file navigation and returns to the same filtered list position", async ({ page }, testInfo) => {
  const { pageErrors } = await openSurveyApp(page, { responseCount: 0, pages: [
    { name: "upload", elements: [{ type: "file", name: "attachment", title: "Обязательный файл", isRequired: true, needConfirmRemoveFile: false }] },
    { name: "choices", elements: [{ type: "dropdown", name: "choice", title: "Выпадающий список", choices: ["Первый", "Второй"], searchEnabled: true, isRequired: true }] },
  ] });
  const mutations: string[] = [];
  page.on("request", request => {
    if (request.method() !== "GET" && /\/storage\/v1\/|\/functions\/v1\/|\/rest\/v1\/(responses|rpc\/submit)/.test(request.url())) mutations.push(request.url());
  });
  await page.getByRole("link", { name: "Все формы", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/all$/);
  const originalUrl = page.url();
  const filteredList = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname.endsWith("/list_forms_keyset") && url.searchParams.get("or")?.includes("Карточка") && url.searchParams.getAll("form_type").includes("eq.anketa");
  });
  await page.getByPlaceholder("Поиск по названию и автору").fill("Карточка");
  await page.getByRole("button", { name: "Фильтры", exact: true }).click();
  await page.getByLabel("Тип формы", { exact: true }).selectOption("anketa");
  await filteredList;
  await expect(page.locator(".dashboard-form-card")).toHaveCount(20);
  await page.getByRole("button", { name: "Показать ещё" }).click();
  await expect(page.locator(".dashboard-form-card")).toHaveCount(40);
  const card = page.locator(".dashboard-form-card").nth(30);
  // Capture the actual click position, after Playwright scrolls the card into view.
  const scrollAtClick = await page.evaluateHandle(() => ({ top: -1 }));
  await card.evaluate((element, position) => {
    element.addEventListener("click", () => { position.top = scrollY; }, { capture: true, once: true });
  }, scrollAtClick);
  await card.click();
  const scrollBefore = await scrollAtClick.evaluate(position => position.top);
  await scrollAtClick.dispose();
  expect(scrollBefore).toBeGreaterThan(0);
  await expect(page.locator(".toast", { has: page.getByText("Открыт предпросмотр формы", { exact: true }) })).toHaveClass("toast toast-warning");
  await expect(page.locator(".survey-preview-toolbar").getByRole("button", { name: "Назад", exact: true })).toBeVisible();

  const chooser = page.waitForEvent("filechooser");
  await page.locator(".sd-file label[for]").click();
  await (await chooser).setFiles({ name: "preview.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".sd-file img")).toHaveAttribute("src", /^blob:/);
  const removedUrl = await page.locator(".sd-file img").getAttribute("src");
  await page.locator(".sd-file").getByRole("button", { name: "Очистить", exact: true }).click();
  await expect(page.locator(".sd-file img")).toHaveCount(0);
  expect(await page.evaluate(isBlobAvailable, removedUrl)).toBe(false);
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  await expect(page.locator(".sd-question__erbox")).toBeVisible();
  const replacement = page.waitForEvent("filechooser");
  await page.locator(".sd-file label[for]").click();
  await (await replacement).setFiles({ name: "replacement.png", mimeType: "image/png", buffer: png });
  await expect(page.locator(".sd-file img")).toHaveAttribute("src", /^blob:/);
  const localUrl = await page.locator(".sd-file img").getAttribute("src");
  await expect(page.locator(".sd-question__erbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  const search = page.locator(".sd-dropdown input[role=combobox]");
  await expect(search).toBeVisible();
  await page.locator(".sd-dropdown").click();
  await search.fill("Втор");
  await page.getByRole("option", { name: "Второй", exact: true }).click();
  await search.focus();
  const decoration = await search.evaluate(element => {
    const css = getComputedStyle(element);
    return { background: css.backgroundColor, border: css.borderWidth, radius: css.borderRadius, shadow: css.boxShadow };
  });
  expect(decoration).toEqual({ background: "rgba(0, 0, 0, 0)", border: "0px", radius: "0px", shadow: "none" });
  await page.screenshot({ path: testInfo.outputPath("preview-dropdown.png") });
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.locator(".sd-completedpage")).toBeVisible();
  expect(mutations).toEqual([]);
  await page.locator(".survey-preview-toolbar").getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page).toHaveURL(originalUrl);
  // The URL changes before React unmounts the preview and revokes its blobs.
  await expect.poll(() => page.evaluate(isBlobAvailable, localUrl)).toBe(false);
  await expect(page.getByPlaceholder("Поиск по названию и автору")).toHaveValue("Карточка");
  await expect(page.getByLabel("Тип формы", { exact: true })).toHaveValue("anketa");
  await expect(page.locator(".dashboard-form-card")).toHaveCount(40);
  const savedScroll = await page.evaluate(() => window.history.state.usr.dashboardView.scroll.top);
  expect(savedScroll).toBe(scrollBefore);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(savedScroll);
  await page.locator(".dashboard-form-card").nth(30).click();
  await expect(page.locator(".sd-file label[for]")).toBeVisible();
  await page.reload();
  await expect(page.locator(".survey-preview-toolbar").getByRole("button", { name: "Назад", exact: true })).toBeVisible();
  await page.locator(".survey-preview-toolbar").getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page).toHaveURL(originalUrl);
  await expect(page.locator(".dashboard-form-card")).toHaveCount(40);
  await expect(page.getByPlaceholder("Поиск по названию и автору")).toHaveValue("Карточка");
  expect(pageErrors).toEqual([]);
});

test("upload limits are shown inside the file area in all form previews", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const attachment = {
    type: "file", name: "attachment", title: "План мероприятий", description: "Прикрепите утверждённый план.",
    acceptedTypes: ".pdf, .docx", allowMultiple: true, maxSize: 5 * 1024 * 1024,
  };
  const { form, formId } = await openSurveyApp(page, { responseCount: 1, elements: [attachment] });
  const dragArea = page.locator(".survey-renderer .sd-file__drag-area");
  const checkUploadHint = async () => {
    await expect(dragArea).toContainText("PDF, DOCX · До 5 МиБ на файл");
    await expect(dragArea).toContainText("Можно загрузить несколько файлов");
  };

  await page.locator(".dashboard-form-card").first().click();
  await checkUploadHint();

  for (const renderMode of ["preview-navigable", "readonly-static"]) {
    await page.evaluate(mode => history.replaceState({
      ...history.state, usr: { ...history.state.usr, renderMode: mode },
    }, ""), renderMode);
    await page.reload();
    await checkUploadHint();
    await expect(dragArea.locator(".sd-file__actions-container")).toBeHidden();
  }

  await page.goto("/builder/" + formId);
  await page.getByRole("button", { name: "Редактировать безопасно", exact: true }).click();
  await page.getByText("Превью", { exact: true }).click();
  await checkUploadHint();

  await page.goto("/dashboard/forms/" + formId + "/responses");
  await page.locator(".responses-table").getByRole("button", { name: /^Открыть Ответ/ }).click();
  await checkUploadHint();
  await expect(dragArea.locator(".sd-file__actions-container")).toBeHidden();

  const template = { ...form, id: "40000000-0000-4000-8000-000000000001", title: "Шаблон с вложением", form_type: "template" };
  await page.route("**/list_forms_keyset*", route => route.fulfill({ json: [template] }));
  await page.route("**/rest/v1/forms?*", route => route.fulfill({ json: template }));
  await page.goto("/templates");
  await page.getByRole("button", { name: "Открыть превью шаблона Шаблон с вложением", exact: true }).click();
  await checkUploadHint();
  await expect(dragArea.locator(".sd-file__actions-container")).toBeHidden();
});
