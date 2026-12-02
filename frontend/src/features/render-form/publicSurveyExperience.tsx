import { createContext, useCallback, useSyncExternalStore, type ReactNode } from "react";
import type { Model, Question, QuestionCustomModel, QuestionDropdownModel, QuestionFileModel } from "survey-core";
import { ReactElementFactory } from "survey-react-ui";
import { ORGANIZATION_QUESTION_TYPE } from "../../entities/organization/model";
import { MAX_STORAGE_FILE_SIZE_BYTES } from "../../shared/api/storage";

const stepComponent = "app-public-survey-step";
const completionActionsComponent = "app-public-survey-completion-actions";
const deadlineFormat = new Intl.DateTimeFormat("ru-RU", {
  dateStyle: "long", timeStyle: "short", timeZone: "Europe/Moscow",
});
const sizeFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });

export type PublicSurveyExperience = { title: string; deadlineAt: string | null };

export const PublicSurveyCompletionActionContext = createContext<ReactNode>(null);

function PublicSurveyStep({ survey, deadlineAt }: { survey: Model; deadlineAt: string | null }) {
  const subscribe = useCallback((listener: () => void) => {
    survey.onCurrentPageChanged.add(listener);
    survey.onPageVisibleChanged.add(listener);
    return () => {
      survey.onCurrentPageChanged.remove(listener);
      survey.onPageVisibleChanged.remove(listener);
    };
  }, [survey]);
  const getSnapshot = () => `${survey.currentPageNo}:${survey.visiblePageCount}`;
  useSyncExternalStore(subscribe, getSnapshot);

  const firstStep = survey.currentPageNo <= 0;
  const page = survey.currentPage;
  const hasPageTitle = Boolean(survey.showPageTitles && page?.title.trim());
  const total = survey.visiblePageCount;
  const progress = !survey.isShowStartingPage && survey.currentPageNo >= 0 && total > 1
    ? `Шаг ${survey.currentPageNo + 1} из ${total}`
    : null;
  const date = firstStep && deadlineAt ? new Date(deadlineAt) : null;
  const hasDeadline = date && Number.isFinite(date.getTime());
  const mayNeedFiles = firstStep && total > 1 && survey.visiblePages.some(
    (step) => step !== page && step.questions.some(question => question.getType() === "file" && question.isRequired),
  );
  if (!progress && !hasDeadline && !mayNeedFiles) return null;
  return (
    <div className="public-survey-step">
      {hasDeadline && <p>Приём ответов до <time dateTime={date.toISOString()}>{deadlineFormat.format(date)} (мск)</time></p>}
      {mayNeedFiles && <p>На следующих шагах могут понадобиться файлы.</p>}
      {progress && (
        hasPageTitle
          ? !survey.showProgressBar && <p className="public-survey-step-count">{progress}</p>
          : <h2 data-survey-step tabIndex={-1}>{progress}</h2>
      )}
    </div>
  );
}

function appendDescription(question: Question, hint: string) {
  const description = question.description.trim();
  if (description.split("\n").includes(hint)) return;
  question.description = description ? `${description}\n${hint}` : hint;
}

export function preparePublicSurveyQuestion(question: Question, hasPersonalOrganization: boolean) {
  if (question.getType() === ORGANIZATION_QUESTION_TYPE && !hasPersonalOrganization) {
    const dropdown = (question as QuestionCustomModel).contentQuestion as QuestionDropdownModel;
    dropdown.placeholder = "Номер или название";
    dropdown.dropdownListModel.selectCaption = "Открыть список организаций";
    appendDescription(question, "Введите номер или название");
  }
  if (question.getType() !== "file") return;

  const file = question as QuestionFileModel;
  if (file.sourceType === "camera") return;
  const rules = file.renderedAcceptedTypes?.split(",").map(rule => rule.trim()).filter(Boolean) ?? [];
  const formats = rules.length > 0 && !rules.some(rule => rule === "*" || rule === "*/*")
    ? `Форматы — ${[...new Set(rules)].join(", ")}. `
    : "";
  const bytes = Math.min(file.maxSize > 0 ? file.maxSize : MAX_STORAGE_FILE_SIZE_BYTES, MAX_STORAGE_FILE_SIZE_BYTES);
  const maxSize = bytes < 1024 * 1024
    ? `${sizeFormat.format(bytes / 1024)} КиБ`
    : `${sizeFormat.format(bytes / (1024 * 1024))} МиБ`;
  appendDescription(file, `${formats}До ${maxSize} на файл.${file.allowMultiple ? " Можно выбрать несколько файлов." : ""}`);
  const caption = file.allowMultiple ? "Выбрать файлы" : "Выбрать файл";
  file.chooseButtonCaption = caption;
  file.chooseFileTitle = caption;
  if (file.sourceType === "file") {
    file.filePlaceholder = file.allowMultiple ? "Можно перетащить файлы сюда." : "Можно перетащить файл сюда.";
  }
}

export function configurePublicSurvey(model: Model, experience: PublicSurveyExperience) {
  if (!model.title.trim()) model.title = experience.title;
  // Commit the active input before pagehide, even when it never lost focus.
  model.textUpdateMode = "onTyping";
  model.onGetTitleTagName.add((sender, options) => {
    if (options.element === sender) options.tagName = "h1";
    else if (options.element.getType() === "page") options.tagName = "h2";
  });
  ReactElementFactory.Instance.registerElement(stepComponent, ({ survey, model }) => (
    <PublicSurveyStep key={stepComponent} survey={survey} deadlineAt={model.deadlineAt} />
  ));
  model.addLayoutElement({ id: stepComponent, component: stepComponent, container: "contentTop", data: experience });
  ReactElementFactory.Instance.registerElement(completionActionsComponent, () => (
    <PublicSurveyCompletionActionContext.Consumer>
      {action => action && <div className="survey-completion-actions">{action}</div>}
    </PublicSurveyCompletionActionContext.Consumer>
  ));
  model.addLayoutElement({ id: completionActionsComponent, component: completionActionsComponent, container: "footer" });
  model.onErrorCustomText.add((_survey, options) => {
    if (options.name !== "required") return;
    const question = options.obj;
    if (question.getType() === ORGANIZATION_QUESTION_TYPE) {
      options.text = "Выберите организацию из списка.";
    }
    if (question.getType() === "file") {
      options.text = (question as QuestionFileModel).sourceType === "camera" ? "Сделайте снимок." : "Прикрепите файл.";
    }
  });
}
