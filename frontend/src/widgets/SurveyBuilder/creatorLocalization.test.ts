import { describe, expect, it } from "vitest";
import { Model, type QuestionMatrixDropdownModel, type QuestionMultipleTextModel } from "survey-core";
import { editorLocalization, PropertyGridModel } from "survey-creator-core";
import { registerCustomSurveyQuestionTypes } from "../../entities/survey/model/surveyQuestionTypes";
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

  it("uses the same input placeholder label across the property grid", () => {
    configureCreatorLocalization();
    registerCustomSurveyQuestionTypes();
    const types = [
      "dropdown", "organization", "text", "comment", "tagbox", "matrixdropdown", "matrixdynamic",
      "number", "integer", "date", "time", "datetime", "email",
    ];
    const survey = new Model({ elements: [
      ...types.map(type => ({ type, name: type })),
      { type: "multipletext", name: "fields", items: [{ name: "field" }] },
      { type: "matrixdropdown", name: "matrix", columns: ["text", "dropdown", "tagbox"].map(
        cellType => ({ name: cellType, cellType }),
      ) },
    ] });
    const fields = survey.getQuestionByName("fields") as QuestionMultipleTextModel;
    const matrix = survey.getQuestionByName("matrix") as QuestionMatrixDropdownModel;
    const objects = [...types.map(type => survey.getQuestionByName(type)), ...fields.items, ...matrix.columns];

    for (const object of objects) {
      const grid = new PropertyGridModel(object);
      expect(grid.survey.getQuestionByName("placeholder")?.title, object.name).toBe("Подсказка в поле ввода");
      grid.survey.dispose();
    }
    survey.dispose();
  });
});
