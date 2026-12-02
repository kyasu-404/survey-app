import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readAppCss } from "../../test/readAppCss";
import SurveyPage from "./SurveyPage";

const { authState, getExistingResponse, getFormById, getPublicFormById, getPublicFormClosure, showToast } = vi.hoisted(() => ({
  authState: {
    user: null as { id: string } | null,
    profile: null as { id: string; is_disabled: boolean } | null,
    loading: false,
  },
  getFormById: vi.fn(),
  getPublicFormById: vi.fn(),
  getPublicFormClosure: vi.fn(),
  getExistingResponse: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock("../../app/providers/ToastProvider", () => ({ useToast: () => ({ showToast }) }));

vi.mock("../../app/providers/AuthProvider", () => ({
  useAuth: () => authState,
}));

vi.mock("../../entities/survey/api/surveysApi", () => ({
  getFormById,
  getPublicFormById,
  getPublicFormClosure,
}));

vi.mock("../../entities/response/api", () => ({
  getExistingResponse,
}));

vi.mock("../../features/render-form/SurveyFormRenderer", () => ({
  SurveyFormRenderer: ({ existingResponse, isPreview, renderMode, usePublicClient }: {
    existingResponse?: { responseId: string } | null;
    isPreview?: boolean;
    renderMode?: string;
    usePublicClient?: boolean;
  }) => (
    <div
      data-testid="survey-renderer"
      data-preview={String(Boolean(isPreview))}
      data-public-client={String(Boolean(usePublicClient))}
      data-render-mode={renderMode ?? ""}
      data-existing-response={existingResponse?.responseId ?? ""}
    />
  ),
}));

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
}



function renderSurveyPage({
  queryClient = createQueryClient(),
  initialEntries = ["/form/form-1"],
}: {
  queryClient?: QueryClient;
  initialEntries?: Array<string | { pathname: string; state?: unknown }>;
} = {}) {
  return {
    queryClient,
    ...render(
      <MemoryRouter initialEntries={initialEntries}>
        <QueryClientProvider client={queryClient}>
          <Routes>
            <Route path="/form/:id" element={<SurveyPage />} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    ),
  };
}

describe("SurveyPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    authState.user = null;
    authState.profile = null;
    authState.loading = false;
    getExistingResponse.mockResolvedValue(null);
    getPublicFormClosure.mockResolvedValue(null);
  });

  it("starts the response status request while the public form is still loading", async () => {
    getPublicFormById.mockImplementation(() => new Promise(() => {}));
    renderSurveyPage();
    await waitFor(() => expect(getPublicFormById).toHaveBeenCalled());
    await waitFor(() => expect(getExistingResponse).toHaveBeenCalled());
    expect(screen.queryByTestId("survey-renderer")).not.toBeInTheDocument();
  });

  it.each([false, true])("selects the interactive RPC client based on verified employee status (%s)", async (verified) => {
    authState.user = { id: "employee" };
    if (verified) authState.profile = { id: "employee", is_disabled: false };
    getPublicFormById.mockResolvedValue({ id: "form-1", title: "Анкета", is_public: true, schema: { pages: [] } });
    renderSurveyPage();
    expect(await screen.findByTestId("survey-renderer")).toHaveAttribute("data-public-client", String(!verified));
  });

  it("renders public survey shell hooks", async () => {
    getPublicFormById.mockResolvedValue({
      id: "form-1",
      title: "Анкета",
      is_public: true,
      schema: { pages: [] },
    });

    const { container } = renderSurveyPage();

    expect(await screen.findByTestId("survey-renderer")).toBeInTheDocument();
    expect(container.querySelector(".survey-page")).toBeInTheDocument();
    expect(container.querySelector(".survey-page-card")).toBeInTheDocument();
    expect(container.querySelector(".survey-page-shell")).toBeInTheDocument();
  });

  it("checks for an existing browser response before rendering the form", async () => {
    let resolveStatus!: (value: { responseId: string; data: Record<string, unknown>; editable: boolean }) => void;
    getPublicFormById.mockResolvedValue({
      id: "form-1",
      title: "Анкета",
      is_public: true,
      allow_response_editing: true,
      schema: { pages: [] },
    });
    getExistingResponse.mockImplementation(() => new Promise((resolve) => {
      resolveStatus = resolve;
    }));

    const { container } = renderSurveyPage();

    await waitFor(() => expect(getExistingResponse).toHaveBeenCalled());
    expect(screen.queryByTestId("survey-renderer")).not.toBeInTheDocument();
    expect(container.querySelector(".survey-page-skeleton")).toBeInTheDocument();

    resolveStatus({ responseId: "response-1", data: { answer: "saved" }, editable: true });

    expect(await screen.findByTestId("survey-renderer")).toHaveAttribute("data-existing-response", "response-1");
    expect(container.querySelector(".survey-page-shell")).toBeInTheDocument();
  });

  it("centers the existing-response notice without a background surface and styles the edit hover state", () => {
    const css = readAppCss();

    expect(css).toMatch(/\.survey-page-shell:has\(\.survey-response-already-submitted\)\s*\{[^}]*align-items:\s*center;/);
    expect(css).toMatch(/\.survey-page-shell:has\(\.survey-response-already-submitted\) \.survey-runtime-surface\.survey-page-card\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent\s*!important;[^}]*box-shadow:\s*none;/);
    expect(css).toMatch(/\.survey-response-already-submitted\s*\{[^}]*background:\s*transparent;/);
    expect(css).toMatch(/\.survey-response-already-submitted button\s*\{[^}]*border-radius:\s*12px;[^}]*transition:/);
    expect(css).toMatch(/\.survey-response-already-submitted button:hover,[\s\S]*\.survey-response-already-submitted button:focus-visible\s*\{[^}]*transform:\s*translateY\(-2px\);/);
    expect(css).toMatch(/@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.survey-page\.survey-page-shell:not\(\.builder-preview-tab-shell\):has\(\.survey-response-already-submitted\)[\s\S]*\.survey-runtime-surface\.survey-page-card\s*\{[^}]*display:\s*grid;[^}]*align-content:\s*center;[^}]*justify-items:\s*center;/);
  });

  it("lets the page, not the survey card, own scrolling so dropdowns do not shift the form", () => {
    const css = readAppCss();

    expect(css).toMatch(/\.survey-page\s*\{[^}]*align-items:\s*flex-start;[^}]*overflow-x:\s*clip;/);
    expect(css).toMatch(/\.survey-page-card\s*\{[^}]*min-width:\s*0;[^}]*max-height:\s*none;[^}]*overflow:\s*visible;/);
    expect(css).toMatch(/\.survey-page-card\s+\.sd-root-modern,\s*\.survey-page-card\s+\.sd-root-modern__wrapper\s*\{[^}]*min-width:\s*0;[^}]*overflow:\s*visible;/);
  });

  it("keeps the public survey full-height on phones and rounds the shared runtime surface", () => {
    const css = readAppCss();

    expect(css).toMatch(
      /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.app-main-public\s*\{[^}]*padding:\s*0;[^}]*background:\s*#fffdf9;/,
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.survey-page\.survey-page-shell:not\(\.builder-preview-tab-shell\)\s*\{[^}]*min-height:\s*100svh;[^}]*padding:\s*0;[^}]*background:\s*#fffdf9;/,
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.survey-page\.survey-page-shell:not\(\.builder-preview-tab-shell\)\s+\.survey-page-card\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;[^}]*min-height:\s*100svh;[^}]*padding:\s*0;[^}]*border:\s*0;[^}]*border-radius:\s*0\s*!important;[^}]*background:\s*transparent\s*!important;[^}]*box-shadow:\s*none;/,
    );
    expect(css).toMatch(
      /\.survey-runtime-surface\.survey-page-card\s*\{[^}]*border-radius:\s*28px;/s,
    );
    expect(css).toMatch(
      /\.survey-runtime-surface\.survey-page-card \.sd-container-modern__title,\s*\.survey-runtime-surface\.survey-page-card \.sv-header\s*\{[^}]*border-radius:\s*27px 27px 0 0;/s,
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.survey-page\.survey-page-shell:not\(\.builder-preview-tab-shell\)\s+\.survey-page-card\s*\{[^}]*border-radius:\s*20px\s*!important;/,
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.survey-page\.survey-page-shell:not\(\.builder-preview-tab-shell\)\s+\.survey-page-card:not\(:has\(\.survey-completion\)\)\s+:is\(\.sd-root-modern,\s*\.sd-root-modern__wrapper\)\s*\{[^}]*min-height:\s*100svh;/,
    );
    expect(css).toMatch(
      /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.survey-runtime-surface\.survey-page-card \.sd-container-modern__title,\s*\.survey-runtime-surface\.survey-page-card \.sv-header\s*\{[^}]*border-radius:\s*20px 20px 0 0;/s,
    );
    expect(css).not.toMatch(
      /\.survey-page\.survey-page-shell:not\(\.builder-preview-tab-shell\)\s+\.survey-page-card:not\(:has\(\.survey-completion\)\)\s+:is\(\.sd-root-modern,\s*\.sd-root-modern__wrapper\)\s*\{[^}]*--sjs-general-backcolor:/s,
    );
    expect(css).not.toMatch(/\.survey-page[^}]*\.sd-container-modern[^}]*background:\s*#f2eee8\s*!important/s);
    expect(css).not.toMatch(/\.survey-page[^}]*\.sv-header[^}]*background:\s*#fffdf9\s*!important/s);
    expect(css).toMatch(
      /@media\s*\(max-width:\s*760px\)\s*\{[\s\S]*\.app-main-public::before,\s*\.survey-page-shell::before\s*\{[^}]*content:\s*none;/,
    );
  });

  it("opens dashboard card navigation as interactive preview mode", async () => {
    authState.user = { id: "user-1" };
    getFormById.mockResolvedValue({
      id: "form-1",
      title: "Анкета",
      is_public: false,
      schema: { pages: [] },
    });

    renderSurveyPage({
      initialEntries: [{ pathname: "/form/form-1", state: { renderMode: "preview-interactive" } }],
    });

    expect(await screen.findByTestId("survey-renderer")).toHaveAttribute("data-render-mode", "preview-interactive");
    expect(showToast).toHaveBeenCalledExactlyOnceWith("Открыт предпросмотр формы", "warning");
    expect(getFormById).toHaveBeenCalledWith("form-1", expect.objectContaining({ signal: expect.any(Object) }));
    expect(getPublicFormById).not.toHaveBeenCalled();
  });

  it("keeps legacy isPreview route state compatible with dashboard preview mode", async () => {
    authState.user = { id: "user-1" };
    getFormById.mockResolvedValue({
      id: "form-1",
      title: "Анкета",
      is_public: false,
      schema: { pages: [] },
    });

    renderSurveyPage({
      initialEntries: [{ pathname: "/form/form-1", state: { isPreview: true } }],
    });

    expect(await screen.findByTestId("survey-renderer")).toHaveAttribute("data-render-mode", "preview-navigable");
  });

  it("renders a loading skeleton while the survey is loading", async () => {
    let resolveForm!: (value: {
      id: string;
      title: string;
      is_public: boolean;
      schema: { pages: never[] };
    }) => void;

    getPublicFormById.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveForm = resolve;
        }),
    );

    const { container } = renderSurveyPage();

    await waitFor(() => {
      expect(container.querySelector(".survey-page-skeleton")).toBeInTheDocument();
    });

    resolveForm({
      id: "form-1",
      title: "Анкета",
      is_public: true,
      schema: { pages: [] },
    });

    expect(await screen.findByTestId("survey-renderer")).toBeInTheDocument();
  });

  it("starts loading public forms before auth restoration finishes", async () => {
    authState.loading = true;
    getPublicFormById.mockResolvedValue({
      id: "form-1",
      title: "Анкета",
      is_public: true,
      schema: { pages: [] },
    });

    renderSurveyPage();

    await waitFor(() => {
      expect(getPublicFormById).toHaveBeenCalledWith(
        "form-1",
        expect.objectContaining({ signal: expect.any(Object) }),
      );
    });
  });

  it("does not reuse the public survey cache for authenticated preview mode", async () => {
    const queryClient = createQueryClient();

    getPublicFormById.mockResolvedValue({
      id: "form-1",
      title: "Публичная анкета",
      is_public: true,
      schema: { pages: [] },
    });

    const publicRender = renderSurveyPage({ queryClient });
    expect(await screen.findByTestId("survey-renderer")).toBeInTheDocument();
    publicRender.unmount();

    authState.user = { id: "user-1" };
    getFormById.mockResolvedValue({
      id: "form-1",
      title: "Приватная анкета",
      is_public: false,
      schema: { pages: [] },
    });

    renderSurveyPage({
      queryClient,
      initialEntries: [{ pathname: "/form/form-1", state: { renderMode: "preview-navigable" } }],
    });

    expect(await screen.findByTestId("survey-renderer")).toHaveAttribute("data-render-mode", "preview-navigable");
    await waitFor(() => {
      expect(getFormById).toHaveBeenCalledWith("form-1", expect.objectContaining({ signal: expect.any(Object) }));
    });
  });

  it("keeps the rendered form visible instead of returning to a full-page skeleton after the first load", async () => {
    getPublicFormById.mockResolvedValue({
      id: "form-1",
      title: "Анкета",
      is_public: true,
      schema: { pages: [] },
    });

    const rendered = renderSurveyPage();
    expect(await screen.findByTestId("survey-renderer")).toBeInTheDocument();

    authState.loading = true;
    rendered.rerender(
      <MemoryRouter initialEntries={["/form/form-1"]}>
        <QueryClientProvider client={rendered.queryClient}>
          <Routes>
            <Route path="/form/:id" element={<SurveyPage />} />
          </Routes>
        </QueryClientProvider>
      </MemoryRouter>,
    );

    expect(screen.getByTestId("survey-renderer")).toBeInTheDocument();
    expect(rendered.container.querySelector(".survey-page-skeleton")).not.toBeInTheDocument();
  });

  it("explains how to recover from an unknown link", async () => {
    getPublicFormById.mockResolvedValue(null);

    renderSurveyPage({ initialEntries: ["/form/missing"] });

    expect(await screen.findByRole("heading", { name: "Форма не найдена" })).toBeInTheDocument();
    expect(screen.getByText(/Проверьте ссылку или попросите отправителя прислать актуальную/)).toBeInTheDocument();
  });

  it("shows a separate notice when response collection is closed", async () => {
    getPublicFormClosure.mockResolvedValue("closed");
    getPublicFormById.mockResolvedValue({
      id: "form-closed",
      title: "Закрытая форма",
      is_public: false,
      schema: { pages: [] },
    });

    renderSurveyPage({ initialEntries: ["/form/form-closed"] });

    expect(await screen.findByRole("heading", { name: "Форма закрыта" })).toBeInTheDocument();
    expect(screen.queryByTestId("survey-renderer")).not.toBeInTheDocument();
  });
});
