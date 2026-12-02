import { expect, test, type Locator } from "@playwright/test";
import { openSurveyApp } from "./fixtures/surveyApp";

async function expectThemedDeleteButton(dialog: Locator) {
  const confirm = dialog.getByRole("button", { name: "Удалить", exact: true });
  const cancel = dialog.getByRole("button", { name: "Отмена", exact: true });
  await expect(confirm).toBeVisible();
  const colors = await confirm.evaluate(element => {
    const sample = document.createElement("span");
    sample.style.backgroundColor = "var(--theme-danger-background)";
    sample.style.color = "var(--theme-danger-text)";
    element.append(sample);
    const background = getComputedStyle(sample).backgroundColor;
    const text = getComputedStyle(sample).color;
    sample.style.backgroundColor = "color-mix(in srgb, var(--theme-danger-background) 94%, #000 6%)";
    const hover = getComputedStyle(sample).backgroundColor;
    sample.remove();
    return { background, hover, text };
  });
  const radius = await cancel.evaluate(element => getComputedStyle(element).borderRadius);
  await expect(confirm).toHaveCSS("border-radius", radius);
  await expect(confirm).toHaveCSS("background-image", "none");
  await expect(confirm).toHaveCSS("background-color", colors.background);
  await expect(confirm).toHaveCSS("color", colors.text);

  await confirm.hover();
  await expect(confirm).toHaveCSS("background-color", colors.hover);
  await expect(confirm).toHaveCSS("color", colors.text);
  await expect(confirm).toHaveCSS("transform", "none");
  await expect(confirm).toHaveCSS("box-shadow", "none");

  await cancel.click();
  await expect(dialog).toBeHidden();
}

for (const theme of ["sand", "graphite"]) {
  test(`${theme}: form and template deletion use the shared danger button style`, async ({ page }) => {
    await page.addInitScript(id => localStorage.setItem("survey-app:theme", id), theme);
    const { form } = await openSurveyApp(page, { responseCount: 0 });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.getByRole("button", { name: "Действия формы Карточка 1", exact: true }).click();
    await page.getByRole("menuitem", { name: "Удалить", exact: true }).click();
    await expectThemedDeleteButton(page.getByRole("dialog", { name: "Удаление формы" }));

    await page.route("**/list_forms_keyset*", route => route.fulfill({ json: [
      { ...form, form_type: "template", is_public: false, title: "Тестовый шаблон" },
    ] }));
    await page.goto("/templates");
    await page.getByRole("button", { name: "Действия шаблона Тестовый шаблон", exact: true }).click();
    await page.getByRole("menuitem", { name: "Удалить", exact: true }).click();
    await expectThemedDeleteButton(page.getByRole("alertdialog", { name: "Удаление шаблона" }));
  });
}
