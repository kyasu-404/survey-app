import { expect, test, type Page } from "@playwright/test";
import { openSurveyApp } from "./fixtures/surveyApp";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX1sAAAAASUVORK5CYII=", "base64");
const file = (name: string) => ({ name, mimeType: "image/png", buffer: png });

test("rejects a mixed batch with an unsupported format before reserving any upload", async ({ page }) => {
  const { formId } = await openSurveyApp(page, { responseCount: 0, elements: [
    { type: "file", name: "attachment", title: "План мероприятий", allowMultiple: true, acceptedTypes: ".pdf, .doc, .docx" },
  ] });
  const reserved: string[] = [];
  const uploaded: string[] = [];
  const path = `public/${formId}/10000000-0000-4000-8000-000000000001.pdf`;
  await page.route("**/functions/v1/form-admin", route => {
    const body = route.request().postDataJSON();
    if (body.action !== "reserve-upload") return route.fulfill({ json: { success: true } });
    reserved.push(body.fileName);
    if (body.fileName === "photo.png") {
      return route.fulfill({ status: 400, json: { error: "Тип файла не разрешён автором вопроса" } });
    }
    return route.fulfill({ json: { path } });
  });
  await page.route("**/storage/v1/object/survey-files/**", route => {
    uploaded.push(new URL(route.request().url()).pathname);
    return route.fulfill({ json: { Key: path } });
  });
  const pdf = { name: "plan.PDF", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") };
  await page.goto(`/form/${formId}`);
  await chooseFiles(page, [pdf, "photo.png"]);
  const error = page.locator(".sd-question__erbox");
  await expect(error).toContainText("photo.png");
  await expect(error).toContainText(".pdf, .doc, .docx");
  expect(reserved).toEqual([]);
  expect(uploaded).toEqual([]);

  await chooseFiles(page, [pdf]);
  await expect(page.locator(".sd-file__preview-item")).toContainText(pdf.name);
  await expect(error).toHaveCount(0);
  expect(reserved).toEqual([pdf.name]);
  expect(uploaded).toHaveLength(1);
});

test("shows a reservation error returned by the server without uploading the file", async ({ page }) => {
  const { formId } = await openSurveyApp(page, { responseCount: 0, elements: [
    { type: "file", name: "attachment", title: "Файл", acceptedTypes: "image/*" },
  ] });
  const uploads: string[] = [];
  const reason = "Тип файла не разрешён автором вопроса";
  // The server can reject a file when the author has changed the format since the form was loaded.
  await page.route("**/functions/v1/form-admin", route => route.fulfill({ status: 400, json: { error: reason } }));
  await page.route("**/storage/v1/object/survey-files/**", route => {
    uploads.push(route.request().url());
    return route.fulfill({ json: {} });
  });
  await page.goto(`/form/${formId}`);
  await chooseFiles(page, ["photo.png"]);
  await expect(page.locator(".sd-question__erbox")).toContainText(reason);
  expect(uploads).toEqual([]);
});

test("editing deletes new uploads immediately and saved attachments only after commit", async ({ page }) => {
  const { formId, form, pageErrors } = await openSurveyApp(page, { responseCount: 0, elements: [
    { type: "file", name: "files", title: "Файлы", allowMultiple: true, needConfirmRemoveFile: false },
  ] });
  Object.assign(form, { allow_response_editing: true });
  const savedPath = `public/${formId}/10000000-0000-4000-8000-000000000001.png`;
  const newPath = `public/${formId}/10000000-0000-4000-8000-000000000002.png`;
  const deleted: string[] = [];
  let committed = false;
  await page.route("**/rest/v1/rpc/get_form_response_status", route => route.fulfill({ json: [{
    response_id: "30000000-0000-4000-8000-000000000001", response_editable: true,
    response_data: { files: [{ name: "saved.png", content: savedPath }] },
  }] }));
  await page.route("**/rest/v1/rpc/update_form_response", route => {
    committed = true;
    return route.fulfill({ json: [{ response_id: "30000000-0000-4000-8000-000000000001", response_data: route.request().postDataJSON().p_data }] });
  });
  await page.route("**/functions/v1/form-admin", route => {
    const body = route.request().postDataJSON();
    if (body.action === "reserve-upload") return route.fulfill({ json: { path: newPath } });
    if (body.action === "restore-upload") return route.fulfill({ json: { signedUrl: `/storage/v1/object/sign/survey-files/${body.path}?token=fresh` } });
    expect(body.action).toBe("delete-upload");
    if (body.path === savedPath) expect(committed).toBe(true);
    deleted.push(body.path);
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/storage/v1/object/**", route => route.request().method() === "GET"
    ? route.fulfill({ contentType: "image/png", body: png }) : route.fulfill({ json: { Key: newPath } }));
  await page.goto(`/form/${formId}`);
  await page.getByRole("button", { name: "Редактировать ответ", exact: true }).click();
  await expect(page.locator(".sd-file img")).toHaveCount(1);
  await chooseFiles(page, ["new.png"]);
  await expect(page.locator(".sd-file img")).toHaveCount(2);
  await page.locator(".sd-file__preview-item").filter({ hasText: "new.png" }).locator(".sd-context-btn").click();
  await expect.poll(() => deleted).toEqual([newPath]);
  await page.locator(".sd-file__preview-item").filter({ hasText: "saved.png" }).locator(".sd-context-btn").click();
  await expect(page.locator(".sd-file img")).toHaveCount(0);
  expect(deleted).toEqual([newPath]);
  await page.getByRole("button", { name: "Сохранить изменения", exact: true }).click();
  await expect.poll(() => deleted).toEqual([newPath, savedPath]);
  await expect(page.getByRole("button", { name: "Редактировать ответ", exact: true })).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("an expired upload restored from a draft names the file and allows replacement", async ({ page }) => {
  const { formId } = await openSurveyApp(page, { responseCount: 0, elements: [{ type: "file", name: "file", title: "Файл", ...{ needConfirmRemoveFile: false } }] });
  await page.route("**/functions/v1/form-admin", route => {
    const body = route.request().postDataJSON();
    if (body.action === "reserve-upload") return route.fulfill({ json: { path: `public/${formId}/${crypto.randomUUID()}.png` } });
    if (body.action === "restore-upload") return route.fulfill({ status: 410, json: { error: "Файл больше недоступен. Прикрепите его заново." } });
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/storage/v1/object/**", route => route.fulfill({ json: { Key: "uploaded" } }));
  await page.goto(`/form/${formId}`);
  await chooseFiles(page, ["expired.png"]);
  await expect(page.locator(".sd-file img")).toBeVisible();
  await page.reload();
  await expect(page.locator(".survey-renderer > [role=alert]")).toContainText("expired.png");
  await expect(page.locator(".survey-renderer > [role=alert]")).toContainText("Прикрепите его заново");
  await chooseFiles(page, ["replacement.png"]);
  await expect(page.locator(".sd-file img")).toBeVisible();
  await expect(page.locator(".survey-renderer > [role=alert]")).toHaveCount(0);
});

async function chooseFiles(page: Page, files: (string | ReturnType<typeof file>)[]) {
  const chooser = page.waitForEvent("filechooser");
  await page.locator(".sd-file label[for]").click();
  await (await chooser).setFiles(files.map(item => typeof item === "string" ? file(item) : item));
}

test("public file upload recovers from failed deletion and upload without refreshing", async ({ page }) => {
  const { formId, pageErrors } = await openSurveyApp(page, { responseCount: 0, elements: [
    { type: "file", name: "attachment", title: "Загрузите файл", needConfirmRemoveFile: false },
  ] });
  const uploads: string[] = [];
  let failUpload = false;
  let releaseDeletion!: () => void;
  const deletionGate = new Promise<void>(resolve => { releaseDeletion = resolve; });
  let deletionStarted = false;
  await page.route("**/functions/v1/form-admin", async route => {
    const payload = route.request().postDataJSON();
    if (payload.action === "restore-upload") return route.fulfill({ json: { signedUrl: `/storage/v1/object/sign/survey-files/${payload.path}?token=restored` } });
    if (payload.action === "reserve-upload") return route.fulfill({ json: { path: `public/${payload.formId}/${crypto.randomUUID()}${payload.extension}` } });
    expect(route.request().postDataJSON().action).toBe("delete-upload");
    deletionStarted = true;
    await deletionGate;
    await route.fulfill({ status: 503, json: { error: "Storage temporarily unavailable" } });
  });
  await page.route("**/storage/v1/object/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/object/sign/")) {
      if (route.request().method() === "POST") return route.fulfill({ json: { signedURL: `${path.replace("/storage/v1", "")}?token=test` } });
      expect(path.split("/object/")[0]).toBe(uploads[0].split("/object/")[0]);
      return route.fulfill({ contentType: "image/png", body: png });
    }
    expect(path).toContain(`/object/survey-files/public/${formId}/`);
    if (failUpload) return route.fulfill({ status: 503, json: { message: "Upload unavailable", statusCode: "503" } });
    uploads.push(path);
    return route.fulfill({ json: { Key: path.split("/object/")[1] } });
  });
  await page.goto(`/form/${formId}`);
  const choose = page.locator(".sd-file label[for]");
  const preview = page.locator(".sd-file img");
  await expect(choose).toBeVisible();
  await chooseFiles(page, ["first.png"]);
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute("src", /^data:image\/png;base64,/);

  // Replacing a file must finish while deletion of the old object is still pending.
  await chooseFiles(page, ["second.png"]);
  await expect.poll(() => deletionStarted).toBe(true);
  await expect.poll(() => uploads.length).toBe(2);
  await expect(choose).toBeVisible();
  releaseDeletion();
  await expect(preview).toHaveAttribute("src", /^data:image\/png;base64,/);

  failUpload = true;
  await chooseFiles(page, ["failed.png"]);
  await expect(page.locator(".sd-question__erbox")).toContainText("Не удалось загрузить файл");
  await expect(choose).toBeVisible();
  failUpload = false;
  await chooseFiles(page, ["retry.png"]);
  await expect.poll(() => uploads.length).toBe(3);
  await expect(preview).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect(choose).toBeVisible();
  // Reload keeps the uploaded path and restores a preview without uploading again.
  await page.reload();
  await expect(choose).toBeVisible();
  await expect(preview).toBeVisible();
  await expect(page.locator(".sd-file")).toContainText("retry.png");
  expect(uploads).toHaveLength(3);
  await chooseFiles(page, ["after-reload.png"]);
  await expect(preview).toHaveAttribute("src", /^data:image\/png;base64,/);
  expect(pageErrors).toEqual([]);
});

test("removing one of several public files preserves the other attachment", async ({ page }) => {
  const { formId, pageErrors } = await openSurveyApp(page, { responseCount: 0, pages: [
    { name: "intro", elements: [{ type: "text", name: "name", title: "Имя" }] },
    { name: "files", elements: [{ type: "file", name: "attachments", title: "Файлы", ...{ allowMultiple: true, needConfirmRemoveFile: false } }] },
  ] });
  const uploads: string[] = [];
  const deleted: string[] = [];
  await page.route("**/functions/v1/form-admin", async route => {
    const payload = route.request().postDataJSON();
    if (payload.action === "restore-upload") return route.fulfill({ json: { signedUrl: `/storage/v1/object/sign/survey-files/${payload.path}?token=restored` } });
    if (payload.action === "reserve-upload") return route.fulfill({ json: { path: `public/${payload.formId}/${crypto.randomUUID()}${payload.extension}` } });
    const body = route.request().postDataJSON();
    expect(body.action).toBe("delete-upload");
    deleted.push(body.path);
    return route.fulfill({ json: { success: true } });
  });
  await page.route("**/storage/v1/object/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/object/sign/")) {
      if (route.request().method() === "POST") return route.fulfill({ json: { signedURL: `${path.replace("/storage/v1", "")}?token=test` } });
      return route.fulfill({ contentType: "image/png", body: png });
    }
    uploads.push(path.split("/object/survey-files/")[1]);
    return route.fulfill({ json: { Key: path.split("/object/")[1] } });
  });
  await page.goto(`/form/${formId}`);
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  await chooseFiles(page, ["remove.png", "keep.png"]);
  await expect(page.locator(".sd-file img")).toHaveCount(2);
  await page.locator(".sd-file__preview-item").filter({ hasText: "remove.png" }).locator(".sd-context-btn").click();
  await expect.poll(() => deleted).toEqual([uploads[0]]);
  await expect(page.locator(".sd-file img")).toHaveCount(1);
  await expect(page.locator(".sd-file")).toContainText("keep.png");
  await page.reload();
  await expect(page.locator(".sd-file label[for]")).toBeVisible();
  await expect(page.locator(".sd-file img")).toHaveCount(1);
  await expect(page.locator(".sd-file")).toContainText("keep.png");
  expect(uploads).toHaveLength(2);
  expect(pageErrors).toEqual([]);
});

test("anonymous file previews and downloads work when private Storage denies reads", async ({ page }) => {
  const { formId, pageErrors } = await openSurveyApp(page, { responseCount: 0, pages: [
    { name: "files", elements: [{ type: "file", name: "attachments", title: "Файлы", ...{ allowMultiple: true, needConfirmRemoveFile: false } }] },
    { name: "next", elements: [{ type: "text", name: "comment", title: "Комментарий" }] },
  ] });
  await page.evaluate(() => localStorage.clear());
  const uploads: string[] = [];
  const readRequests: string[] = [];
  const deleted: string[] = [];
  await page.route("**/storage/v1/object/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("/object/sign/")) {
      readRequests.push(path);
      return route.fulfill({ status: 400, json: { message: "Object not found", statusCode: "404" } });
    }
    expect(path).toContain(`/object/survey-files/public/${formId}/`);
    uploads.push(path.split("/object/survey-files/")[1]);
    return route.fulfill({ json: { Key: path.split("/object/")[1] } });
  });
  await page.route("**/functions/v1/form-admin", async route => {
    const payload = route.request().postDataJSON();
    if (payload.action === "restore-upload") return route.fulfill({ json: { signedUrl: `/storage/v1/object/sign/survey-files/${payload.path}?token=restored` } });
    if (payload.action === "reserve-upload") return route.fulfill({ json: { path: `public/${payload.formId}/${crypto.randomUUID()}${payload.extension}` } });
    deleted.push(route.request().postDataJSON().path);
    return route.fulfill({ json: { success: true } });
  });
  const pdf = { name: "report.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\npreview test\n") };
  const docx = { name: "answer.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from([0x50, 0x4b, 3, 4, 0, 255]) };
  await page.goto(`/form/${formId}`);
  const chooser = page.waitForEvent("filechooser");
  await page.locator(".sd-file label[for]").click();
  await (await chooser).setFiles([pdf, docx]);
  await expect(page.locator(".sd-file__preview-item")).toHaveCount(2);
  await expect(page.locator(".sd-file")).toContainText(pdf.name);
  await expect(page.locator(".sd-file")).toContainText(docx.name);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: docx.name, exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(docx.name);
  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream!) chunks.push(chunk);
  expect(Buffer.concat(chunks)).toEqual(docx.buffer);

  await chooseFiles(page, ["photo.png"]);
  await expect(page.locator(".sd-file__preview-item")).toHaveCount(3);
  await expect(page.locator(".sd-file img")).toHaveAttribute("src", /^data:image\/png;base64,/);
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  await page.getByRole("button", { name: "Назад", exact: true }).click();
  await expect(page.locator(".sd-file__preview-item")).toHaveCount(3);
  await page.locator(".sd-file__preview-item").filter({ hasText: pdf.name }).locator(".sd-context-btn").click();
  await expect(page.locator(".sd-file__preview-item")).toHaveCount(2);
  await expect.poll(() => deleted).toEqual([uploads[0]]);

  let submitted: Record<string, unknown> | undefined;
  await page.route("**/rest/v1/rpc/submit_form_response", async route => {
    submitted = route.request().postDataJSON().p_data;
    return route.fulfill({ json: { status: "submitted", response_id: "response-test", response_data: submitted, response_editable: false } });
  });
  await page.getByRole("button", { name: "Далее", exact: true }).click();
  await page.getByRole("button", { name: "Отправить", exact: true }).click();
  await expect.poll(() => submitted).toEqual({ attachments: [
    { name: docx.name, type: docx.mimeType, content: uploads[1] },
    { name: "photo.png", type: "image/png", content: uploads[2] },
  ] });
  expect(readRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});
