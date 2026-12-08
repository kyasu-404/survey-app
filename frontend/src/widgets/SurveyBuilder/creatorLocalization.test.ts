import { describe, expect, it } from "vitest";
import { editorLocalization } from "survey-creator-core";
import { configureCreatorLocalization } from "./creatorLocalization";

describe("Russian Creator localization", () => {
  it("uses form terminology and translates theme options in context", () => {
    configureCreatorLocalization();

    expect(editorLocalization.getLocaleStrings("ru")).toMatchObject({
      ed: {
        saveSurveyTooltip: "Сохранить форму",
        surveySettingsTooltip: "Свойства формы",
        surveyTypeName: "Форма",
        undo: "Отменить",
      },
      p: { logoFit: "Масштабирование логотипа" },
      pe: {
        survey: { title: "Название формы" },
        surveyTitlePlaceholder: "Введите заголовок формы",
        question: { state: "Сворачивание вопроса", titleLocation: "Расположение заголовка" },
        tabs: { layout: { base: "Расположение", panel: "Расположение раздела", question: "Расположение" } },
      },
      pv: {
        acceptedCategories: { custom: "Пользовательский", image: "Изображения" },
        backgroundColorSwitch: { custom: "Пользовательский" },
        headerView: { basic: "Базовый", advanced: "Расширенный" },
        logoFit: { none: "Исходный размер", contain: "Вписать", cover: "Обрезать по рамке", fill: "Растянуть" },
        state: { default: "Не сворачивать" },
        collapsed: "Свёрнут",
        expanded: "Развёрнут",
        left: "Слева",
        right: "Справа",
        survey: "Форма",
      },
      theme: {
        fontFamily: "Шрифт",
        fontWeightRegular: "Обычный",
        fontWeightBold: "Полужирный",
        primaryDarkColor: "При наведении",
        borderLight: "Светлее",
        boxShadowBlur: "Размытие",
      },
    });
  });
});
