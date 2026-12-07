import { ModalHeading } from "../../shared/ui/ModalHeading";
import { AnimatedTabs } from "../../shared/ui/AnimatedTabs";
import { useId, useState } from "react";
import { getOrganizationDisplayName, getOrganizationTypeLabel } from "../../entities/organization/model";
import type { OrganizationType } from "../../entities/organization/types";
import type {
  ResponseQuestionAnalysisKind,
  ResponseReport,
  ResponseReportGroup,
  ResponseReportMetric,
  ResponseReportValue,
} from "../../entities/response/lib/responseReport";
import { MailDeliveryPanel } from "../../features/mail-composer/MailDeliveryPanel";
import { useLegacyModalDialog } from "../../shared/ui/useLegacyModalDialog";
import { PrepareReminderMessageModal } from "./PrepareReminderMessageModal";
import { ReminderConfirmationModal } from "./ReminderConfirmationModal";

const ANALYSIS_KIND_LABELS: Record<ResponseQuestionAnalysisKind, string> = {
  "single-choice": "Распределение ответов",
  "multiple-choice": "Распределение выборов",
  numeric: "Числовая статистика",
  rating: "Распределение оценок",
  date: "Распределение по датам",
  time: "Распределение по времени",
  text: "Текстовые ответы",
  ranking: "Позиции вариантов",
  matrix: "Статистика строк и столбцов",
  attachment: "Вложения",
};

function Metrics({ metrics }: { metrics: ResponseReportMetric[] }) {
  if (metrics.length === 0) return null;

  return (
    <div className="response-report-metrics">
      {metrics.map((metric) => (
        <div key={`${metric.label}-${metric.value}`}>
          <span>{metric.label}</span>
          <strong>{metric.value}</strong>
        </div>
      ))}
    </div>
  );
}

function Distribution({ values }: { values: ResponseReportValue[] }) {
  if (values.length === 0) return null;

  return (
    <div className="response-report-values">
      {values.map((value) => (
        <div key={value.label} className="response-report-value">
          <div className="response-report-value-copy">
            <span>{value.label}</span>
            <strong>{value.count} · {value.percentage}%</strong>
          </div>
          <div className="response-report-value-track" aria-hidden="true">
            <span style={{ width: `${Math.min(100, value.percentage)}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Group({ group }: { group: ResponseReportGroup }) {
  return (
    <div className="response-report-group">
      <h4>{group.label}</h4>
      <Metrics metrics={group.metrics} />
      <Distribution values={group.values} />
    </div>
  );
}

export function ResponseReportModal({
  report,
  formId,
  formTitle,
  personalLinksEnabled,
  organizationTypes,
  canSendReminders,
  isRefreshingReport,
  onRefreshReport,
  onClose,
}: {
  report: ResponseReport;
  formId: string;
  formTitle: string;
  personalLinksEnabled: boolean;
  organizationTypes: OrganizationType[];
  canSendReminders: boolean;
  isRefreshingReport: boolean;
  onRefreshReport: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"statistics" | "coverage">("statistics");
  const [reminderDialog, setReminderDialog] = useState<"mail" | "message" | null>(null);
  const [isMailActivityOpen, setIsMailActivityOpen] = useState(false);
  const isReminderDialogOpen = canSendReminders && reminderDialog !== null;
  const titleId = useId();
  const dialogRef = useLegacyModalDialog({
    onClose,
    disabled: isReminderDialogOpen,
  });
  const coverage = report.organizationCoverage;

  async function prepareMessage() {
    if (!isRefreshingReport && await onRefreshReport()) {
      setReminderDialog((current) => current ?? "message");
    }
  }

  return (
    <div className="modal-backdrop response-report-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !isReminderDialogOpen && onClose()}>
      <div
        ref={dialogRef}
        className="modal-card card response-report-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <ModalHeading className="response-report-header" onClose={onClose} disabled={isReminderDialogOpen} closeClassName="responses-export-button">
          <div>
            <p>Аналитика формы</p>
            <h2 id={titleId}>Отчёт по ответам</h2>
          </div>
        </ModalHeading>

        <AnimatedTabs className="response-report-tabs" role="tablist" aria-label="Разделы отчёта">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "statistics"}
            className={activeTab === "statistics" ? "active" : ""}
            onClick={() => setActiveTab("statistics")}
          >
            Статистика
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "coverage"}
            className={activeTab === "coverage" ? "active" : ""}
            disabled={!coverage}
            title={!coverage ? "Добавьте в форму поле «Организация», чтобы включить учёт сдавших" : undefined}
            onClick={() => setActiveTab("coverage")}
          >
            Учёт сдавших
          </button>
        </AnimatedTabs>

        {activeTab === "statistics" && (
          <div role="tabpanel" className="response-report-tab-panel">
            <div className="response-report-summary">
              <div><span>Всего ответов</span><strong>{report.totalResponses}</strong></div>
              <div><span>Вопросов в анализе</span><strong>{report.questionReports.length}</strong></div>
            </div>

            {!coverage && (
              <p className="response-report-coverage-note">
                Учёт сдавших недоступен: в форме нет поля «Организация».
              </p>
            )}

            <section className="response-report-section">
              <h3>Анализ вопросов</h3>
              {report.questionReports.length === 0 ? (
                <p className="response-report-empty">В форме нет вопросов, доступных для статистического анализа.</p>
              ) : (
                <div className="response-report-questions">
                  {report.questionReports.map((question) => (
                    <article key={question.name} className="response-report-question">
                      {question.groupTitles?.length ? <p className="response-report-question-path">{question.groupTitles.join(" / ")}</p> : null}
                      <div className="response-report-question-heading">
                        <strong>{question.title}</strong>
                        <span>{ANALYSIS_KIND_LABELS[question.kind]}</span>
                      </div>
                      <Metrics metrics={question.metrics} />
                      <Distribution values={question.values} />
                      {question.groups.length > 0 && (
                        <div className="response-report-groups">
                          {question.groups.map((group) => <Group key={group.label} group={group} />)}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === "coverage" && coverage && (
          <div role="tabpanel" className="response-report-tab-panel">
            <div className="response-report-summary">
              <div><span>Всего организаций</span><strong>{coverage.expectedCount}</strong></div>
              <div><span>Сдали</span><strong>{coverage.submittedCount}</strong></div>
              <div><span>Не сдали</span><strong>{coverage.missingOrganizations.length}</strong></div>
            </div>

            <div className="response-report-organization-types">
              <span>Типы ОУ в учёте</span>
              <strong>{organizationTypes.map((type) => getOrganizationTypeLabel(type)).join(", ")}</strong>
            </div>

            <section className="response-report-section">
              <div className="response-report-coverage-heading">
                <h3>Статус сдачи</h3>
                {canSendReminders && (
                  <div className="response-report-mail-actions">
                    <button
                      type="button"
                      className="app-button"
                      onClick={() => setIsMailActivityOpen((current) => !current)}
                    >
                      {isMailActivityOpen ? "Скрыть статусы" : "Статусы отправки"}
                    </button>
                    <button
                      type="button"
                      className="app-button"
                      onClick={() => void prepareMessage()}
                      aria-disabled={isRefreshingReport}
                    >
                      {isRefreshingReport ? "Обновляем список…" : "Подготовить сообщение"}
                    </button>
                    <button
                      type="button"
                      className="button-primary"
                      onClick={() => setReminderDialog("mail")}
                      disabled={coverage.missingOrganizations.length === 0}
                    >
                      Отправить напоминание
                    </button>
                  </div>
                )}
              </div>
              {coverage.expectedCount === 0 ? (
                <p className="response-report-empty">Для формы не выбраны организации.</p>
              ) : (
                <div className="response-report-missing-table-shell">
                  <table className="responses-table response-report-missing-table">
                    <thead><tr><th>Тип ОУ</th><th>Организация</th><th>Email</th><th>Статус</th></tr></thead>
                    <tbody>
                      {coverage.submittedOrganizations.map((organization) => (
                        <tr key={organization.id}>
                          <td>{getOrganizationTypeLabel(organization.organization_type, true)}</td>
                          <td>{getOrganizationDisplayName(organization)}</td>
                          <td><a href={`mailto:${organization.email}`}>{organization.email}</a></td>
                          <td><span className="response-report-status submitted">Сдано</span></td>
                        </tr>
                      ))}
                      {coverage.missingOrganizations.map((organization) => (
                        <tr key={organization.id}>
                          <td>{getOrganizationTypeLabel(organization.organization_type, true)}</td>
                          <td>{getOrganizationDisplayName(organization)}</td>
                          <td><a href={`mailto:${organization.email}`}>{organization.email}</a></td>
                          <td><span className="response-report-status missing">Не сдано</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {isMailActivityOpen && canSendReminders && (
              <MailDeliveryPanel
                formId={formId}
                preferredBatchId={null}
                onClose={() => setIsMailActivityOpen(false)}
              />
            )}
          </div>
        )}
      </div>
      {canSendReminders && reminderDialog === "mail" && (
        <ReminderConfirmationModal
          formId={formId}
          onCancel={() => setReminderDialog(null)}
        />
      )}
      {canSendReminders && reminderDialog === "message" && coverage && (
        <PrepareReminderMessageModal
          formId={formId}
          formTitle={formTitle}
          personalLinksEnabled={personalLinksEnabled}
          organizations={coverage.missingOrganizations}
          onClose={() => setReminderDialog(null)}
        />
      )}
    </div>
  );
}
