import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EducationOrganization } from "../../entities/organization/types";
import OrganizationsPage from "./OrganizationsPage";

const {
  authState,
  createOrganization,
  deleteAllOrganizations,
  deleteOrganization,
  exportOrganizationsXlsx,
  getOrganizations,
  importOrganizations,
  parseOrganizationsXlsx,
  showToast,
  updateOrganization,
} = vi.hoisted(() => ({
  authState: { profile: { role: "admin" } as { role: string } | null },
  createOrganization: vi.fn(),
  deleteAllOrganizations: vi.fn(),
  deleteOrganization: vi.fn(),
  exportOrganizationsXlsx: vi.fn(),
  getOrganizations: vi.fn(),
  importOrganizations: vi.fn(),
  parseOrganizationsXlsx: vi.fn(),
  showToast: vi.fn(),
  updateOrganization: vi.fn(),
}));

vi.mock("../../app/providers/AuthProvider", () => ({ useAuth: () => authState }));
vi.mock("../../app/providers/ToastProvider", () => ({ useToast: () => ({ showToast }) }));
vi.mock("../../entities/organization/api", () => ({
  createOrganization,
  deleteAllOrganizations,
  deleteOrganization,
  getOrganizations,
  importOrganizations,
  updateOrganization,
}));
vi.mock("../../entities/organization/xlsx", () => ({
  exportOrganizationsXlsx,
  parseOrganizationsXlsx,
}));

const organizations: EducationOrganization[] = [
  {
    id: "org-1",
    organization_type: "school",
    number: "123",
    alias: "ГБОУ",
    email: "school@example.ru",
    is_archived: false,
    created_at: "2026-08-03T00:00:00.000Z",
    updated_at: "2026-08-03T00:00:00.000Z",
  },
  {
    id: "org-2",
    organization_type: "udod",
    number: null,
    alias: "ДДТ",
    email: "ddt@example.ru",
    is_archived: false,
    created_at: "2026-08-03T00:00:00.000Z",
    updated_at: "2026-08-03T00:00:00.000Z",
  },
];

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <OrganizationsPage />
    </QueryClientProvider>,
  );
}

describe("OrganizationsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.profile = { role: "admin" };
    getOrganizations.mockResolvedValue(organizations);
    updateOrganization.mockResolvedValue(organizations[1]);
  });

  it("shows directory filters and the requested table columns", async () => {
    renderPage();

    expect(await screen.findByRole("heading", { name: "Справочник ОУ" })).toBeInTheDocument();
    ["Все", "Школы", "Сады", "ОДО", "УДОДы"].forEach((name) => {
      expect(screen.getByRole("tab", { name })).toBeInTheDocument();
    });
    await screen.findByText("ГБОУ");
    expect(screen.getByRole("button", { name: "Добавить +" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Импорт XLSX/ })).toHaveClass("organizations-file-button");
    expect(screen.getByRole("button", { name: /Импорт XLSX/ }).querySelector('[data-icon="upload"]')).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Экспорт XLSX/ })).toHaveClass("organizations-file-button");
    expect(screen.getByRole("button", { name: /Удалить все/ })).toHaveClass("organizations-delete-all-button");
    ["Тип ОУ", "Номер", "Алиасы", "Email", "Действия"].forEach((name) => {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    });

    await userEvent.click(screen.getByRole("tab", { name: "УДОДы" }));
    expect(screen.getByText("ДДТ")).toBeInTheDocument();
    expect(screen.queryByText("ГБОУ")).not.toBeInTheDocument();
  });

  it("orders all types together by number and puts organizations without a number last", async () => {
    const school = { ...organizations[0], number: "2" };
    const kindergarten = { ...organizations[0], organization_type: "kindergarten" as const };
    const directory: EducationOrganization[] = [
      { ...kindergarten, id: "garden-1", number: "1" },
      { ...kindergarten, id: "garden-10", number: "10" },
      { ...kindergarten, id: "garden-104", number: "104" },
      { ...kindergarten, id: "garden-10a", number: "10а" },
      { ...kindergarten, id: "garden-2", number: "2" },
      { ...organizations[0], id: "odo-11", organization_type: "odo", number: "11" },
      school,
      organizations[1],
    ];
    getOrganizations.mockResolvedValue(directory);
    renderPage();

    await screen.findByText("ДДТ");
    const getDisplayedNumbers = () => screen.getAllByRole("row").slice(1).map((row) =>
      within(row).getAllByRole("cell")[1].textContent,
    );
    expect(getDisplayedNumbers()).toEqual(["1", "2", "2", "10", "10а", "11", "104", "—"]);
    await userEvent.click(screen.getByRole("button", { name: /Экспорт XLSX/ }));
    expect(exportOrganizationsXlsx).toHaveBeenCalledWith([
      directory[0], directory[4], school, directory[1], directory[3], directory[5], directory[2], organizations[1],
    ]);

    await userEvent.click(screen.getByRole("tab", { name: "Сады" }));
    expect(getDisplayedNumbers()).toEqual(["1", "2", "10", "10а", "104"]);
  });

  it("sorts before pagination and exports every row of the selected tab in that order", async () => {
    const kindergartens = Array.from({ length: 101 }, (_, index): EducationOrganization => {
      const number = String(index + 1);
      return { ...organizations[0], id: `garden-${number}`, organization_type: "kindergarten", number };
    });
    getOrganizations.mockResolvedValue([...kindergartens].reverse().concat(organizations));
    renderPage();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("tab", { name: "Сады" }));

    expect(screen.getByRole("cell", { name: "100" })).toBeInTheDocument();
    expect(screen.queryByRole("cell", { name: "101" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Далее" }));
    expect(screen.getByRole("cell", { name: "101" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Экспорт XLSX/ }));
    expect(exportOrganizationsXlsx).toHaveBeenCalledWith(kindergartens);
  });

  it("disables the number field for UDOD and saves changes through the edit modal", async () => {
    renderPage();
    const row = await screen.findByRole("row", { name: /ДДТ/ });
    await userEvent.click(within(row).getByRole("button", { name: /Изменить/ }));

    const dialog = screen.getByRole("dialog", { name: "Изменение организации" });
    expect(within(dialog).getByRole("heading", { name: "Изменить организацию" })).toHaveClass("users-modal-title");
    expect(within(dialog).getByRole("button", { name: "Отмена" })).toHaveClass("users-neutral-button");
    expect(within(dialog).getByRole("button", { name: "Сохранить" })).toHaveClass("users-yellow-button");
    expect(within(dialog).getByLabelText("Номер")).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Алиас"), { target: { value: "Дом творчества" } });
    await userEvent.click(within(dialog).getByRole("button", { name: "Сохранить" }));

    await waitFor(() => expect(updateOrganization).toHaveBeenCalledWith("org-2", {
      organization_type: "udod",
      number: null,
      alias: "Дом творчества",
      email: "ddt@example.ru",
    }));
  });

  it("keeps destructive directory actions unavailable to non-admin users", async () => {
    authState.profile = { role: "user" };
    renderPage();

    await screen.findByText("ГБОУ");
    expect(screen.getByRole("button", { name: /Импорт XLSX/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Удалить все/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Добавить +" })).not.toBeInTheDocument();
  });
});
