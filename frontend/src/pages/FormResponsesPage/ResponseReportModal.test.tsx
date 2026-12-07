import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ResponseReport } from "../../entities/response/lib/responseReport";
import { ResponseReportModal } from "./ResponseReportModal";

vi.mock("./ReminderConfirmationModal", () => ({
  ReminderConfirmationModal: ({ formId }: { formId: string }) => <div>Редактор напоминаний {formId}</div>,
}));

vi.mock("../../features/mail-composer/MailDeliveryPanel", () => ({
  MailDeliveryPanel: () => <div>Журнал отправки</div>,
}));

const baseReport: ResponseReport = {
  totalResponses: 2,
  questionReports: [{
    name: "choice",
    title: "Выберите вариант",
    type: "radiogroup",
    kind: "single-choice",
    answeredCount: 2,
    missingCount: 0,
    metrics: [{ label: "Ответили", value: "2" }],
    values: [
      { label: "Да", count: 1, percentage: 50 },
      { label: "Нет", count: 1, percentage: 50 },
    ],
    groups: [],
  }],
  organizationCoverage: null,
};

const submittedOrganization = {
  id: "org-1",
  organization_type: "school" as const,
  is_archived: false,
  number: "1",
  alias: "ГБОУ",
  email: "one@example.ru",
  created_at: "2026-08-03T00:00:00.000Z",
  updated_at: "2026-08-03T00:00:00.000Z",
};

const missingOrganization = {
  ...submittedOrganization,
  id: "org-2",
  number: "2",
  email: "two@example.ru",
};

const messageProps = {
  formTitle: "Название формы",
  personalLinksEnabled: false,
  isRefreshingReport: false,
  onRefreshReport: async () => true,
};

describe("ResponseReportModal", () => {
  it("shows type-specific statistics and disables submission tracking without an organization field", () => {
    render(
      <ResponseReportModal
        {...messageProps}
        report={baseReport}
        formId="form-1"
        organizationTypes={["school", "kindergarten"]}
        canSendReminders
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("tab", { name: "Статистика" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Учёт сдавших" })).toBeDisabled();
    expect(screen.getByText("Распределение ответов")).toBeInTheDocument();
    expect(screen.getAllByText("1 · 50%", { selector: "strong" })).toHaveLength(2);
    expect(screen.getByText(/Учёт сдавших недоступен/)).toBeInTheDocument();
    expect(screen.queryByText(/Пропущено:/)).not.toBeInTheDocument();
  });

  it("separates organization submission tracking into its own tab", async () => {
    render(
      <ResponseReportModal
        {...messageProps}
        report={{
          ...baseReport,
          organizationCoverage: {
            expectedCount: 2,
            submittedCount: 1,
            submittedOrganizations: [submittedOrganization],
            missingOrganizations: [missingOrganization],
          },
        }}
        formId="form-1"
        organizationTypes={["school", "odo"]}
        canSendReminders
        onClose={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole("tab", { name: "Учёт сдавших" }));

    expect(screen.getByRole("heading", { name: "Статус сдачи" })).toBeInTheDocument();
    expect(screen.getByText("Типы ОУ в учёте")).toBeInTheDocument();
    expect(screen.getByText("Школы, ОДО")).toBeInTheDocument();
    expect(screen.getByText("Сдано")).toBeInTheDocument();
    expect(screen.getByText("Не сдано")).toBeInTheDocument();
    expect(screen.queryByText("Выберите вариант")).not.toBeInTheDocument();
  });

  it("opens the reminder composer from submission tracking", async () => {
    render(
      <ResponseReportModal
        {...messageProps}
        report={{
          ...baseReport,
          organizationCoverage: {
            expectedCount: 1,
            submittedCount: 0,
            submittedOrganizations: [],
            missingOrganizations: [missingOrganization],
          },
        }}
        formId="form-1"
        organizationTypes={["school"]}
        canSendReminders
        onClose={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole("tab", { name: "Учёт сдавших" }));
    await userEvent.click(screen.getByRole("button", { name: "Отправить напоминание" }));
    expect(screen.getByText("Редактор напоминаний form-1")).toBeVisible();
  });
});


it("lets non-authors view coverage without offering mail actions", async () => {
  render(<ResponseReportModal {...messageProps} report={{...baseReport,organizationCoverage:{expectedCount:1,submittedCount:0,submittedOrganizations:[],missingOrganizations:[missingOrganization]}}} formId="form" organizationTypes={["school"]} canSendReminders={false} onClose={vi.fn()}/>);
  await userEvent.click(screen.getByRole("tab", { name: "Учёт сдавших" }));
  expect(screen.getByRole("heading", { name: "Статус сдачи" })).toBeVisible();
  expect(screen.getByText(missingOrganization.email)).toBeVisible();
  expect(screen.queryByRole("button",{name:"Отправить напоминание"})).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Подготовить сообщение" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Статусы отправки" })).not.toBeInTheDocument();
});
