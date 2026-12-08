import { useId, useMemo, useState } from "react";
import { useToast } from "../../app/providers/ToastProvider";
import { routes } from "../../app/routes";
import { compareOrganizationNumbers, getOrganizationTypeLabel } from "../../entities/organization/model";
import { ORGANIZATION_TYPES, type EducationOrganization, type OrganizationType } from "../../entities/organization/types";
import { copyTextToClipboard } from "../../shared/lib/browser";
import { isValidEmailAddress } from "../../shared/lib/email";
import { Icon } from "../../shared/ui/Icon";
import { ModalHeading } from "../../shared/ui/ModalHeading";
import { useModalSurface } from "../../shared/ui/useModalSurface";

const organizationNameOrder = new Intl.Collator("ru", { numeric: true });

function groupOrganizations(organizations: EducationOrganization[]) {
  return ORGANIZATION_TYPES.map(type => ({
    type,
    organizations: organizations.filter(organization => organization.organization_type === type)
      .sort((left, right) => {
        const byNumber = type === "udod" ? 0 : compareOrganizationNumbers(left.number, right.number);
        return byNumber || organizationNameOrder.compare(left.alias, right.alias);
      }),
  })).filter(group => group.organizations.length > 0);
}

function formatReminderMessage(formTitle: string, formLink: string, groups: { type: OrganizationType; organizations: EducationOrganization[] }[]) {
  const lines = groups.map(({ type, organizations }) => {
    const names = organizations.map(organization => type === "udod" ? organization.alias : organization.number?.trim() || organization.alias);
    return `${getOrganizationTypeLabel(type, type === "udod")}: ${names.join(", ")}`;
  });
  return `Уважаемые коллеги!\n\nПо форме «${formTitle}» до сих пор не отчитались:\n\n${lines.join("\n")}\n\nОткрыть форму: ${formLink}`;
}

export function PrepareReminderMessageModal({ formId, formTitle, personalLinksEnabled, organizations, onClose }: {
  formId: string;
  formTitle: string;
  personalLinksEnabled: boolean;
  organizations: EducationOrganization[];
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const dialog = useModalSurface();
  const titleId = useId();
  const linkNoticeId = useId();
  const emailNoticeId = useId();
  const groups = useMemo(() => groupOrganizations(organizations), [organizations]);
  const [message, setMessage] = useState(() =>
    formatReminderMessage(formTitle, `${window.location.origin}${routes.survey(formId)}`, groups),
  );
  const allAddresses = groups.flatMap(group => group.organizations.map(organization => organization.email?.trim() ?? ""));
  const validAddresses = allAddresses.filter(isValidEmailAddress);
  const invalidAddressCount = allAddresses.length - validAddresses.length;
  const addresses = [...new Set(validAddresses)].join(", ");

  async function copy(value: string, success: string) {
    const copied = await copyTextToClipboard(value).catch(() => false);
    showToast(copied ? success : "Не удалось скопировать. Выделите текст и скопируйте вручную.", copied ? "success" : "warning");
  }

  return (
    <dialog
      ref={dialog}
      className="modal-card card dashboard-share-modal"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <ModalHeading className="dashboard-qr-modal-header" onClose={onClose} closeClassName="dashboard-qr-close-button">
        <h2 className="dashboard-qr-modal-title" id={titleId}>Подготовить сообщение</h2>
      </ModalHeading>
      <div className="dashboard-share-panel reminder-message-panel">
        {groups.length === 0 ? (
          <p>Нет организаций, которым нужно напоминание.</p>
        ) : (
          <>
            {personalLinksEnabled && (
              <div className="dashboard-share-notice" id={linkNoticeId} role="note">
                <Icon name="info" size={20} />
                <span>Для формы включены персональные ссылки. В сообщение добавлена общая ссылка, по которой получатель сам выбирает организацию.</span>
              </div>
            )}
            <section className="reminder-message-section">
              <label className="dashboard-share-field">
                <span>Сообщение для копирования</span>
                <textarea rows={9} value={message} aria-describedby={personalLinksEnabled ? linkNoticeId : undefined} onChange={(event) => setMessage(event.target.value)} />
              </label>
              <button type="button" className="button-primary" disabled={!message.trim()} onClick={() => void copy(message, "Сообщение скопировано")}>
                Копировать сообщение
              </button>
            </section>
            <section className="reminder-message-section">
              <label className="dashboard-share-field">
                <span>Адреса электронной почты</span>
                <textarea rows={4} value={addresses} readOnly placeholder="Нет корректных адресов" aria-describedby={invalidAddressCount > 0 ? emailNoticeId : undefined} />
              </label>
              {invalidAddressCount > 0 && (
                <p className="dashboard-share-notice" id={emailNoticeId}>Организаций без корректного email: {invalidAddressCount}.</p>
              )}
              <button type="button" className="app-button" disabled={!addresses} onClick={() => void copy(addresses, "Адреса скопированы")}>
                Копировать адреса
              </button>
            </section>
          </>
        )}
      </div>
    </dialog>
  );
}
