import { expect, test, type Page } from "@playwright/test";

const formId = "20000000-0000-4000-8000-000000000001";
const organization = { id: "40000000-0000-4000-8000-000000000001", organization_type: "school", number: "362", alias: "ГБОУ" };
const url = `/form/${formId}`;
type Answers = Record<string, unknown>;

async function mockPublicForm(page: Page, options: {
  unavailable?: "deadline" | "limit" | "closed" | null;
  failLoad?: boolean;
  editable?: boolean;
  rejectSubmission?: boolean;
  completedHtmlOnCondition?: { expression: string; html: string }[];
} = {}) {
  let loadFailures = options.failLoad ? 2 : 0;
  let saved: Answers | undefined;
  let rejectSubmission = options.rejectSubmission ?? true;
  const submissions: Answers[] = [];
  await page.route("**/rest/v1/**", async route => {
    const rpc = new URL(route.request().url()).pathname.split("/").at(-1);
    switch (rpc) {
      case "get_public_form":
        if (loadFailures > 0) {
          loadFailures--;
          return route.fulfill({ status: 400, json: { code: "22000", message: "Internal provider detail" } });
        }
        if ("unavailable" in options) return route.fulfill({ json: null });
        return route.fulfill({ json: {
          id: formId, title: "Анкета для школ", is_public: true, form_type: "anketa",
          deadline_at: "2099-12-01T10:00:00Z", allow_response_editing: options.editable ?? true,
          schema: {
            description: "Для представителей школ",
            completedHtmlOnCondition: options.completedHtmlOnCondition,
            pages: [
              { name: "school", title: "Организация", elements: [
                { type: "organization", name: "org", title: "Номер ОУ", isRequired: true },
                { type: "text", name: "name", title: "Имя", isRequired: true },
              ] },
              { name: "results", elements: [
                { type: "number", name: "count", title: "Количество", isRequired: true },
                { type: "file", name: "attachment", title: "Вложение", description: "Прикрепите утверждённый план.", acceptedTypes: ".pdf, .docx", allowMultiple: true, maxSize: 5242880 },
              ] },
            ],
          },
        } });
      case "get_public_form_closure": return route.fulfill({ json: options.unavailable ?? null });
      case "list_form_organizations": return route.fulfill({ json: [organization] });
      case "get_form_response_status":
        return route.fulfill({ json: saved ? [{ response_id: "response-1", response_data: saved, response_editable: options.editable ?? true }] : [] });
      case "submit_form_response": {
        const { p_data } = route.request().postDataJSON();
        submissions.push(p_data);
        if (rejectSubmission) {
          rejectSubmission = false;
          return route.fulfill({ status: 400, json: { code: "22023", message: "Проверьте данные ответа." } });
        }
        saved = p_data;
        return route.fulfill({ json: [{ status: "submitted", response_id: "response-1", response_data: saved, response_editable: options.editable ?? true }] });
      }
      case "update_form_response":
        saved = route.request().postDataJSON().p_data;
        return route.fulfill({ json: [{ response_id: "response-1", response_data: saved }] });
      default: return route.fulfill({ json: [] });
    }
  });
  return submissions;
}

async function reachSecondStep(page: Page) {
  const org = page.getByRole("combobox", { name: "Номер ОУ" });
  await page.getByRole("button", { name: /Открыть список организаций|Выбирать/ }).click();
  await org.fill("362");
  await page.getByRole("option", { name: "ГБОУ 362" }).click();
  await page.getByRole("textbox", { name: "Имя" }).fill("Тест");
  await page.getByRole("button", { name: "Далее" }).click();
}

test("restores the school selected on an earlier page", async ({ page }) => {
  await mockPublicForm(page);
  await page.goto(url);
  await reachSecondStep(page);
  await page.getByRole("spinbutton", { name: "Количество" }).fill("43");
  await page.reload();
  await expect(page.getByRole("spinbutton", { name: "Количество" })).toHaveValue("43");
  await page.getByRole("button", { name: "Назад" }).click();
  await expect(page.getByText("ГБОУ 362", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Имя" })).toHaveValue("Тест");
  const restored = page.locator(".toast-container").getByText("Черновик восстановлен", { exact: true });
  await expect(restored).toBeVisible();
  await expect(page.locator("main").getByText("Черновик восстановлен")).toHaveCount(0);
  await expect(restored).toHaveCount(0, { timeout: 8000 });
});

test("supports mobile completion, retry and editing an existing response", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const submissions = await mockPublicForm(page);
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Анкета для школ", level: 1 })).toBeVisible();
  await expect(page.getByText(/Приём ответов до/)).toBeVisible();
  await expect(page.getByText("Шаг 1 из 2")).toBeVisible();
  await expect(page.getByText("Введите номер или название", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Номер ОУ" })).toHaveAttribute("placeholder", "Номер или название");
  await page.getByRole("button", { name: "Далее" }).click();
  await expect(page.getByRole("combobox", { name: "Номер ОУ" })).toBeFocused();
  await expect(page.getByText("Выберите организацию из списка.")).toBeVisible();
  await reachSecondStep(page);
  await expect(page.getByRole("heading", { name: "Шаг 2 из 2" })).toBeFocused();
  await expect(page.locator(".sd-file__drag-area")).toContainText("PDF, DOCX · До 5 МиБ на файл");
  await expect(page.locator(".sd-file__drag-area")).toContainText("Можно загрузить несколько файлов");
  await expect(page.locator(".sd-description").filter({ hasText: "Прикрепите утверждённый план." }))
    .toHaveText("Прикрепите утверждённый план.");
  await expect(page.getByRole("button", { name: "Выбрать файлы", exact: true })).toBeVisible();
  const number = page.getByRole("spinbutton", { name: "Количество" });
  await number.fill("43");
  const submit = page.getByRole("button", { name: "Отправить", exact: true });
  await submit.click();
  await expect(page.locator(".survey-submit-error")).toContainText("Проверьте данные ответа.");
  await expect(number).toHaveValue("43");
  await submit.click();
  await expect(page.locator(".toast-container").getByText("Ответ отправлен", { exact: true })).toBeVisible();
  await expect(page.locator(".survey-completion")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Ответ отправлен" })).toHaveCount(0);
  expect(submissions).toEqual(Array(2).fill({ org: organization.id, name: "Тест", count: 43 }));
  const completionPanel = page.locator(".sd-root-modern").filter({ has: page.locator(".survey-completion") });
  await expect(completionPanel.locator(".survey-completion-icon")).toBeVisible();
  expect((await completionPanel.boundingBox())!.height).toBeGreaterThanOrEqual(843);
  await expect(completionPanel.getByRole("button", { name: "Редактировать ответ" })).toBeInViewport();
  await expect(completionPanel.getByText("Спасибо за Ваш ответ!", { exact: true })).toHaveCSS("font-size", "22px");
  await page.reload();
  const alreadySubmitted = page.getByText("Вы уже отправляли ответ на эту форму.", { exact: true });
  await expect(alreadySubmitted).toHaveCSS("font-size", "22px");
  await expect(alreadySubmitted).toHaveCSS("font-weight", "700");
  await expect(page.getByRole("heading", { name: "Ответ уже отправлен" })).toHaveCount(0);
  await page.getByRole("button", { name: "Редактировать ответ" }).click();
  await expect(page.getByRole("textbox", { name: "Имя" })).toHaveValue("Тест");
  await page.getByRole("textbox", { name: "Имя" }).fill("Уточнено");
  await page.getByRole("button", { name: "Далее" }).click();
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect(page.locator(".toast-container").getByText("Изменения сохранены", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Изменения сохранены" })).toHaveCount(0);
});

test("confirms a response without an editing action when editing is disabled", async ({ page }) => {
  const submissions = await mockPublicForm(page, { editable: false, rejectSubmission: false });
  await page.goto(url);
  await reachSecondStep(page);
  await page.getByRole("spinbutton", { name: "Количество" }).fill("43");
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect(page.locator(".toast-container").getByText("Ответ отправлен", { exact: true })).toBeVisible();
  const completion = page.locator(".sd-completedpage");
  await expect(completion.getByText("Вы можете закрыть эту страницу.", { exact: true })).toBeVisible();
  expect((await completion.boundingBox())!.height).toBeGreaterThanOrEqual(300);
  expect((await page.locator(".survey-page-card").boundingBox())!.width).toBeLessThanOrEqual(736);
  const thanks = completion.getByText("Спасибо за Ваш ответ!", { exact: true });
  const marker = completion.locator(".survey-completion-icon");
  await expect(marker).toBeVisible();
  const markerBounds = (await marker.boundingBox())!;
  const thanksBounds = (await thanks.boundingBox())!;
  expect(markerBounds.y + markerBounds.height).toBeLessThan(thanksBounds.y);
  expect(markerBounds.x + markerBounds.width / 2).toBeCloseTo(thanksBounds.x + thanksBounds.width / 2, 0);
  await expect(thanks).toHaveCSS("font-size", "28px");
  await expect(thanks).toHaveCSS("font-weight", "700");
  await expect(page.getByRole("button", { name: "Редактировать ответ" })).toHaveCount(0);
  await page.reload();
  const alreadySubmitted = page.getByText("Вы уже отправляли ответ на эту форму.", { exact: true });
  await expect(alreadySubmitted).toHaveCSS("font-size", "28px");
  await expect(alreadySubmitted).toHaveCSS("font-weight", "700");
  await expect(page.getByRole("heading", { name: "Ответ уже отправлен" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Редактировать ответ" })).toHaveCount(0);
  expect(submissions).toHaveLength(1);
});

test("renders the author's conditional message inside the completion panel", async ({ page }) => {
  await mockPublicForm(page, {
    rejectSubmission: false,
    completedHtmlOnCondition: [{ expression: "{count} = 43", html: "<p><strong>Материалы получены.</strong></p>" }],
  });
  await page.goto(url);
  await reachSecondStep(page);
  await page.getByRole("spinbutton", { name: "Количество" }).fill("43");
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  const completion = page.locator(".survey-completion");
  await expect(completion.locator("strong")).toHaveText("Материалы получены.");
  await expect(completion.getByText("Вы можете закрыть эту страницу.", { exact: true })).toBeVisible();
  await expect(completion.getByText("Спасибо за Ваш ответ!")).toHaveCount(0);
});

for (const [unavailable, heading] of [["deadline", "Приём ответов завершён"], ["limit", "Достигнут лимит ответов"], ["closed", "Форма закрыта"], [null, "Форма не найдена"]] as const) {
  test(`explains why a public link is unavailable (${unavailable})`, async ({ page }) => {
    await mockPublicForm(page, { unavailable });
    await page.goto(url);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
  });
}

test("retries a failed form load without exposing server diagnostics", async ({ page }) => {
  await mockPublicForm(page, { failLoad: true });
  await page.goto(url);
  await expect(page.getByRole("heading", { name: "Не удалось загрузить форму" })).toBeVisible();
  await expect(page.getByText("Internal provider detail")).toHaveCount(0);
  await page.getByRole("button", { name: "Повторить попытку" }).click();
  await expect(page.getByRole("heading", { name: "Анкета для школ" })).toBeVisible();
});
