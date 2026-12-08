import { act, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SurveyFormRenderer } from "./SurveyFormRenderer";
import { SUPABASE_URL } from "../../shared/config/env";

const {
  componentCollectionAdd,
  componentCollectionGetByName,
  createdModels,
  createdModelSchemas,
  downloadEventsDuringDataAssignment,
  includeUIStateEvent,
  mutateAsync,
  updateMutateAsync,
  registeredCustomQuestionTypes,
  getStoragePathFromSurveyFileValue,
  getStoragePathsFromResponseData,
  preparePersonalResponseUploads,
  removeFileFromStorage,
  resolveSurveyFileValueContent,
  uploadFileToStorage,
  showToast,
} = vi.hoisted(() => {
  const registeredCustomQuestionTypes = new Set<string>();
  const componentCollectionAdd = vi.fn((definition: { name: string }) => {
    registeredCustomQuestionTypes.add(definition.name);
  });
  const componentCollectionGetByName = vi.fn((name: string) =>
    registeredCustomQuestionTypes.has(name) ? { name } : undefined,
  );

  return {
    componentCollectionAdd,
    componentCollectionGetByName,
    createdModels: [] as Array<Record<string, unknown>>,
    createdModelSchemas: [] as Array<Record<string, unknown>>,
    downloadEventsDuringDataAssignment: [] as unknown[],
    includeUIStateEvent: { current: true },
    mutateAsync: vi.fn().mockRejectedValue(new Error("api failed")),
    updateMutateAsync: vi.fn().mockRejectedValue(new Error("api failed")),
    registeredCustomQuestionTypes,
    getStoragePathFromSurveyFileValue: vi.fn(),
    getStoragePathsFromResponseData: vi.fn((): string[] => []),
    preparePersonalResponseUploads: vi.fn(),
    removeFileFromStorage: vi.fn(),
    resolveSurveyFileValueContent: vi.fn(),
    uploadFileToStorage: vi.fn(),
    showToast: vi.fn(),
  };
});

class FakeSurveyEvent<T = unknown> {
  private handlers: Array<(sender: T, options: unknown) => void | Promise<void>> = [];

  add(handler: (sender: T, options: unknown) => void | Promise<void>) {
    this.handlers.push(handler);
  }

  remove(handler: (sender: T, options: unknown) => void | Promise<void>) {
    this.handlers = this.handlers.filter((item) => item !== handler);
  }

  async fire(sender: T, options?: unknown) {
    await Promise.all(this.handlers.map((handler) => handler(sender, options)));
  }
}

vi.mock("survey-core", () => ({
  ComponentCollection: {
    Instance: {
      add: componentCollectionAdd,
      getCustomQuestionByName: componentCollectionGetByName,
    },
  },
  Serializer: {
    getProperty: vi.fn(),
  },
  surveyLocalization: {
    defaultLocale: "en",
  },
  Model: class {
    locale = "ru";
    completeText = "";
    completedHtml = "";
    private dataValue: Record<string, unknown> = {};
    fitToContainer = true;
    readOnly = false;
    showCompleteButton = true;
    showNavigationButtons = true;
    currentPageNo = 0;
    uiState: Record<string, unknown> = {};
    questionNames: string[] = [];
    schema: Record<string, unknown> & { pages?: Array<{ elements?: Array<{ type: string; name: string }> }> };
    onCompleting = new FakeSurveyEvent();
    onUploadFiles = new FakeSurveyEvent();
    onDownloadFile = new FakeSurveyEvent();
    onClearFiles = new FakeSurveyEvent();
    onQuestionCreated = new FakeSurveyEvent();
    onAfterRenderQuestion = new FakeSurveyEvent();
    onOpenDropdownMenu = new FakeSurveyEvent();
    onProcessHtml = new FakeSurveyEvent();
    onNavigateToUrl = new FakeSurveyEvent();
    onValueChanged = new FakeSurveyEvent();
    onCurrentPageChanged = new FakeSurveyEvent();
    onUIStateChanged = includeUIStateEvent.current ? new FakeSurveyEvent() : undefined;
    doComplete = vi.fn();
    clear = vi.fn();
    dispose = vi.fn(() => { this.currentPageNo = -1; });
    applyTheme = vi.fn();
    getAllQuestions = vi.fn(() => []);

    constructor(schema: Record<string, unknown> & { pages?: Array<{ elements?: Array<{ type: string; name: string }> }> }) {
      this.schema = schema;
      createdModels.push(this as unknown as Record<string, unknown>);
      createdModelSchemas.push(schema);
      const builtInQuestionTypes = new Set(["text", "comment", "radiogroup", "checkbox", "dropdown"]);
      this.questionNames =
        schema.pages?.flatMap((page) =>
          (page.elements ?? [])
            .filter((question) => builtInQuestionTypes.has(question.type) || registeredCustomQuestionTypes.has(question.type))
            .map((question) => question.name),
        ) ?? [];
    }

    get data() {
      return this.dataValue;
    }

    set data(nextData: Record<string, unknown>) {
      this.dataValue = nextData;
      const fileQuestionNames =
        this.schema.pages?.flatMap((page) =>
          (page.elements ?? []).filter((question) => question.type === "file"
            && (!("showPreview" in question) || question.showPreview !== false)).map((question) => question.name),
        ) ?? [];

      fileQuestionNames.forEach((questionName) => {
        const value = nextData[questionName];
        const fileValues = Array.isArray(value) ? value : value ? [value] : [];
        fileValues.forEach((fileValue) => {
          void this.onDownloadFile.fire(this, {
            fileValue,
            callback: (_status: string, data: unknown) => {
              downloadEventsDuringDataAssignment.push(data);
            },
          });
        });
      });
    }
  },
}));

vi.mock("survey-react-ui", () => ({
  Survey: ({
    model,
  }: {
    model: {
      completeText: string;
      completedHtml: string;
      data: Record<string, unknown>;
      questionNames: string[];
      showCompleteButton: boolean;
      showNavigationButtons: boolean;
      onCompleting: { fire: (arg: unknown, options: unknown) => Promise<void> };
    };
  }) => {
    const [isCompleted, setIsCompleted] = useState(false);

    if (isCompleted) {
      return <div data-testid="survey-complete-page" dangerouslySetInnerHTML={{ __html: model.completedHtml }} />;
    }

    return (
      <div>
      <div data-testid="survey-question-names">{model.questionNames.join(",")}</div>
      <div className="sd-body__navigation">
        {model.showNavigationButtons && <button className="sd-navigation__prev-btn">Назад</button>}
        {model.showNavigationButtons && <button className="sd-navigation__next-btn">Далее</button>}
        {model.showCompleteButton && (
          <button
            className="sd-btn sd-btn--action"
            onClick={async () => {
              model.data = { email: "a@b.com" };
              const options = { allowComplete: true, allow: true };
              await model.onCompleting.fire(model, options);
              if (options.allowComplete && options.allow) {
                setIsCompleted(true);
              }
            }}
          >
            {model.completeText || "Отправить"}
          </button>
        )}
      </div>
      </div>
    );
  },
}));

vi.mock("../submit-response/useSubmitResponse", () => ({
  useSubmitResponseMutation: () => ({
    mutateAsync,
  }),
  useUpdateResponseMutation: () => ({
    mutateAsync: updateMutateAsync,
  }),
}));

vi.mock("../../app/providers/ToastProvider", () => ({
  useToast: () => ({
    showToast,
  }),
}));

vi.mock("../../shared/api/storage", () => ({
  MAX_STORAGE_FILE_SIZE_BYTES: 50 * 1024 * 1024,
  MAX_STORAGE_FILE_SIZE_MB: 50,
  getStoragePathFromSurveyFileValue,
  getStoragePathsFromResponseData,
  preparePersonalResponseUploads,
  removeFileFromStorage,
  resolveSurveyFileValueContent,
  uploadFileToStorage,
}));

describe("SurveyFormRenderer", () => {
  it("coalesces draft writes and flushes pending data on pagehide and unmount", async () => {
    vi.useFakeTimers();
    const view = render(<SurveyFormRenderer formId="form-1" respondentId="user-1" schema={{ pages: [{ elements: [{ type: "text", name: "email" }] }] }} />);
    const model = createdModels[0] as unknown as { data: Record<string, unknown>; currentPageNo: number; onValueChanged: FakeSurveyEvent; onUIStateChanged: FakeSurveyEvent };
    const write = vi.spyOn(Storage.prototype, "setItem");
    const draftKey = "survey-response:draft:user-1:form-1";
    const writes = () => write.mock.calls.filter(([key]) => key === draftKey).length;
    try {
      for (let i = 0; i < 10; i++) {
        model.data = { email: `answer-${i}` };
        await model.onValueChanged.fire(model);
        await model.onUIStateChanged.fire(model);
      }
      expect(writes()).toBe(0);
      await vi.advanceTimersByTimeAsync(300);
      expect(writes()).toBe(1);
      expect(JSON.parse(sessionStorage.getItem(draftKey)!)).toMatchObject({ data: { email: "answer-9" } });
      model.data = { email: "leaving" };
      await model.onValueChanged.fire(model);
      window.dispatchEvent(new Event("pagehide"));
      expect(JSON.parse(sessionStorage.getItem(draftKey)!)).toMatchObject({ data: { email: "leaving" } });
      model.currentPageNo = 1;
      model.data = { email: "unmounting" };
      await model.onValueChanged.fire(model);
      view.unmount();
      expect(JSON.parse(sessionStorage.getItem(draftKey)!)).toMatchObject({ data: { email: "unmounting" }, currentPageNo: 1 });
      const finalWrites = writes();
      await vi.advanceTimersByTimeAsync(1000);
      expect(writes()).toBe(finalWrites);
    } finally {
      view.unmount();
      write.mockRestore();
      vi.useRealTimers();
    }
  });

  it("cancels pending writes on submission without resurrecting a completed draft", async () => {
    vi.useFakeTimers();
    mutateAsync.mockResolvedValueOnce({ status: "submitted", responseId: "saved", data: {}, editable: false });
    const view = render(<SurveyFormRenderer formId="form-1" respondentId="user-1" schema={{ pages: [{ elements: [{ type: "text", name: "email" }] }] }} />);
    const model = createdModels[0] as unknown as { data: Record<string, unknown>; onValueChanged: FakeSurveyEvent; onCompleting: FakeSurveyEvent };
    try {
      model.data = { email: "submitted" };
      await model.onValueChanged.fire(model);
      await model.onCompleting.fire(model, { allowComplete: true, allow: true });
      view.unmount();
      await vi.advanceTimersByTimeAsync(1000);
      expect(sessionStorage.getItem("survey-response:draft:user-1:form-1")).toBeNull();
    } finally { view.unmount(); vi.useRealTimers(); }
  });

  it("discards a pending draft when the server supplies an existing response", async () => {
    vi.useFakeTimers();
    const schema = { pages: [{ elements: [{ type: "text", name: "email" }] }] };
    const view = render(<SurveyFormRenderer formId="form-1" respondentId="user-1" schema={schema} />);
    const model = createdModels[0] as unknown as { data: Record<string, unknown>; onValueChanged: FakeSurveyEvent };
    try {
      model.data = { email: "pending" };
      await model.onValueChanged.fire(model);
      view.rerender(<SurveyFormRenderer formId="form-1" respondentId="user-1" schema={schema} existingResponse={{ responseId: "existing", data: {}, editable: false }} />);
      await vi.advanceTimersByTimeAsync(1000);
      view.unmount();
      expect(sessionStorage.getItem("survey-response:draft:user-1:form-1")).toBeNull();
    } finally { view.unmount(); vi.useRealTimers(); }
  });
  beforeEach(() => {
    createdModels.length = 0;
    createdModelSchemas.length = 0;
    downloadEventsDuringDataAssignment.length = 0;
    registeredCustomQuestionTypes.clear();
    showToast.mockClear();
    mutateAsync.mockClear();
    updateMutateAsync.mockClear();
    componentCollectionAdd.mockClear();
    componentCollectionGetByName.mockClear();
    getStoragePathFromSurveyFileValue.mockReset();
    getStoragePathsFromResponseData.mockReset();
    getStoragePathsFromResponseData.mockReturnValue([]);
    preparePersonalResponseUploads.mockReset();
    removeFileFromStorage.mockReset();
    resolveSurveyFileValueContent.mockReset();
    uploadFileToStorage.mockReset();
    mutateAsync.mockRejectedValue(new Error("api failed"));
    includeUIStateEvent.current = true;
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it("shows error toast when API submission fails", async () => {
    render(<SurveyFormRenderer formId="form-1" schema={{ pages: [] }} />);

    await userEvent.click(screen.getByRole("button", { name: "Отправить" }));

    await waitFor(() => {
      expect(showToast).toHaveBeenCalledWith(expect.any(String), "error");
    });
  });

  it("shows the server duplicate message and edits the saved browser response when allowed", async () => {
    mutateAsync.mockResolvedValueOnce({
      status: "already_submitted",
      responseId: "response-1",
      data: { email: "saved@example.com" },
      editable: true,
    });
    updateMutateAsync.mockResolvedValueOnce({
      responseId: "response-1",
      data: { email: "a@b.com" },
    });

    render(
      <SurveyFormRenderer
        formId="form-1"
        allowResponseEditing
        schema={{ pages: [{ elements: [{ type: "text", name: "email" }] }] }}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Отправить" }));

    expect(await screen.findByText("Вы уже отправляли ответ на эту форму.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Редактировать" }));

    expect(createdModels[0]).toMatchObject({ data: { email: "saved@example.com" } });
    await userEvent.click(screen.getByRole("button", { name: "Сохранить изменения" }));

    await waitFor(() => {
      expect(updateMutateAsync).toHaveBeenCalledWith(expect.objectContaining({
        responseId: "response-1",
        data: { email: "a@b.com" },
      }));
    });
    expect(await screen.findByText("Спасибо за Ваш ответ!")).toBeInTheDocument();
  });

  it("shows the completion message after the first successful submission", async () => {
    mutateAsync.mockResolvedValueOnce({
      status: "submitted",
      responseId: "response-1",
      data: { email: "a@b.com" },
      editable: true,
    });

    render(<SurveyFormRenderer formId="form-1" schema={{ pages: [] }} allowResponseEditing />);

    await userEvent.click(screen.getByRole("button", { name: "Отправить" }));

    expect(await screen.findByText("Спасибо за Ваш ответ!")).toBeInTheDocument();
    expect(createdModels[0]).toMatchObject({ showCompletePage: true });
    expect(screen.queryByText("Вы уже отправляли ответ на эту форму.")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Редактировать" }));
    expect(createdModels[0]).toMatchObject({ data: { email: "a@b.com" }, completeText: "Сохранить изменения" });
    expect(screen.queryByRole("button", { name: "Редактировать" })).not.toBeInTheDocument();
  });

  it("shows an existing response before the form and only offers editing when enabled", async () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        allowResponseEditing
        existingResponse={{
          responseId: "response-1",
          data: { email: "saved@example.com" },
          editable: true,
        }}
        schema={{ pages: [{ elements: [{ type: "text", name: "email" }] }] }}
      />,
    );

    expect(screen.getByText("Вы уже отправляли ответ на эту форму.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Отправить" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Редактировать" }));

    expect(createdModels[0]).toMatchObject({ data: { email: "saved@example.com" } });
    expect(screen.getByRole("button", { name: "Сохранить изменения" })).toBeInTheDocument();
  });

  it("does not show editing for an existing response when response editing is disabled", () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        existingResponse={{ responseId: "response-1", data: {}, editable: false }}
        schema={{ pages: [] }}
      />,
    );

    expect(screen.getByText("Вы уже отправляли ответ на эту форму.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Редактировать" })).not.toBeInTheDocument();
  });

  it("keeps interactive mode editable with submit and draft side effects enabled", async () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        respondentId="user-1"
        renderMode="interactive"
        schema={{
          pages: [{ name: "page1", elements: [{ type: "text", name: "email", title: "Email" }] }],
        }}
      />,
    );

    const model = createdModels[0] as {
      data: Record<string, unknown>;
      readOnly: boolean;
      showCompleteButton: boolean;
      showNavigationButtons: boolean;
      onValueChanged: { fire: (sender: unknown, options?: unknown) => Promise<void> };
      onCompleting: { fire: (sender: unknown, options: unknown) => Promise<void> };
    };

    expect(model.readOnly).toBe(false);
    expect(model.showNavigationButtons).toBe(true);
    expect(model.showCompleteButton).toBe(true);

    model.data = { email: "draft@example.com" };
    await model.onValueChanged.fire(model);

    await waitFor(() => {
      expect(JSON.parse(window.sessionStorage.getItem("survey-response:draft:user-1:form-1") ?? "{}")).toMatchObject({
        data: { email: "draft@example.com" },
        submissionId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      });
    });

    await model.onCompleting.fire(model, { allowComplete: true, allow: true });

    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
      formId: "form-1",
      submissionId: expect.stringMatching(/^[0-9a-f-]{36}$/i),
    }));
  });

  it("renders dashboard preview mode with navigation buttons but without submit or draft side effects", async () => {
    window.sessionStorage.setItem(
      "survey-response:draft:user-1:form-1",
      JSON.stringify({
        data: { email: "saved@example.com" },
        currentPageNo: 1,
        updatedAt: new Date().toISOString(),
      }),
    );

    render(
      <SurveyFormRenderer
        formId="form-1"
        respondentId="user-1"
        renderMode="preview-navigable"
        initialData={{ email: "response@example.com" }}
        initialPageNo={1}
        schema={{
          pages: [
            { name: "page1", elements: [{ type: "text", name: "email", title: "Email" }] },
            { name: "page2", elements: [{ type: "text", name: "name", title: "Имя" }] },
          ],
        }}
      />,
    );

    const model = createdModels[0] as {
      data: Record<string, unknown>;
      readOnly: boolean;
      showCompleteButton: boolean;
      showNavigationButtons: boolean;
      currentPageNo: number;
      onValueChanged: { fire: (sender: unknown, options?: unknown) => Promise<void> };
      onCompleting: { fire: (sender: unknown, options: unknown) => Promise<void> };
    };

    expect(model.data).toEqual({ email: "response@example.com" });
    expect(model.currentPageNo).toBe(1);
    expect(model.readOnly).toBe(true);
    expect(model.showNavigationButtons).toBe(true);
    expect(model.showCompleteButton).toBe(true);
    expect(screen.getByRole("button", { name: "Далее" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Завершить" })).toBeInTheDocument();

    model.data = { email: "changed@example.com" };
    await model.onValueChanged.fire(model);
    await userEvent.click(screen.getByRole("button", { name: "Завершить" }));

    expect(window.sessionStorage.getItem("survey-response:draft:user-1:form-1")).toContain("saved@example.com");
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("renders builder preview like an editable respondent form without submit or draft side effects", async () => {
    render(
      <SurveyFormRenderer
        formId="__builder_preview__"
        renderMode="preview-interactive"
        schema={{
          pages: [
            { name: "page1", elements: [{ type: "text", name: "email", title: "Email" }] },
            { name: "page2", elements: [{ type: "text", name: "name", title: "Имя" }] },
          ],
        }}
      />,
    );

    const model = createdModels[0] as {
      data: Record<string, unknown>;
      readOnly: boolean;
      showCompleteButton: boolean;
      showNavigationButtons: boolean;
      onValueChanged: { fire: (sender: unknown, options?: unknown) => Promise<void> };
    };

    expect(model).toMatchObject({
      readOnly: false,
      showNavigationButtons: true,
      showCompleteButton: true,
    });
    expect(screen.getByRole("button", { name: "Далее" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Отправить" })).toBeInTheDocument();

    model.data = { email: "preview@example.com" };
    await model.onValueChanged.fire(model);
    await userEvent.click(screen.getByRole("button", { name: "Отправить" }));

    expect(mutateAsync).not.toHaveBeenCalled();
    expect(window.sessionStorage.length).toBe(0);
  });

  it("keeps readonly navigable previews without a complete button", () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        renderMode="readonly-navigable"
        schema={{
          pages: [
            { name: "page1", elements: [{ type: "text", name: "email", title: "Email" }] },
            { name: "page2", elements: [{ type: "text", name: "name", title: "Имя" }] },
          ],
        }}
      />,
    );

    expect(createdModels[0]).toMatchObject({
      readOnly: true,
      showNavigationButtons: true,
      showCompleteButton: false,
    });
    expect(screen.getByRole("button", { name: "Далее" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Завершить" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Отправить" })).not.toBeInTheDocument();
  });

  it("keeps legacy isPreview compatible with dashboard preview mode", () => {
    render(<SurveyFormRenderer formId="form-1" schema={{ pages: [] }} isPreview />);

    expect(createdModels[0]).toMatchObject({
      readOnly: true,
      showNavigationButtons: true,
      showCompleteButton: true,
    });
    expect(screen.getByRole("button", { name: "Завершить" })).toBeInTheDocument();
  });

  it("renders readonly static previews on the first page without navigation or submit", () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        renderMode="readonly-static"
        initialPageNo={2}
        schema={{
          pages: [
            { name: "page1", elements: [] },
            { name: "page2", elements: [] },
            { name: "page3", elements: [] },
          ],
        }}
      />,
    );

    expect(createdModels[0]).toMatchObject({
      readOnly: true,
      showNavigationButtons: false,
      showCompleteButton: false,
      currentPageNo: 0,
    });
  });

  it("keeps file download callbacks available in readonly navigable previews", async () => {
    const callback = vi.fn();
    resolveSurveyFileValueContent.mockResolvedValue("file-content");

    render(
      <SurveyFormRenderer
        formId="form-1"
        renderMode="readonly-navigable"
        schema={{
          pages: [{ name: "page1", elements: [{ type: "file", name: "attachment", title: "Файл" }] }],
        }}
      />,
    );

    const model = createdModels[0] as {
      onDownloadFile: { fire: (sender: unknown, options: unknown) => Promise<void> };
    };

    await model.onDownloadFile.fire(model, { fileValue: { content: "public/form-1/file.txt" }, callback });

    expect(resolveSurveyFileValueContent).toHaveBeenCalledWith({ content: "public/form-1/file.txt" }, expect.objectContaining({ allowAnonymous: false, restoreDraft: false, browserId: expect.any(String) }));
    expect(callback).toHaveBeenCalledWith("success", "file-content");
  });

  it("registers file download callbacks before loading initial response data", async () => {
    resolveSurveyFileValueContent.mockResolvedValue("data:application/octet-stream;base64,UEsDBA==");

    render(
      <SurveyFormRenderer
        formId="form-1"
        renderMode="readonly-navigable"
        initialData={{
          attachment: [{ name: "answer.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", content: "public/form-1/file.xlsx" }],
        }}
        schema={{
          pages: [{ name: "page1", elements: [{ type: "file", name: "attachment", title: "Файл" }] }],
        }}
      />,
    );

    await waitFor(() => {
      expect(resolveSurveyFileValueContent).toHaveBeenCalledWith({
        name: "answer.xlsx",
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content: "public/form-1/file.xlsx",
      }, expect.objectContaining({ allowAnonymous: false, restoreDraft: false, browserId: expect.any(String) }));
    });
    expect(downloadEventsDuringDataAssignment).toEqual(["data:application/octet-stream;base64,UEsDBA=="]);
  });

  it("keeps file previews connected after a rerender of the same public survey", async () => {
    resolveSurveyFileValueContent.mockResolvedValue("data:text/plain;base64,aGVsbG8=");
    const schema = { pages: [{ elements: [{ type: "file", name: "attachment", title: "Файл" }] }] };
    const { rerender } = render(<SurveyFormRenderer formId="form-1" schema={schema} allowAnonymousUploads />);
    const model = createdModels[0] as {
      onDownloadFile: { fire: (sender: unknown, options: unknown) => Promise<void> };
    };
    rerender(<SurveyFormRenderer formId="form-1" schema={schema} allowAnonymousUploads />);
    expect(createdModels).toHaveLength(1);
    const callback = vi.fn();
    await model.onDownloadFile.fire(model, { fileValue: { content: "public/form-1/file.txt" }, callback });
    expect(callback).toHaveBeenCalledExactlyOnceWith("success", "data:text/plain;base64,aGVsbG8=");
    expect(resolveSurveyFileValueContent).toHaveBeenCalledWith({ content: "public/form-1/file.txt" }, expect.objectContaining({ allowAnonymous: true, restoreDraft: true, browserId: expect.any(String) }));
  });

  it("adds a submitting hook while the response is being sent", async () => {
    let resolveMutation!: () => void;
    mutateAsync.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveMutation = () => resolve({
            status: "submitted",
            responseId: "response-1",
            data: { email: "a@b.com" },
            editable: false,
          });
        }),
    );

    const { container } = render(<SurveyFormRenderer formId="form-1" schema={{ pages: [] }} />);

    await userEvent.click(screen.getByRole("button", { name: "Отправить" }));

    await waitFor(() => {
      expect(container.querySelector(".survey-renderer-submitting")).toBeInTheDocument();
    });

    resolveMutation();

    await waitFor(() => {
      expect(container.querySelector(".survey-renderer-submitting")).not.toBeInTheDocument();
    });
  });

  it("does not pass the shared default logo token into the SurveyJS model", () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          logo: "__APP_DEFAULT_CARD_LOGO__",
          logoWidth: "120px",
          logoHeight: "90px",
          logoFit: "contain",
          pages: [],
        }}
      />,
    );

    expect(createdModelSchemas[0]?.logo).not.toBe("__APP_DEFAULT_CARD_LOGO__");
  });

  it("resolves a managed custom logo token before creating the SurveyJS model", () => {
    const assetPath = "forms/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.png";

    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          logo: `__APP_SURVEY_ASSET__/${assetPath}`,
          pages: [],
        }}
      />,
    );

    expect(createdModelSchemas[0]?.logo).toBe(
      `${SUPABASE_URL}/storage/v1/object/public/survey-assets/${assetPath}`,
    );
  });

  it("uses completedHtml from schema when provided", () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          pages: [],
          completedHtml: "<div>Мой текст</div>",
        }}
      />,
    );

    expect(createdModels[createdModels.length - 1]?.completedHtml).toBe("<div>Мой текст</div>");
  });

  it("falls back to the default completedHtml for old schemas", () => {
    render(<SurveyFormRenderer formId="form-1" schema={{ pages: [] }} />);

    expect(String(createdModels[createdModels.length - 1]?.completedHtml)).toContain("Спасибо за Ваш ответ!");
  });

  it("registers custom SurveyJS question types before creating the public model", () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          pages: [
            {
              name: "page1",
              elements: [
                { type: "text", name: "school", title: "Школа" },
                { type: "phone", name: "phone", title: "Телефон" },
                { type: "email", name: "email", title: "Email" },
              ],
            },
          ],
        }}
      />,
    );

    expect(componentCollectionAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "phone",
        questionJSON: expect.objectContaining({
          type: "text",
          inputType: "tel",
        }),
      }),
    );
    expect(componentCollectionAdd).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "email",
        questionJSON: expect.objectContaining({
          type: "text",
          inputType: "email",
        }),
      }),
    );
    expect(screen.getByTestId("survey-question-names")).toHaveTextContent("school,phone,email");
  });

  it("restores a fresh respondent draft before the survey is rendered", () => {
    window.sessionStorage.setItem(
      "survey-response:draft:user-1:form-1",
      JSON.stringify({
        data: { email: "saved@example.com" },
        uiState: { questions: { email: { collapsed: true } } },
        currentPageNo: 1,
        updatedAt: new Date().toISOString(),
      }),
    );

    render(
      <SurveyFormRenderer
        formId="form-1"
        respondentId="user-1"
        schema={{
          pages: [
            { name: "page1", elements: [{ type: "text", name: "email", title: "Email" }] },
            { name: "page2", elements: [{ type: "text", name: "name", title: "Имя" }] },
          ],
        }}
      />,
    );

    const model = createdModels[0] as {
      data: Record<string, unknown>;
      currentPageNo: number;
      uiState: Record<string, unknown>;
    };

    expect(model.data).toEqual({ email: "saved@example.com" });
    expect(model.currentPageNo).toBe(1);
    expect(model.uiState).toEqual({ questions: { email: { collapsed: true } } });
  });

  it("saves respondent draft data and UI state in session storage when answers change", async () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        respondentId="user-1"
        schema={{
          pages: [{ name: "page1", elements: [{ type: "text", name: "email", title: "Email" }] }],
        }}
      />,
    );

    const model = createdModels[0] as {
      data: Record<string, unknown>;
      currentPageNo: number;
      uiState: Record<string, unknown>;
      onValueChanged: { fire: (sender: unknown, options?: unknown) => Promise<void> };
    };
    model.data = { email: "draft@example.com" };
    model.currentPageNo = 0;
    model.uiState = { questions: { email: { collapsed: false } } };

    await model.onValueChanged.fire(model);

    expect(window.localStorage.getItem("survey-response:draft:user-1:form-1")).toBeNull();
    await waitFor(() => {
      expect(JSON.parse(window.sessionStorage.getItem("survey-response:draft:user-1:form-1") ?? "{}")).toMatchObject({
        data: { email: "draft@example.com" },
        uiState: { questions: { email: { collapsed: false } } },
        currentPageNo: 0,
        updatedAt: expect.any(String),
      });
    });
  });

  it("keeps completed upload paths in drafts without inline bodies or signed tokens", async () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        respondentId="user-1"
        schema={{
          pages: [{ name: "page1", elements: [{ type: "file", name: "attachment", title: "Файл" }] }],
        }}
      />,
    );

    const model = createdModels[0] as {
      data: Record<string, unknown>;
      onValueChanged: { fire: (sender: unknown, options?: unknown) => Promise<void> };
    };
    model.data = {
      email: "draft@example.com",
      attachment: [{ name: "answer.txt", content: "public/form-1/file-id.txt" }],
      signedAttachment: [
        {
          name: "signed.txt",
          content: "https://storage.local/object/sign/survey-files/public/form-1/signed-id.txt?token=secret",
        },
      ],
      inlineAttachment: [{ name: "legacy.txt", content: "data:text/plain;base64,aGVsbG8=" }],
    };

    await model.onValueChanged.fire(model);

    await waitFor(() => expect(window.sessionStorage.getItem("survey-response:draft:user-1:form-1")).not.toBeNull());
    const storedDraft = JSON.parse(window.sessionStorage.getItem("survey-response:draft:user-1:form-1") ?? "{}") as {
      data?: Record<string, unknown>;
    };

    expect(storedDraft.data).toEqual({ email: "draft@example.com", attachment: [{ name: "answer.txt", content: "public/form-1/file-id.txt" }] });
  });

  it("keeps saving drafts when the installed SurveyJS runtime has no UI state event", async () => {
    includeUIStateEvent.current = false;

    render(
      <SurveyFormRenderer
        formId="form-1"
        respondentId="user-1"
        schema={{
          pages: [{ name: "page1", elements: [{ type: "text", name: "email", title: "Email" }] }],
        }}
      />,
    );

    const model = createdModels[0] as {
      data: Record<string, unknown>;
      onValueChanged: { fire: (sender: unknown, options?: unknown) => Promise<void> };
    };
    model.data = { email: "draft@example.com" };

    await model.onValueChanged.fire(model);

    await waitFor(() => {
      expect(JSON.parse(window.sessionStorage.getItem("survey-response:draft:user-1:form-1") ?? "{}")).toMatchObject({
        data: { email: "draft@example.com" },
        updatedAt: expect.any(String),
      });
    });
  });

  it("uses a stable anonymous respondent draft key when no user id is available", async () => {
    window.sessionStorage.setItem("survey-response:draft:anonymous-id", "anon-browser");

    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          pages: [{ name: "page1", elements: [{ type: "text", name: "name", title: "Имя" }] }],
        }}
      />,
    );

    const model = createdModels[0] as {
      data: Record<string, unknown>;
      onValueChanged: { fire: (sender: unknown, options?: unknown) => Promise<void> };
    };
    model.data = { name: "Анонимный респондент" };

    await model.onValueChanged.fire(model);

    expect(window.localStorage.getItem("survey-response:draft:anon-browser:form-1")).toBeNull();
    await waitFor(() => {
      expect(JSON.parse(window.sessionStorage.getItem("survey-response:draft:anon-browser:form-1") ?? "{}")).toMatchObject({
        data: { name: "Анонимный респондент" },
      });
    });
  });

  it("drops stale respondent drafts instead of restoring them", () => {
    window.sessionStorage.setItem(
      "survey-response:draft:user-1:form-1",
      JSON.stringify({
        data: { email: "old@example.com" },
        updatedAt: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    );

    render(
      <SurveyFormRenderer
        formId="form-1"
        respondentId="user-1"
        schema={{
          pages: [{ name: "page1", elements: [{ type: "text", name: "email", title: "Email" }] }],
        }}
      />,
    );

    const model = createdModels[0] as { data: Record<string, unknown> };

    expect(model.data).toEqual({});
    expect(window.sessionStorage.getItem("survey-response:draft:user-1:form-1")).toBeNull();
  });

  it("removes legacy response drafts from local storage when the renderer mounts", () => {
    window.localStorage.setItem(
      "survey-response:draft:user-1:form-1",
      JSON.stringify({
        data: { email: "persisted@example.com" },
        updatedAt: new Date().toISOString(),
      }),
    );
    window.localStorage.setItem("survey-response:draft:anonymous-id", "anon-browser");

    render(<SurveyFormRenderer formId="form-1" respondentId="user-1" schema={{ pages: [] }} />);

    expect(window.localStorage.getItem("survey-response:draft:user-1:form-1")).toBeNull();
    expect(window.localStorage.getItem("survey-response:draft:anonymous-id")).toBeNull();
  });

  it("clears the respondent draft after a successful submission", async () => {
    mutateAsync.mockResolvedValueOnce({
      status: "submitted",
      responseId: "response-1",
      data: { email: "a@b.com" },
      editable: false,
    });
    window.sessionStorage.setItem(
      "survey-response:draft:user-1:form-1",
      JSON.stringify({
        data: { email: "saved@example.com" },
        updatedAt: new Date().toISOString(),
      }),
    );

    render(<SurveyFormRenderer formId="form-1" respondentId="user-1" schema={{ pages: [] }} />);

    await userEvent.click(screen.getByRole("button", { name: "Отправить" }));

    await waitFor(() => {
      expect(window.sessionStorage.getItem("survey-response:draft:user-1:form-1")).toBeNull();
    });
  });

  it("keeps SurveyJS dropdown menus from reflowing the survey container", async () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          pages: [
            {
              name: "page1",
              elements: [
                {
                  type: "dropdown",
                  name: "choice",
                  title: "Выберите вариант",
                  choices: ["Пункт 1", "Пункт 2"],
                },
              ],
            },
          ],
        }}
      />,
    );

    const model = createdModels[0] as {
      fitToContainer?: boolean;
      onOpenDropdownMenu: { fire: (sender: unknown, options: unknown) => Promise<void> };
    };
    const popupModel = { focusFirstInputSelector: ".sv-list__item--selected" };
    const dropdownOptions = {
      deviceType: "desktop",
      menuType: "popup",
      question: {
        dropdownListModel: {
          popupModel,
        },
      },
    };

    await model.onOpenDropdownMenu.fire(model, dropdownOptions);

    expect(model.fitToContainer).toBe(false);
    expect(dropdownOptions.menuType).toBe("dropdown");
    expect(popupModel.focusFirstInputSelector).toBe(".surveyjs-dropdown-autofocus-disabled");
  });

  it("passes uploaded files to SurveyJS using the upload callback contract", async () => {
    const file = new File(["hello"], "attachment.txt", { type: "text/plain" });
    const callback = vi.fn();

    uploadFileToStorage.mockResolvedValue({
      file,
      path: "public/form-1/file-id.txt",
    });

    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          pages: [
            {
              name: "page1",
              elements: [{ type: "file", name: "attachment", title: "Файл" }],
            },
          ],
        }}
      />,
    );

    const model = createdModels[0] as {
      onUploadFiles: { fire: (sender: unknown, options: unknown) => Promise<void> };
    };

    await model.onUploadFiles.fire(model, { name: "attachment", files: [file], callback });

    expect(uploadFileToStorage).toHaveBeenCalledWith("form-1", file, expect.objectContaining({ questionName: "attachment" }));

    expect(callback).toHaveBeenCalledWith([
      {
        file,
        content: "public/form-1/file-id.txt",
      },
    ]);
  });

  it("uses the supplied browser capability for upload, restore, deletion and submission", async () => {
    const browserId = "10000000-0000-4000-8000-000000000001";
    const file = new File(["hello"], "new.txt");
    const path = "public/form-1/new.txt";
    getStoragePathFromSurveyFileValue.mockReturnValue(path);
    uploadFileToStorage.mockResolvedValue({ file, path });
    resolveSurveyFileValueContent.mockResolvedValue("data:text/plain;base64,aA==");
    render(<SurveyFormRenderer formId="form-1" responseBrowserId={browserId} allowAnonymousUploads schema={{ pages: [] }} />);
    const model = createdModels[0] as unknown as {
      onUploadFiles: FakeSurveyEvent;
      onDownloadFile: FakeSurveyEvent;
      onClearFiles: FakeSurveyEvent;
    };
    await model.onDownloadFile.fire(model, { fileValue: { content: path }, callback: vi.fn() });
    await model.onUploadFiles.fire(model, { files: [file], callback: vi.fn() });
    await model.onClearFiles.fire(model, { value: { content: path }, callback: vi.fn() });
    await userEvent.click(screen.getByRole("button", { name: "Отправить" }));
    expect(uploadFileToStorage).toHaveBeenCalledWith("form-1", file, { allowAnonymous: true, browserId });
    expect(resolveSurveyFileValueContent).toHaveBeenCalledWith({ content: path }, expect.objectContaining({ browserId }));
    expect(removeFileFromStorage).toHaveBeenCalledWith(path, expect.objectContaining({ browserId }));
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ browserId }));
  });

  it("binds personal draft uploads before submission even when previews never download", async () => {
    const browserId = "10000000-0000-4000-8000-000000000001";
    const personalToken = "20000000-0000-4000-8000-000000000001";
    const data = { file: [{ content: "public/form-1/legacy.pdf" }] };
    render(<SurveyFormRenderer formId="form-1" responseBrowserId={browserId} personalToken={personalToken}
      allowAnonymousUploads initialData={data} schema={{ pages: [{ elements: [{ type: "file", name: "file", ...{ showPreview: false } }] }] }} />);
    const model = createdModels[0] as unknown as { onCompleting: FakeSurveyEvent };
    await act(async () => { await model.onCompleting.fire(model, { allowComplete: true, allow: true }); });
    expect(resolveSurveyFileValueContent).not.toHaveBeenCalled();
    expect(preparePersonalResponseUploads).toHaveBeenCalledWith("form-1", data, browserId, personalToken);
    expect(preparePersonalResponseUploads.mock.invocationCallOrder[0]).toBeLessThan(mutateAsync.mock.invocationCallOrder[0]);
    mutateAsync.mockClear();
    preparePersonalResponseUploads.mockRejectedValueOnce(new Error("File capability missing"));
    await act(async () => { await model.onCompleting.fire(model, { allowComplete: true, allow: true }); });
    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it("removes new files during response editing while preserving saved attachments until commit", async () => {
    const savedPath = "public/form-1/saved.txt", newPath = "public/form-1/new.txt";
    getStoragePathFromSurveyFileValue.mockImplementation((value: { content: string }) => value.content);
    getStoragePathsFromResponseData.mockReturnValue([savedPath]);
    render(<SurveyFormRenderer formId="form-1" allowAnonymousUploads allowResponseEditing
      schema={{ pages: [] }} existingResponse={{ responseId: "saved", editable: true, data: { file: [{ content: savedPath }] } }} />);
    await userEvent.click(screen.getByRole("button", { name: "Редактировать" }));
    const model = createdModels[0] as unknown as { onClearFiles: FakeSurveyEvent };
    const callback = vi.fn();
    await act(async () => { await model.onClearFiles.fire(model, { value: [{ content: savedPath }, { content: newPath }], callback }); });
    expect(callback).toHaveBeenCalledExactlyOnceWith("success");
    expect(removeFileFromStorage).toHaveBeenCalledExactlyOnceWith(newPath, expect.objectContaining({ formId: "form-1" }));
  });

  it("deletes an anonymous public upload when the respondent clears it", async () => {
    const callback = vi.fn();
    getStoragePathFromSurveyFileValue.mockReturnValue("public/form-1/file-id.txt");

    render(
      <SurveyFormRenderer
        formId="form-1"
        allowAnonymousUploads
        schema={{
          pages: [
            {
              name: "page1",
              elements: [{ type: "file", name: "attachment", title: "Файл" }],
            },
          ],
        }}
      />,
    );

    const model = createdModels[0] as {
      onClearFiles: { fire: (sender: unknown, options: unknown) => Promise<void> };
    };

    await model.onClearFiles.fire(model, { value: { content: "public/form-1/file-id.txt" }, callback });

    expect(removeFileFromStorage).toHaveBeenCalledWith(
      "public/form-1/file-id.txt",
      { allowAnonymous: true, formId: "form-1", browserId: expect.any(String) },
    );
    expect(callback).toHaveBeenCalledWith("success");
  });

  it("unblocks file replacement immediately even when storage deletion fails", async () => {
    const callback = vi.fn();
    let rejectRemoval!: (error: Error) => void;
    removeFileFromStorage.mockImplementation(() => new Promise((_resolve, reject) => { rejectRemoval = reject; }));
    getStoragePathFromSurveyFileValue.mockReturnValue("public/form-1/old.txt");
    render(<SurveyFormRenderer formId="form-1" allowAnonymousUploads schema={{ pages: [{ elements: [{ type: "file", name: "file" }] }] }} />);
    const model = createdModels[0] as { onClearFiles: { fire: (sender: unknown, options: unknown) => Promise<void> } };
    const pending = model.onClearFiles.fire(model, { value: [{ name: "old.txt", content: "public/form-1/old.txt" }], callback });
    expect(callback).toHaveBeenCalledExactlyOnceWith("success");
    rejectRemoval(new Error("Storage unavailable"));
    await pending;
    expect(callback).toHaveBeenCalledExactlyOnceWith("success");
  });

  it("deletes only the selected attachment in a multiple-file question", async () => {
    getStoragePathFromSurveyFileValue.mockImplementation((value: { content: string }) => value.content);
    render(<SurveyFormRenderer formId="form-1" allowAnonymousUploads schema={{ pages: [{ elements: [{ type: "file", name: "file" }] }] }} />);
    const model = createdModels[0] as { onClearFiles: { fire: (sender: unknown, options: unknown) => Promise<void> } };
    await model.onClearFiles.fire(model, {
      value: [{ name: "keep.txt", content: "public/form-1/keep.txt" }, { name: "remove.txt", content: "public/form-1/remove.txt" }],
      fileName: "remove.txt", callback: vi.fn(),
    });
    expect(removeFileFromStorage).toHaveBeenCalledExactlyOnceWith("public/form-1/remove.txt", { allowAnonymous: true, formId: "form-1", browserId: expect.any(String) });
  });

  it("reports an upload error before waiting for cleanup of a partially uploaded batch", async () => {
    const first = new File(["a"], "first.txt");
    const second = new File(["b"], "second.txt");
    uploadFileToStorage.mockResolvedValueOnce({ file: first, path: "public/form-1/first.txt" }).mockRejectedValueOnce(new Error("Connection lost"));
    let finishRemoval!: () => void;
    removeFileFromStorage.mockImplementation(() => new Promise<void>((resolve) => { finishRemoval = resolve; }));
    render(<SurveyFormRenderer formId="form-1" allowAnonymousUploads schema={{ pages: [{ elements: [{ type: "file", name: "file" }] }] }} />);
    const model = createdModels[0] as { onUploadFiles: { fire: (sender: unknown, options: unknown) => Promise<void> } };
    const callback = vi.fn();
    const pending = model.onUploadFiles.fire(model, { files: [first, second], callback });
    await waitFor(() => expect(callback).toHaveBeenCalledWith([], [expect.stringContaining("Connection lost")]));
    finishRemoval();
    await pending;
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("forces file questions to use server-side uploads instead of inline base64 storage", () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          pages: [
            {
              name: "page1",
              elements: [{ type: "file", name: "attachment", title: "Файл" }],
            },
          ],
        }}
      />,
    );

    const firstQuestion = (createdModelSchemas[0] as {
      pages?: Array<{ elements?: Array<Record<string, unknown>> }>;
    })?.pages?.[0]?.elements?.[0];

    expect(firstQuestion).toEqual(
      expect.objectContaining({
        type: "file",
        name: "attachment",
        storeDataAsText: false,
        waitForUpload: true,
      }),
    );
  });

  it("normalizes numbering flags before creating the SurveyJS runtime model", () => {
    render(
      <SurveyFormRenderer
        formId="form-1"
        schema={{
          title: "Импортированная форма",
          locale: "ru",
          showQuestionNumbers: "on",
          pages: [
            {
              name: "page1",
              elements: [
                {
                  type: "text",
                  name: "question1",
                  title: "Первый вопрос",
                  showNumber: true,
                  hideNumber: true,
                },
                {
                  type: "panel",
                  name: "panel1",
                  title: "Панель",
                  showNumber: true,
                  showQuestionNumbers: "on",
                  elements: [
                    {
                      type: "text",
                      name: "nested",
                      title: "Вложенный вопрос",
                      showNumber: true,
                    },
                  ],
                },
              ],
            },
          ],
        }}
      />,
    );

    expect(createdModelSchemas[0]).toMatchObject({
      title: "Импортированная форма",
      locale: "ru",
      showQuestionNumbers: false,
      pages: [
        {
          name: "page1",
          elements: [
            {
              type: "text",
              name: "question1",
              title: "Первый вопрос",
              showNumber: false,
            },
            {
              type: "panel",
              name: "panel1",
              title: "Панель",
              showNumber: false,
              showQuestionNumbers: "off",
              elements: [
                {
                  type: "text",
                  name: "nested",
                  title: "Вложенный вопрос",
                  showNumber: false,
                },
              ],
            },
          ],
        },
      ],
    });

    const firstQuestion = (createdModelSchemas[0] as {
      pages?: Array<{ elements?: Array<{ hideNumber?: boolean }> }>;
    })?.pages?.[0]?.elements?.[0];

    expect(firstQuestion?.hideNumber).toBeUndefined();
  });
});
