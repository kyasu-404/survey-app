import type { SelectableOrganization } from "../../entities/organization/types";
import { sanitizeSurveyHtml } from "../../entities/survey/model/surveyHtml";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Model,
  surveyLocalization,
  type ITheme,
  type NavigateToUrlEvent,
  type OpenDropdownMenuEvent,
  type ProcessHtmlEvent,
  type Question,
  type QuestionFileModel,
  type UploadFilesEvent,
} from "survey-core";
import { Survey } from "survey-react-ui";
import "survey-core/survey-core.css";
import "survey-core/i18n/russian";
import { resolveDefaultSurveyLogo } from "../../entities/survey/model/defaultSurveyLogo";
import { normalizeSurveyQuestionNumbers } from "../../entities/survey/model/normalizeSurveyQuestionNumbers";
import { DEFAULT_COMPLETED_HTML } from "../../entities/survey/model/surveyModel";
import { registerCustomSurveyQuestionTypes } from "../../entities/survey/model/surveyQuestionTypes";
import { resolveSurveyTheme } from "../../entities/survey/model/surveyTheme";
import type { SurveySchema } from "../../entities/survey/types";
import {
  isSafeSurveyNavigationUrl,
  sanitizeSurveySchema,
} from "../../entities/survey/model/surveySchemaSecurity";
import { useSubmitResponseMutation, useUpdateResponseMutation } from "../submit-response/useSubmitResponse";
import { createSubmitPayload } from "../../entities/response/model/responseModel";
import type { ExistingResponseResult } from "../../entities/response/types";
import { useToast } from "../../app/providers/ToastProvider";
import { getFormOrganizations, getOrganizations, getSavedFormOrganizations } from "../../entities/organization/api";
import {
  DEFAULT_FORM_ORGANIZATION_TYPES,
  hasOrganizationQuestion,
} from "../../entities/organization/model";
import { applyOrganizationChoicesToSurvey, lockPersonalOrganization } from "../../entities/organization/surveyQuestion";
import { getErrorMessage, getSubmitResponseErrorMessage } from "../../shared/lib/error";
import {
  getStoragePathFromSurveyFileValue,
  MAX_STORAGE_FILE_SIZE_BYTES,
  MAX_STORAGE_FILE_SIZE_MB,
  getStoragePathsFromResponseData,
  preparePersonalResponseUploads,
  removeFileFromStorage,
  resolveSurveyFileValueContent,
  uploadFileToStorage,
} from "../../shared/api/storage";
import {
  cleanupExpiredSurveyResponseDrafts,
  clearSurveyResponseDraft,
  getSurveyResponseDraftStorageKey,
  loadSurveyResponseDraft,
  saveSurveyResponseDraft,
  type SurveyResponseDraft,
} from "./responseDraft";
import { getOrCreateResponseBrowserId } from "../../shared/lib/responseBrowserId";
import { readLocalSurveyFile } from "./surveyFilePreview";
import { installRatingFeedback } from "./ratingFeedback";
import {
  configurePublicSurvey,
  preparePublicSurveyQuestion,
  PublicSurveyCompletionActionContext,
  type PublicSurveyExperience,
} from "./publicSurveyExperience";
import { Icon } from "../../shared/ui/Icon";
import "./SurveyFormRenderer.css";

surveyLocalization.defaultLocale = "ru";

export type SurveyRenderMode =
  | "interactive"
  | "preview-interactive"
  | "preview-navigable"
  | "readonly-navigable"
  | "readonly-static";

type SurveyFormRendererProps = {
  schema: SurveySchema;
  theme?: ITheme;
  formId: string;
  respondentId?: string;
  initialData?: Record<string, unknown>;
  initialPageNo?: number;
  renderMode?: SurveyRenderMode;
  isPreview?: boolean;
  allowAnonymousUploads?: boolean;
  allowResponseEditing?: boolean;
  existingResponse?: ExistingResponseResult | null;
  responseBrowserId?: string;
  personalToken?: string;
  personalOrganization?: SelectableOrganization;
  usePublicClient?: boolean;
  publicExperience?: PublicSurveyExperience;
};

type SavedResponseState = {
  status: "submitted" | "already_submitted";
  responseId: string;
  data: Record<string, unknown>;
  editable: boolean;
};

type DropdownPopupModel = {
  focusFirstInputSelector?: string;
};

type SurveyEventLike = {
  add: (handler: (sender: Model) => void) => void;
  remove: (handler: (sender: Model) => void) => void;
};

type DownloadFileOptions = {
  fileValue?: unknown;
  callback: (status: "success" | "error", data: unknown) => void;
};

type SurveyModelWithOptionalUIState = Model & {
  onUIStateChanged?: SurveyEventLike;
  uiState?: unknown;
};

const disabledDropdownAutofocusSelector = ".surveyjs-dropdown-autofocus-disabled";

function getAcceptedFileFormats(file: QuestionFileModel) {
  const formats = file.renderedAcceptedTypes?.trim().split(/\s*,\s*/).filter(Boolean) ?? [];
  return formats.includes("*") || formats.includes("*/*") ? [] : formats;
}

function prepareFileQuestion(question: Question) {
  if (question.getType() !== "file") return;
  const file = question as QuestionFileModel;
  if (file.sourceType !== "camera") {
    const formats = getAcceptedFileFormats(file)
      .map(format => format.startsWith(".") ? format.slice(1).toUpperCase() : format).join(", ");
    const bytes = Math.min(file.maxSize > 0 ? file.maxSize : MAX_STORAGE_FILE_SIZE_BYTES, MAX_STORAGE_FILE_SIZE_BYTES);
    const unit = bytes < 1024 ? 1 : bytes < 1024 * 1024 ? 1024 : 1024 * 1024;
    const size = (bytes / unit).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
    const multiple = file.allowMultiple && file.maxFiles !== 1;
    const hint = `${formats ? formats + " · " : ""}До ${size} ${unit === 1 ? "Б" : unit === 1024 ? "КиБ" : "МиБ"} на файл${multiple ? "\nМожно загрузить несколько файлов" : ""}`;
    file.chooseButtonCaption = file.allowMultiple ? "Выбрать файлы" : "Выбрать файл";
    for (const name of ["filePlaceholder", "fileOrPhotoPlaceholder", "noFileChosenCaption"] as const) {
      const prompt = name === "filePlaceholder" && file.getLocalizableString(name)?.isEmpty !== false
        ? "или перетащите сюда" : file[name];
      if (!prompt.endsWith(hint)) file[name] = `${prompt}\n\n${hint}`;
    }
  }

  // SurveyJS batches the initial action list asynchronously. Flush it before
  // React mounts, otherwise an update between render and subscription can be lost.
  file.actionsContainer.flushUpdates();
}

function getFileFormatError({ question, files }: UploadFilesEvent) {
  if (question?.getType() !== "file") return null;

  const formats = getAcceptedFileFormats(question as QuestionFileModel);
  if (!formats.length) return null;

  const invalidFile = files.find((file) => {
    const name = file.name.toLowerCase();
    const mime = file.type.split(";", 1)[0].trim().toLowerCase();
    return !formats.some((format) => {
      const rule = format.toLowerCase();
      if (rule.startsWith(".")) return name.endsWith(rule);
      // The server can infer known MIME types from extensions when the browser omits them.
      if (!mime || mime === "application/octet-stream") return true;
      return rule.endsWith("/*") ? mime.startsWith(rule.slice(0, -1)) : mime === rule;
    });
  });

  return invalidFile
    ? `Файл «${invalidFile.name}» не подходит по формату. Разрешены форматы ${formats.join(", ")}.`
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getDropdownPopupModel(question: unknown): DropdownPopupModel | undefined {
  if (!question || typeof question !== "object" || !("dropdownListModel" in question)) {
    return undefined;
  }

  const dropdownListModel = (question as { dropdownListModel?: unknown }).dropdownListModel;
  if (!dropdownListModel || typeof dropdownListModel !== "object" || !("popupModel" in dropdownListModel)) {
    return undefined;
  }

  const popupModel = (dropdownListModel as { popupModel?: unknown }).popupModel;
  if (!popupModel || typeof popupModel !== "object" || !("focusFirstInputSelector" in popupModel)) {
    return undefined;
  }

  return popupModel as DropdownPopupModel;
}

function normalizeSurveyFileQuestions(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeSurveyFileQuestions(item));
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  const normalizedObject = Object.fromEntries(
    Object.entries(value).map(([key, nestedValue]) => [key, normalizeSurveyFileQuestions(nestedValue)]),
  );

  if (normalizedObject.type === "file") {
    return {
      ...normalizedObject,
      storeDataAsText: false,
      waitForUpload: true,
    };
  }

  return normalizedObject;
}

function getSurveyUIState(model: Model): Record<string, unknown> | undefined {
  const uiState = (model as SurveyModelWithOptionalUIState).uiState;
  return isRecord(uiState) ? uiState : undefined;
}

function restoreSurveyUIState(model: Model, uiState: Record<string, unknown>) {
  const modelWithUIState = model as SurveyModelWithOptionalUIState;
  if ("uiState" in modelWithUIState) {
    modelWithUIState.uiState = uiState;
  }
}

function applyResponseDraft(model: Model, draft: SurveyResponseDraft) {
  model.data = draft.data;
  if (typeof draft.currentPageNo === "number") model.currentPageNo = draft.currentPageNo;
  if (draft.uiState) restoreSurveyUIState(model, draft.uiState);
}

function createSubmissionId() {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

function resolveRenderMode(renderMode: SurveyRenderMode | undefined, isPreview: boolean): SurveyRenderMode {
  return renderMode ?? (isPreview ? "preview-navigable" : "interactive");
}

function applyRenderMode(model: Model, renderMode: SurveyRenderMode) {
  if (renderMode === "interactive" || renderMode === "preview-interactive") {
    return;
  }

  model.readOnly = true;

  if (renderMode === "preview-navigable") {
    model.showNavigationButtons = true;
    model.showCompleteButton = true;
    return;
  }

  if (renderMode === "readonly-navigable") {
    model.showNavigationButtons = true;
    model.showCompleteButton = false;
    return;
  }

  model.showCompleteButton = false;
  model.showNavigationButtons = false;
  model.currentPageNo = 0;
}

async function handleDownloadFile(options: DownloadFileOptions, allowAnonymous: boolean, uploadedFiles: Map<string, File>, onError: (message: string) => void, browserId: string, personalToken?: string) {
  try {
    const content = isRecord(options.fileValue) ? options.fileValue.content : options.fileValue;
    if (typeof content === "string" && content.startsWith("blob:")) {
      if (!uploadedFiles.has(content)) throw new Error("Выберите файл для предпросмотра ещё раз.");
      options.callback("success", content);
      return;
    }
    const path = getStoragePathFromSurveyFileValue(options.fileValue);
    const localFile = path ? uploadedFiles.get(path) : undefined;
    const fileContent = localFile
      ? await readLocalSurveyFile(localFile)
      : await resolveSurveyFileValueContent(options.fileValue, { allowAnonymous, restoreDraft: allowAnonymous, browserId, personalToken });
    options.callback("success", fileContent);
  } catch (error) {
    console.error(error);
    const name = isRecord(options.fileValue) && typeof options.fileValue.name === "string" ? ` «${options.fileValue.name}»` : "";
    const message = `Не удалось открыть файл${name}. ${getErrorMessage(error, "Прикрепите его заново.")}`;
    options.callback("error", message);
    onError(message);
  }
}

export function SurveyFormRenderer({
  schema,
  theme,
  formId,
  respondentId,
  initialData,
  initialPageNo,
  renderMode,
  isPreview = false,
  allowAnonymousUploads = false,
  allowResponseEditing = false,
  existingResponse = null,
  responseBrowserId,
  personalToken,
  personalOrganization,
  usePublicClient = false,
  publicExperience,
}: SurveyFormRendererProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isEditingResponse, setIsEditingResponse] = useState(false);
  const [savedResponse, setSavedResponse] = useState<SavedResponseState | null>(() => (
    existingResponse
      ? { ...existingResponse, status: "already_submitted" }
      : null
  ));
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [organizationDraftState, setOrganizationDraftState] = useState<{ model: Model; ready: boolean }>();
  const [directoryAttempt, setDirectoryAttempt] = useState(0);
  const surveyRoot = useRef<HTMLDivElement>(null);
  const restoredOrganizationDraftModel = useRef<Model>();
  const announcedDraftKey = useRef<string>();
  const publicTitle = publicExperience?.title;
  const publicDeadline = publicExperience?.deadlineAt;
  const [fileError, setFileError] = useState<string | null>(null);
  const { showToast } = useToast();
  const { mutateAsync: submitResponseAsync } = useSubmitResponseMutation();
  const { mutateAsync: updateResponseAsync } = useUpdateResponseMutation();
  const submissionIdRef = useRef<string>(createSubmissionId());
  const browserIdRef = useRef<string>(responseBrowserId ?? getOrCreateResponseBrowserId());
  const draftCompletedRef = useRef(false);
  const activeModelRef = useRef<Model | null>(null);
  const resolvedRenderMode = resolveRenderMode(renderMode, isPreview);
  const isInteractiveMode = resolvedRenderMode === "interactive";
  const usesOrganizationDirectory = useMemo(() => hasOrganizationQuestion(schema), [schema]);
  const responseDraftStorageKey = useMemo(
    () => (isInteractiveMode ? getSurveyResponseDraftStorageKey(personalOrganization ? `${formId}:organization:${personalOrganization.id}` : formId, respondentId) : null),
    [formId, isInteractiveMode, personalOrganization, respondentId],
  );
  const { model, uploadedFiles, savedDraft } = useMemo(() => {
    registerCustomSurveyQuestionTypes();
    const safeSchema = sanitizeSurveySchema(schema);
    const resolvedSchema = resolveDefaultSurveyLogo(
      normalizeSurveyQuestionNumbers(normalizeSurveyFileQuestions(safeSchema) as SurveySchema),
    );
    const nextModel = new Model(resolvedSchema);
    const localFiles = new Map<string, File>();
    nextModel.applyTheme(resolveSurveyTheme(theme));
    installRatingFeedback(nextModel);
    nextModel.onProcessHtml.add((_sender: Model, options: ProcessHtmlEvent) => {
      options.html = sanitizeSurveyHtml(options.html);
      if (publicTitle && options.reason === "completed") {
        options.html = `<div class="survey-completion">
          <span class="survey-completion-icon" aria-hidden="true"></span>
          ${options.html}<p class="survey-completion-note">Вы можете закрыть эту страницу.</p>
        </div>`;
      }
    });
    nextModel.onNavigateToUrl.add((_sender: Model, options: NavigateToUrlEvent) => {
      options.allow = isSafeSurveyNavigationUrl(options.url);
    });
    // Register before restoring data, and keep the handler for this model's lifetime.
    nextModel.onDownloadFile.add((_sender, options) => handleDownloadFile(options, allowAnonymousUploads, localFiles, setFileError, browserIdRef.current, personalToken));
    nextModel.fitToContainer = false;
    nextModel.locale = resolvedSchema.locale ?? "ru";
    (nextModel as Model & { showQuestionNumbers?: boolean | string }).showQuestionNumbers = false;
    nextModel.completeText = resolvedRenderMode === "preview-navigable" ? "Завершить" : "Отправить";
    const completionMessage = sanitizeSurveyHtml(resolvedSchema.completedHtml ?? DEFAULT_COMPLETED_HTML);
    nextModel.completedHtml = completionMessage;
    if (publicTitle) {
      // SurveyJS only processes nonempty messages, even when the author leaves one blank.
      nextModel.completedHtml ||= " ";
      for (const condition of nextModel.completedHtmlOnCondition) condition.html ||= " ";
    }
    if (publicTitle) configurePublicSurvey(nextModel, { title: publicTitle, deadlineAt: publicDeadline ?? null });
    const savedDraft = !initialData && isInteractiveMode
      ? loadSurveyResponseDraft(responseDraftStorageKey)
      : null;
    if (isInteractiveMode) {
      nextModel.showCompletePage = true;
    }
    if (initialData) {
      nextModel.data = initialData;
      if (resolvedRenderMode !== "readonly-static" && typeof initialPageNo === "number") {
        nextModel.currentPageNo = initialPageNo;
      }
    } else if (savedDraft) {
      submissionIdRef.current = savedDraft.submissionId ?? createSubmissionId();
      // SurveyJS may discard dropdown answers on other pages before their choices load.
      if (!usesOrganizationDirectory || personalOrganization) applyResponseDraft(nextModel, savedDraft);
    }
    applyRenderMode(nextModel, resolvedRenderMode);
    if (personalOrganization) lockPersonalOrganization(nextModel, personalOrganization);
    const prepareQuestion = (question: Question) => {
      if (publicTitle) preparePublicSurveyQuestion(question, Boolean(personalOrganization));
      prepareFileQuestion(question);
    };
    nextModel.onQuestionCreated.add((_sender, { question }) => prepareQuestion(question));
    nextModel.getAllQuestions(false, false, true).forEach(prepareQuestion);
    return { model: nextModel, uploadedFiles: localFiles, savedDraft };
  }, [allowAnonymousUploads, initialData, initialPageNo, isInteractiveMode, resolvedRenderMode, responseDraftStorageKey, schema, theme, personalOrganization, personalToken, usesOrganizationDirectory, publicTitle, publicDeadline]);
  const needsOrganizationDraft = Boolean(savedDraft && usesOrganizationDirectory && !personalOrganization && !savedResponse);
  const isRestoringOrganizationDraft = needsOrganizationDraft && (
    organizationDraftState?.model !== model || !organizationDraftState.ready
  );
  const directoryRestoreFailed = isRestoringOrganizationDraft && organizationDraftState?.model === model;

  useEffect(() => {
    if (!publicTitle || !responseDraftStorageKey || !savedDraft || savedResponse || isRestoringOrganizationDraft
      || announcedDraftKey.current === responseDraftStorageKey) return;
    announcedDraftKey.current = responseDraftStorageKey;
    showToast("Черновик восстановлен", "success");
  }, [publicTitle, responseDraftStorageKey, savedDraft, savedResponse, isRestoringOrganizationDraft, showToast]);

  useEffect(() => {
    draftCompletedRef.current = false;
    activeModelRef.current = model;
    return () => {
      activeModelRef.current = null;
      // The other effects still need the current page and UI state to flush
      // their pending draft before SurveyJS tears down the model.
      queueMicrotask(() => {
        if (activeModelRef.current !== model) model.dispose();
      });
    };
  }, [model]);

  useEffect(() => {
    if (resolvedRenderMode !== "preview-interactive") return;
    const upload: Parameters<typeof model.onUploadFiles.add>[0] = (_sender, options) => {
      if (options.files.some(file => file.size > MAX_STORAGE_FILE_SIZE_BYTES)) {
        options.callback([], [`Размер файла не должен превышать ${MAX_STORAGE_FILE_SIZE_MB} МБ.`]);
        return;
      }
      const files = options.files.map(file => {
        const content = URL.createObjectURL(file);
        uploadedFiles.set(content, file);
        return { file, content };
      });
      options.callback(files);
    };
    const clear: Parameters<typeof model.onClearFiles.add>[0] = (_sender, options) => {
      const values = Array.isArray(options.value) ? options.value : [options.value];
      for (const value of values) {
        if (!isRecord(value) || (options.fileName && value.name !== options.fileName)) continue;
        if (typeof value.content === "string" && uploadedFiles.has(value.content)) {
          URL.revokeObjectURL(value.content);
          uploadedFiles.delete(value.content);
        }
      }
      options.callback("success");
    };
    model.onUploadFiles.add(upload);
    model.onClearFiles.add(clear);
    return () => {
      model.onUploadFiles.remove(upload);
      model.onClearFiles.remove(clear);
      uploadedFiles.forEach((_file, url) => URL.revokeObjectURL(url));
      uploadedFiles.clear();
    };
  }, [model, resolvedRenderMode, uploadedFiles]);

  useEffect(() => {
    if (!existingResponse) {
      return;
    }

    setSavedResponse({ ...existingResponse, status: "already_submitted" });
    clearSurveyResponseDraft(responseDraftStorageKey);
  }, [existingResponse, responseDraftStorageKey]);

  useEffect(() => {
    if (!usesOrganizationDirectory || personalOrganization) {
      return;
    }

    const controller = new AbortController();
    const request = formId === "__builder_preview__"
      ? getOrganizations(DEFAULT_FORM_ORGANIZATION_TYPES, controller.signal)
      : getFormOrganizations(formId, controller.signal, usePublicClient);

    const savedData = isInteractiveMode ? savedResponse?.data : initialData;
    const savedOrganizationsRequest = savedData && formId !== "__builder_preview__"
      ? getSavedFormOrganizations(formId, browserIdRef.current, controller.signal, usePublicClient)
      : Promise.resolve([]);

    void Promise.all([request, savedOrganizationsRequest])
      .then(([organizations, savedOrganizations]) => {
        if (controller.signal.aborted) return;
        applyOrganizationChoicesToSurvey(model, organizations, savedOrganizations, savedData);
        if (savedDraft && needsOrganizationDraft && restoredOrganizationDraftModel.current !== model) {
          restoredOrganizationDraftModel.current = model;
          applyResponseDraft(model, savedDraft);
          setOrganizationDraftState({ model, ready: true });
        }

      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error(error);
        if (needsOrganizationDraft) setOrganizationDraftState({ model, ready: false });
        else showToast("Не удалось загрузить список организаций", "error");
      });

    return () => controller.abort();
  }, [formId, initialData, isInteractiveMode, model, savedResponse, showToast, usesOrganizationDirectory, personalOrganization, usePublicClient, directoryAttempt, needsOrganizationDraft, savedDraft]);

  useEffect(() => {
    const handleOpenDropdownMenu = (_sender: Model, options: OpenDropdownMenuEvent) => {
      if (options.deviceType === "desktop") {
        options.menuType = "dropdown";
        const popupModel = getDropdownPopupModel(options.question);
        if (popupModel) {
          popupModel.focusFirstInputSelector = disabledDropdownAutofocusSelector;
        }
      }
    };

    model.onOpenDropdownMenu.add(handleOpenDropdownMenu);

    if (!isInteractiveMode) {
      return () => {
        model.onOpenDropdownMenu.remove(handleOpenDropdownMenu);
      };
    }

    cleanupExpiredSurveyResponseDrafts();

    let draftTimer: ReturnType<typeof setTimeout> | undefined;
    let draftPending = false;
    const cancelDraftSave = () => {
      clearTimeout(draftTimer);
      draftPending = false;
    };
    const flushDraft = () => {
      if (!draftPending || draftCompletedRef.current) return;
      cancelDraftSave();
      saveSurveyResponseDraft(responseDraftStorageKey, {
        data: model.data as Record<string, unknown>,
        uiState: getSurveyUIState(model),
        currentPageNo: model.currentPageNo,
        submissionId: submissionIdRef.current,
      });
    };
    const scheduleDraftSave = () => {
      if (draftCompletedRef.current || (isRestoringOrganizationDraft && restoredOrganizationDraftModel.current !== model)
        || ((existingResponse || savedResponse) && !isEditingResponse)) return;
      draftPending = true;
      clearTimeout(draftTimer);
      draftTimer = setTimeout(flushDraft, 300);
    };
    let focusFrame = 0;
    const savePageDraft = () => {
      scheduleDraftSave();
      flushDraft();
      if (!publicTitle || !surveyRoot.current?.querySelector(".sd-root-modern")) return;
      cancelAnimationFrame(focusFrame);
      focusFrame = requestAnimationFrame(() => {
        const heading = surveyRoot.current?.querySelector<HTMLElement>("h2.sd-page__title, [data-survey-step]");
        if (heading) {
          heading.tabIndex = -1;
          heading.focus();
        }
      });
    };
    const handleVisibilityChange = () => { if (document.visibilityState === "hidden") flushDraft(); };
    const uiStateChangedEvent = (model as SurveyModelWithOptionalUIState).onUIStateChanged;

    const handleUploadFiles = async (_sender: Model, options: UploadFilesEvent) => {
      setFileError(null);
      const formatError = getFileFormatError(options);
      if (formatError) {
        options.callback([], [formatError]);
        showToast(formatError, "error");
        return;
      }

      const uploaded: Awaited<ReturnType<typeof uploadFileToStorage>>[] = [];
      try {
        for (const file of options.files) {
          uploaded.push(await uploadFileToStorage(formId, file, { allowAnonymous: allowAnonymousUploads, browserId: browserIdRef.current, personalToken,
            ...(options.name ? { questionName: options.name } : {}),
          }));
        }

        // Register all originals before SurveyJS requests their previews. The
        // answer still contains only Storage paths, never Base64 file bodies.
        uploaded.forEach((item) => uploadedFiles.set(item.path, item.file));
        options.callback(
          uploaded.map((item) => ({
            file: item.file,
            content: item.path,
          })),
        );
      } catch (error) {
        console.error(error);
        const message = getErrorMessage(error, "Не удалось загрузить файл. Выберите файл ещё раз.");
        uploaded.forEach((item) => uploadedFiles.delete(item.path));
        options.callback([], [message]);
        showToast(message, "error");
        // Recover the input before waiting for best-effort storage cleanup.
        await Promise.allSettled(
          uploaded.map((item) =>
            removeFileFromStorage(item.path, { allowAnonymous: allowAnonymousUploads, formId, browserId: browserIdRef.current }),
          ),
        );
      }
    };

    const handleClearFiles = async (
      _sender: Model,
      options: { value: unknown; fileName?: string | null; callback: (status: "success" | "error") => void }
    ) => {
      const values = Array.isArray(options.value) ? options.value : [options.value];
      setFileError(null);
      const paths = values
        .filter((value) => !options.fileName || (isRecord(value) && value.name === options.fileName))
        .map((value) => getStoragePathFromSurveyFileValue(value))
        .filter((path): path is string => Boolean(path));

      // Clearing the answer must not depend on deleting the stored object. SurveyJS
      // also calls this before replacing a file, and keeps the input busy on error.
      // Failed deletions are retried by scheduled orphan cleanup after its grace period.
      paths.forEach((path) => uploadedFiles.delete(path));
      options.callback("success");
      // Keep persisted attachments until the edited response is committed. New
      // uploads (including restored draft files) can be removed immediately.
      const savedPaths = new Set(savedResponse ? getStoragePathsFromResponseData(savedResponse.data) : []);
      const removablePaths = paths.filter((path) => !savedPaths.has(path));

      try {
        if (removablePaths.length > 0) {
          await Promise.all(
            removablePaths.map((path) => removeFileFromStorage(path, { allowAnonymous: allowAnonymousUploads, formId, browserId: browserIdRef.current })),
          );
        }
      } catch (error) {
        console.error(error);
      }
    };

    const handleCompleting = async (
      sender: Model,
      options: { allowComplete?: boolean; allow?: boolean }
    ) => {
      setIsSubmitting(true);
      setSubmitError(null);

      try {
        const payload = createSubmitPayload(formId, sender.data as Record<string, unknown>);
        if (personalToken) {
          await preparePersonalResponseUploads(formId, payload.answers, browserIdRef.current, personalToken);
        }

        if (isEditingResponse && savedResponse) {
          const previousPaths = new Set(getStoragePathsFromResponseData(savedResponse.data));
          const nextPaths = new Set(getStoragePathsFromResponseData(payload.answers));
          const updatedResponse = await updateResponseAsync({
            formId: payload.formId,
            responseId: savedResponse.responseId,
            data: payload.answers,
            browserId: browserIdRef.current,
            ...(personalToken ? { personalToken } : {}),
            ...(usePublicClient ? { usePublicClient } : {}),
          });
          const removedPaths = [...previousPaths].filter((path) => !nextPaths.has(path));

          await Promise.allSettled(
            removedPaths.map((path) => removeFileFromStorage(path, {
              allowAnonymous: allowAnonymousUploads,
              formId,
              browserId: browserIdRef.current,
            })),
          );
          setSavedResponse({
            ...savedResponse,
            status: "submitted",
            data: updatedResponse.data,
          });
          setIsEditingResponse(false);
          draftCompletedRef.current = true;
          cancelDraftSave();
          clearSurveyResponseDraft(responseDraftStorageKey);
          showToast(publicTitle ? "Изменения сохранены" : "Изменения ответа сохранены", "success");
          return;
        }

        const result = await submitResponseAsync({
          formId: payload.formId,
          data: payload.answers,
          submissionId: submissionIdRef.current,
          browserId: browserIdRef.current,
          ...(personalToken ? { personalToken } : {}),
          ...(usePublicClient ? { usePublicClient } : {}),
        });
        draftCompletedRef.current = true;
        cancelDraftSave();
        clearSurveyResponseDraft(responseDraftStorageKey);
        setSavedResponse(result);

        if (result.status === "already_submitted") {
          options.allowComplete = false;
          options.allow = false;
          const existingPaths = new Set(getStoragePathsFromResponseData(result.data));
          const unusedAttemptPaths = getStoragePathsFromResponseData(payload.answers)
            .filter((path) => !existingPaths.has(path));
          await Promise.allSettled(
            unusedAttemptPaths.map((path) => removeFileFromStorage(path, {
              allowAnonymous: allowAnonymousUploads,
              formId,
              browserId: browserIdRef.current,
            })),
          );
          return;
        }

        showToast(publicTitle ? "Ответ отправлен" : "Ответ успешно отправлен", "success");
      } catch (error) {
        options.allowComplete = false;
        options.allow = false;
        console.error(error);

        const errorMessage = getSubmitResponseErrorMessage(error);
        setSubmitError(errorMessage);
        showToast(errorMessage, "error");
      } finally {
        setIsSubmitting(false);
      }
    };

    model.onValueChanged.add(scheduleDraftSave);
    model.onCurrentPageChanged.add(savePageDraft);
    uiStateChangedEvent?.add(scheduleDraftSave);
    window.addEventListener("pagehide", flushDraft);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    model.onUploadFiles.add(handleUploadFiles);
    model.onClearFiles.add(handleClearFiles);
    model.onCompleting.add(handleCompleting);

    return () => {
      flushDraft();
      cancelDraftSave();
      cancelAnimationFrame(focusFrame);
      model.onValueChanged.remove(scheduleDraftSave);
      model.onCurrentPageChanged.remove(savePageDraft);
      uiStateChangedEvent?.remove(scheduleDraftSave);
      window.removeEventListener("pagehide", flushDraft);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      model.onUploadFiles.remove(handleUploadFiles);
      model.onOpenDropdownMenu.remove(handleOpenDropdownMenu);
      model.onClearFiles.remove(handleClearFiles);
      model.onCompleting.remove(handleCompleting);
    };
  }, [
    allowAnonymousUploads,
    existingResponse,
    formId,
    isEditingResponse,
    isInteractiveMode,
    isRestoringOrganizationDraft,
    model,
    responseDraftStorageKey,
    personalToken,
    publicTitle,
    savedResponse,
    showToast,
    submitResponseAsync,
    updateResponseAsync,
    uploadedFiles,
    usePublicClient,
  ]);

  useEffect(() => {
    if (!publicTitle) return;

    let completionObserver: MutationObserver | undefined;
    const focusConfirmation = () => {
      completionObserver?.disconnect();
      const root = surveyRoot.current;
      if (!root) return;

      // SurveyJS may announce completion before React commits the result screen.
      const focusResult = () => {
        const result = root.querySelector<HTMLElement>(".survey-completion");
        if (!result) return;
        completionObserver?.disconnect();
        result.tabIndex = -1;
        result.focus();
      };
      completionObserver = new MutationObserver(focusResult);
      completionObserver.observe(root, { childList: true, subtree: true });
      focusResult();
    };
    model.onComplete.add(focusConfirmation);
    return () => {
      completionObserver?.disconnect();
      model.onComplete.remove(focusConfirmation);
    };
  }, [model, publicTitle]);

  const canEditSavedResponse = Boolean(savedResponse?.editable && allowResponseEditing);
  const handleStartResponseEditing = () => {
    if (!savedResponse || !canEditSavedResponse) {
      return;
    }

    draftCompletedRef.current = false;
    model.clear(false, true);
    model.data = savedResponse.data;
    if (personalOrganization) lockPersonalOrganization(model, personalOrganization);
    model.currentPageNo = 0;
    model.completeText = "Сохранить изменения";
    setSubmitError(null);
    setIsEditingResponse(true);
  };

  const alreadySubmitted = savedResponse?.status === "already_submitted" && !isEditingResponse;
  const editAction = canEditSavedResponse && !isEditingResponse && (
    <button className={publicTitle ? "button-primary" : undefined} type="button" onClick={handleStartResponseEditing}>
      {publicTitle ? <><Icon name="edit" size={18} />Редактировать ответ</> : "Редактировать"}
    </button>
  );

  return (
    <div
      ref={surveyRoot}
      className={["survey-renderer", publicTitle && "survey-renderer-public", isSubmitting && "survey-renderer-submitting"].filter(Boolean).join(" ")}
      aria-busy={isSubmitting || (isRestoringOrganizationDraft && !directoryRestoreFailed)}
    >
      {fileError && <p role="alert">{fileError}</p>}
      {submitError && <p className="survey-submit-error" role="alert">{submitError}</p>}
      {isRestoringOrganizationDraft && (
        <div className="survey-draft-state">
          {directoryRestoreFailed
            ? <>
              <p role="alert">Не удалось загрузить список организаций для черновика.</p>
              <button type="button" className="app-button" onClick={() => {
                setOrganizationDraftState(undefined);
                setDirectoryAttempt(attempt => attempt + 1);
              }}>Повторить попытку</button>
            </>
            : <p role="status">Восстанавливаем черновик…</p>}
        </div>
      )}
      {alreadySubmitted && (
        <div className="survey-response-already-submitted" role="status">
          <p>Вы уже отправляли ответ на эту форму.</p>
          {editAction}
        </div>
      )}
      {!alreadySubmitted && !isRestoringOrganizationDraft && (
        <>
          <PublicSurveyCompletionActionContext.Provider value={editAction}>
            <Survey model={model} />
          </PublicSurveyCompletionActionContext.Provider>
          {!publicTitle && editAction && <div className="survey-response-already-submitted">{editAction}</div>}
        </>
      )}
    </div>
  );
}
