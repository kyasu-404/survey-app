import { surveyLocalization } from "survey-core";
import "survey-core/i18n/russian";
import { editorLocalization } from "survey-creator-core";
import "survey-creator-core/i18n/russian";

const emptyPanel = "Перетащите элемент с панели инструментов";
const emptyPage = "Страница пуста. Перетащите элемент с панели инструментов или нажмите на него";
const elementProperties = "Свойства элемента";
const formProperties = "Свойства формы";
const saveForm = "Сохранить форму";
const titleFont = "Шрифт заголовка формы";
const descriptionFont = "Шрифт описания формы";
const customOption = "Пользовательский";
const inheritedWidths = { survey: "По ширине формы", container: "По ширине контейнера" };

export function configureCreatorLocalization() {
  const strings = editorLocalization.getLocaleStrings("ru");
  const pe = strings.pe ?? {};
  const pv = strings.pv ?? {};

  Object.assign(strings, {
    ed: {
      ...strings.ed,
      settings: elementProperties,
      settingsTooltip: elementProperties,
      surveySettings: formProperties,
      surveySettingsTooltip: formProperties,
      surveyTypeName: "Форма",
      saveSurvey: saveForm,
      saveSurveyTooltip: saveForm,
      surveyResults: "Результаты формы",
      surveyPlaceHolder: "Форма пуста. Добавьте первый вопрос.",
      panelPlaceHolder: emptyPanel,
      panelPlaceHolderMobile: emptyPanel,
      pagePlaceHolder: emptyPage,
      pagePlaceHolderMobile: emptyPage,
    },
    pe: {
      ...pe,
      survey: { ...pe.survey, title: "Название формы", description: "Описание формы", readOnly: "Форма только для чтения" },
      placeholder: "Подсказка в поле ввода",
      surveyTitlePlaceholder: "Введите заголовок формы",
      surveyDescriptionPlaceholder: "Кому нужно заполнить форму и что подготовить",
      questionsOnPageMode: "Размещение вопросов",
      maxFiles: "Лимит файлов в этом вопросе",
      question: {
        ...pe.question,
        state: "Сворачивание вопроса",
        titleLocation: "Расположение заголовка",
        descriptionLocation: "Расположение описания",
        errorLocation: "Расположение сообщений об ошибках",
        indent: "Внутренний отступ",
        width: "Ширина вопроса",
      },
      tabs: {
        ...pe.tabs,
        choices: "Варианты ответа",
        choicesByUrl: "Загрузка вариантов по ссылке",
        rateValues: "Значения шкалы",
        pages: "Страницы",
        mask: "Маска ввода",
        logo: "Логотип в заголовке формы",
        layout: { ...pe.tabs?.layout, base: "Расположение", panel: "Расположение раздела", question: "Расположение" },
      },
      theme: {
        ...pe.theme,
        questionBackgroundTransparency: "Непрозрачность поля ввода",
        fontSize: "Размер шрифта формы",
        scale: "Масштаб формы",
        pageDescription: "Шрифт описания страницы",
        questionDescription: "Шрифт описания вопроса",
        "--sjs-font-family": "Шрифт формы",
        "--sjs-border-default": "Цвет границы",
      },
      "header@header": {
        ...pe["header@header"],
        surveyTitle: titleFont,
        surveyDescription: descriptionFont,
        headerTitle: titleFont,
        headerDescription: descriptionFont,
        titlePositionX: "Выравнивание заголовка формы",
        descriptionPositionX: "Выравнивание описания формы",
      },
    },
    pehelp: {
      ...strings.pehelp,
      logoFit: "Вписать — целиком. Обрезать — по рамке. Растянуть — без сохранения пропорций.",
      header: {
        ...strings.pehelp?.header,
        inheritWidthFrom: "Вариант «По ширине контейнера» подстраивает заголовок под контейнер формы.",
        textAreaWidth: "Ширина текста заголовка в пикселях.",
        overlapEnabled: "Форма частично перекрывает заголовок.",
      },
    },
    pv: {
      ...pv,
      right: "Справа",
      center: "По центру",
      middle: "Посередине",
      leftRight: "Слева и справа",
      survey: "Форма",
      logoFit: { none: "Исходный размер", contain: "Вписать", cover: "Обрезать по рамке", fill: "Растянуть" },
      state: { ...pv.state, default: "Не сворачивать" },
      panelsState: { ...pv.panelsState, default: "Не сворачивать", firstExpanded: "Развернуть первый" },
      collapsed: "Свёрнут",
      expanded: "Развёрнут",
      acceptedCategories: { ...pv.acceptedCategories, custom: customOption },
      backgroundColorSwitch: { ...pv.backgroundColorSwitch, none: "Без цвета", custom: customOption },
      headerView: { ...pv.headerView, basic: "Базовый", advanced: "Расширенный" },
      inheritWidthFrom: { ...pv.inheritWidthFrom, ...inheritedWidths },
      progressBarInheritWidthFrom: { ...pv.progressBarInheritWidthFrom, ...inheritedWidths },
      backgroundImageFit: { ...pv.backgroundImageFit, tile: "Повторять" },
      colorPalette: { ...pv.colorPalette, light: "Светлая", dark: "Тёмная" },
    },
    p: { ...strings.p, widthMode: "Ширина формы", logoFit: "Масштабирование логотипа" },
    theme: {
      ...strings.theme,
      primaryDarkColor: "При наведении",
      primaryLightColor: "При выборе",
      primaryForecolorLight: "Цвет в неактивном состоянии",
      borderLight: "Светлее",
      fontFamily: "Шрифт",
      fontWeightRegular: "Обычный",
      fontWeightSemiBold: "Средний",
      fontWeightBold: "Полужирный",
      fontWeightHeavy: "Сверхжирный",
      placeholderColor: "Цвет подсказки в поле",
      boxShadowBlur: "Размытие",
      boxShadowSpread: "Растяжение",
      boxShadowDrop: "Внешняя",
      boxShadowInner: "Внутренняя",
    },
    qt: { ...strings.qt, panel: "Раздел" },
    tabs: { ...strings.tabs, designer: "Конструктор", preview: "Превью", logic: "Логика формы", theme: "Темы" },
  });

  surveyLocalization.defaultLocale = "ru";
  editorLocalization.currentLocale = "ru";
}
