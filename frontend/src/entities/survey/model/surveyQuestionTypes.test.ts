import { describe, expect, it } from "vitest";
import { Model, type QuestionCustomModel, type QuestionDropdownModel, type QuestionFileModel } from "survey-core";
import { MAX_FILES_PER_QUESTION, QUESTION_TYPES, QUESTION_TYPE_DEFINITIONS, registerCustomSurveyQuestionTypes } from "./surveyQuestionTypes";
import { sanitizeSurveySchema } from "./surveySchemaSecurity";
import type { SurveySchema } from "../types";
import { formatResponsesForTable } from "../../response/lib/responsesExport";
import { createResponseReport } from "../../response/lib/responseReport";

describe("file questions", () => {
  it("caps maxFiles at 20 in runtime models and serializes only non-default values", () => {
    registerCustomSurveyQuestionTypes();
    const cases = [
      [{}, MAX_FILES_PER_QUESTION, undefined],
      [{ maxFiles: 1000 }, MAX_FILES_PER_QUESTION, undefined],
      [{ maxFiles: 20 }, MAX_FILES_PER_QUESTION, undefined],
      [{ maxFiles: 0 }, MAX_FILES_PER_QUESTION, undefined],
      [{ maxFiles: 5 }, 5, 5],
    ] as const;

    for (const [properties, expectedValue, expectedSerialized] of cases) {
      const survey = new Model({ elements: [{ type: "file", name: "attachment", allowMultiple: true, ...properties }] });
      const question = survey.getQuestionByName("attachment") as QuestionFileModel;
      expect(question.maxFiles).toBe(expectedValue);
      const serialized = (survey.toJSON() as { pages: Array<{ elements: Array<{ maxFiles?: number }> }> }).pages[0].elements[0];
      expect(serialized.maxFiles).toBe(expectedSerialized);
      survey.dispose();
    }
  });
});

describe("organization questions", () => {
  it("uses the default placeholder on a newly added question", () => {
    registerCustomSurveyQuestionTypes();
    const survey = new Model();
    const question = survey.addNewPage("page1").addNewQuestion("organization", "org") as QuestionCustomModel;
    expect((question.contentQuestion as QuestionDropdownModel).placeholder).toBe("Номер или название");
    survey.dispose();
  });

  it.each([
    ["missing", {}, "Номер или название"],
    ["empty", { placeholder: "" }, "Номер или название"],
    ["legacy with a typographic ellipsis", { placeholder: "Начните вводить название…" }, "Номер или название"],
    ["legacy with three dots", { placeholder: "Начните вводить название..." }, "Номер или название"],
    ["custom", { placeholder: "Выберите свою организацию" }, "Выберите свою организацию"],
  ] as const)("loads the %s placeholder", (_case, properties, expected) => {
    registerCustomSurveyQuestionTypes();
    const survey = new Model({ elements: [{ type: "organization", name: "org", ...properties }] });
    const question = survey.getQuestionByName("org") as QuestionCustomModel;
    expect((question.contentQuestion as QuestionDropdownModel).placeholder).toBe(expected);
    survey.dispose();
  });

  it("round-trips an edited placeholder and restores the default when cleared", () => {
    registerCustomSurveyQuestionTypes();
    const survey = new Model({ elements: [{ type: "organization", name: "org" }] });
    const question = survey.getQuestionByName("org") as QuestionCustomModel;
    const dropdown = question.contentQuestion as QuestionDropdownModel;
    dropdown.placeholder = "Введите название школы";
    const schema = survey.toJSON() as SurveySchema;
    expect(schema.pages[0].elements[0]).toMatchObject({ placeholder: "Введите название школы" });
    const restored = new Model(schema);
    const restoredDropdown = (restored.getQuestionByName("org") as QuestionCustomModel).contentQuestion as QuestionDropdownModel;
    expect(restoredDropdown.placeholder).toBe("Введите название школы");
    restoredDropdown.placeholder = "";
    expect(restoredDropdown.placeholder).toBe("Номер или название");
    survey.dispose();
    restored.dispose();
  });
});

describe("section panels", () => {
  it("round-trips a standalone heading without an answer or required validation", () => {
    registerCustomSurveyQuestionTypes();
    const survey = new Model({ elements: [{ type: "sectiontitle", name: "heading", title: "Контакты", isRequired: true }, { type: "text", name: "phone", isRequired: true }] });
    const heading = survey.getQuestionByName("heading");
    expect(heading.getType()).toBe("sectiontitle");
    expect(heading.isRequired).toBe(false);
    expect(survey.validate()).toBe(false);
    survey.setValue("phone", "123");
    expect(survey.validate()).toBe(true);
    expect(survey.data).toEqual({ phone: "123" });
    heading.title = "Связь";
    const restored = new Model(sanitizeSurveySchema(survey.toJSON() as SurveySchema));
    expect(restored.getQuestionByName("heading").title).toBe("Связь");
    expect(restored.data).toEqual({});
    survey.dispose(); restored.dispose();
  });
  it("uses a native panel, preserves nested questions and an edited title after saving", () => {
    registerCustomSurveyQuestionTypes();
    registerCustomSurveyQuestionTypes();
    expect(QUESTION_TYPES).toContain("sectiontitle");
    expect(QUESTION_TYPE_DEFINITIONS[0]).toMatchObject({ name: "panel", title: "Раздел", defaultQuestionTitle: "Раздел", category: "basic" });
    const survey = new Model({ pages: [{ elements: [{
      type: "panel", name: "section1", title: "Раздел", elements: [
        { type: "text", name: "answer", title: "Ответ", isRequired: true },
      ],
    }] }] });
    const panel = survey.getPanelByName("section1");
    expect(panel.getType()).toBe("panel");
    expect(panel.isRequired).toBe(false);
    panel.title = "Информационная безопасность";
    expect(survey.validate()).toBe(false);
    survey.setValue("answer", "Проверено");
    expect(survey.validate()).toBe(true);
    expect(survey.data).toEqual({ answer: "Проверено" });
    const restored = new Model(sanitizeSurveySchema(survey.toJSON() as SurveySchema));
    expect(restored.getPanelByName("section1").title).toBe("Информационная безопасность");
    expect(restored.getPanelByName("section1").questions[0].name).toBe("answer");
    survey.dispose();
    restored.dispose();
  });

  it("limits grouping to the panel's children and analyzes their answers", () => {
    const schema: SurveySchema = { pages: [{ elements: [
      { type: "panel", name: "section1", title: "Раздел", elements: [{ type: "text", name: "answer", title: "Ответ" }] },
      { type: "panel", name: "section2", title: "Раздел", elements: [{ type: "expression", name: "total", title: "Итого" }] },
      { type: "text", name: "outside", title: "Вне разделов" },
    ] }] };
    const responses = [{ id: "r1", form_id: "f1", created_at: "2026-09-10T09:00:00Z", data: { answer: "Проверено", total: 5, outside: "Отдельно" } }];
    const table = formatResponsesForTable(responses, schema);
    expect(table.columns.map(c => c.header)).toEqual(["Дата ответа", "Раздел", "Ответ", "Раздел", "Итого", "Вне разделов"]);
    expect(table.rows[0]["section:section1"]).toBe("");
    expect(table.columns.find(c => c.key === "answer:outside")?.section).toBeUndefined();
    const report = createResponseReport(responses, schema);
    expect(report.questionReports.map(q => q.name)).toEqual(["answer", "outside"]);
    expect(report.questionReports[0].groupTitles).toEqual(["Раздел"]);
    expect(report.questionReports[1].groupTitles).toBeUndefined();
  });
});
