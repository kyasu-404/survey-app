import { canRetryRead } from "../../shared/api/session";
import { Suspense, useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { routes } from "../../app/routes";
import { useToast } from "../../app/providers/ToastProvider";
import { useAuth } from "../../app/providers/AuthProvider";
import { getPersonalFormContext } from "../../entities/personal-link/api";
import { getExistingResponse } from "../../entities/response/api";
import { getFormById, getPublicFormById, getPublicFormClosure } from "../../entities/survey/api/surveysApi";
import {
  getPrivateSurveyFormQueryKey,
  getPublicSurveyFormQueryKey,
} from "../../entities/survey/model/queryKeys";
import { isAbortError } from "../../shared/lib/error";
import { Skeleton } from "../../shared/ui/Skeleton";
import { LazySurveyRenderer } from "../../widgets/SurveyRenderer/LazySurveyRenderer";
import { SurveyRuntimeSurface } from "../../widgets/SurveyRenderer/SurveyRuntimeSurface";
import type { SurveyRenderMode } from "../../features/render-form/SurveyFormRenderer";
import { getOrCreateResponseBrowserId } from "../../shared/lib/responseBrowserId";

function SurveyStatus({ title, message, retry }: { title: string; message: string; retry?: () => void }) {
  return (
    <div className="survey-not-found-page">
      <div className="survey-not-found-card card">
        <h1 className="survey-not-found-title">{title}</h1>
        <p className="survey-not-found-copy">{message}</p>
        {retry && <button className="app-button" type="button" onClick={retry}>Повторить попытку</button>}
      </div>
    </div>
  );
}

function SurveyUnavailable({ reason }: { reason?: "deadline" | "limit" | "closed" | null }) {
  if (reason === "deadline") {
    return <SurveyStatus title="Приём ответов завершён" message="Срок заполнения формы истёк. Если вам ещё нужно ответить, обратитесь к отправителю ссылки." />;
  }
  if (reason === "limit") {
    return <SurveyStatus title="Достигнут лимит ответов" message="Форма набрала нужное количество ответов. Уточните у отправителя ссылки, можно ли ответить другим способом." />;
  }
  if (reason === "closed") {
    return <SurveyStatus title="Форма закрыта" message="Приём ответов закрыт. Чтобы уточнить, можно ли ещё ответить, обратитесь к отправителю ссылки." />;
  }
  return <SurveyStatus title="Форма не найдена" message="Форму могли удалить. Проверьте ссылку или попросите отправителя прислать актуальную." />;
}

function SurveyRendererFallback() {
  return (
    <div className="survey-page-skeleton-fields" aria-hidden="true">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={`survey-renderer-skeleton-${index}`} className="survey-page-skeleton-field">
          <Skeleton className="survey-page-skeleton-label" />
          <Skeleton className="survey-page-skeleton-input" />
        </div>
      ))}
    </div>
  );
}

function getRouteRenderMode(state: unknown): SurveyRenderMode {
  if (!state || typeof state !== "object") {
    return "interactive";
  }

  if ("renderMode" in state && state.renderMode === "readonly-navigable") {
    return "readonly-navigable";
  }

  if ("renderMode" in state && state.renderMode === "preview-interactive") {
    return "preview-interactive";
  }

  if ("renderMode" in state && state.renderMode === "preview-navigable") {
    return "preview-navigable";
  }

  if ("renderMode" in state && state.renderMode === "readonly-static") {
    return "readonly-static";
  }

  if ("isPreview" in state && state.isPreview === true) {
    return "preview-navigable";
  }

  return "interactive";
}

export default function SurveyPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const announcedPreview = useRef<string>();
  const { user, profile, loading: isAuthLoading } = useAuth();
  const renderMode = getRouteRenderMode(location.state);
  const isPreview = renderMode !== "interactive";
  const personalToken = isPreview ? null : new URLSearchParams(location.hash.slice(1)).get("personal");
  const hasPersonalLink = personalToken !== null;
  const personalQuery = useQuery({
    queryKey: ["personal-form-context", id, personalToken],
    queryFn: ({ signal }) => getPersonalFormContext(id!, personalToken!, signal),
    enabled: Boolean(id) && hasPersonalLink,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const responseBrowserId = useMemo(() => getOrCreateResponseBrowserId(), []);
  useEffect(() => {
    void import("../../features/render-form/SurveyFormRenderer").catch(() => {
      // React.lazy handles a failed import if the renderer is actually needed.
    });
  }, []);

  const isPrivatePreview = isPreview;
  const activeEmployee = Boolean(user && profile?.id === user.id && !profile.is_disabled);
  const usePublicClient = !isPrivatePreview && (!activeEmployee || Boolean(personalToken));
  const surveyQuery = useQuery({
    queryKey: isPrivatePreview ? getPrivateSurveyFormQueryKey(id) : getPublicSurveyFormQueryKey(id),
    queryFn: async ({ signal }) => {
      if (!id) {
        return null;
      }

      if (isPrivatePreview) {
        return getFormById(id, { signal });
      }

      return getPublicFormById(id, { signal });
    },
    enabled: isPrivatePreview ? Boolean(id) && !isAuthLoading && Boolean(user?.id) : Boolean(id),
    retry: canRetryRead,
    staleTime: 30_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: isPrivatePreview,
  });
  const form = surveyQuery.data;
  const closureQuery = useQuery({
    queryKey: ["public-form-closure", id],
    queryFn: ({ signal }) => getPublicFormClosure(id!, { signal }),
    enabled: Boolean(id) && !isPrivatePreview && surveyQuery.isSuccess && !form?.is_public,
    retry: false,
  });

  useEffect(() => {
    if (!isPreview || !form || announcedPreview.current === location.key) return;
    announcedPreview.current = location.key;
    showToast("Открыт предпросмотр формы", "warning");
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [form, isPreview, location.key, showToast]);
  const goBack = () => {
    if (typeof location.state?.previewReturnTo === "string") navigate(-1);
    else navigate(routes.dashboardMy, { replace: true });
  };
  const existingResponseQuery = useQuery({
    queryKey: ["form-response-status", id, personalToken ?? responseBrowserId],
    queryFn: ({ signal }) => {
      if (!id) return null;
      // The status RPC uses the browser capability regardless of employee
      // identity. Keep this read independent of concurrent auth restoration.
      return getExistingResponse(id, responseBrowserId, signal, personalToken ?? undefined, true);
    },
    enabled: renderMode === "interactive" && Boolean(id) && (!hasPersonalLink || Boolean(personalToken)),
    retry: canRetryRead,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const showInitialSkeleton = (
    (!form && (surveyQuery.isFetching || (isPrivatePreview && isAuthLoading)))
    || Boolean(!isPrivatePreview && surveyQuery.isSuccess && !form?.is_public && closureQuery.isFetching)
    || Boolean(form?.is_public && renderMode === "interactive" && (
      personalQuery.isFetching || existingResponseQuery.isLoading
    ))
  );
  if (!id) return <SurveyUnavailable />;
  if (showInitialSkeleton) {
    return (
      <div className="survey-page survey-page-shell">
        <SurveyRuntimeSurface className="card survey-page-skeleton">
          <Skeleton className="survey-page-skeleton-title" />
          <Skeleton className="survey-page-skeleton-copy" />
          <Skeleton className="survey-page-skeleton-copy survey-page-skeleton-copy-short" />
          <div className="survey-page-skeleton-fields">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={`survey-skeleton-${index}`} className="survey-page-skeleton-field">
                <Skeleton className="survey-page-skeleton-label" />
                <Skeleton className="survey-page-skeleton-input" />
              </div>
            ))}
          </div>
          <Skeleton className="survey-page-skeleton-button" />
        </SurveyRuntimeSurface>
      </div>
    );
  }
  if (surveyQuery.error && !isAbortError(surveyQuery.error) && !form) {
    return <SurveyStatus title="Не удалось загрузить форму" message="Проверьте подключение и повторите попытку." retry={() => void surveyQuery.refetch()} />;
  }
  if (!form || (!form.is_public && !isPreview) || (isPrivatePreview && !user?.id)) {
    if (closureQuery.isError && !isAbortError(closureQuery.error)) {
      return <SurveyStatus title="Не удалось проверить доступ к форме" message="Проверьте подключение и повторите попытку." retry={() => void closureQuery.refetch()} />;
    }
    return <SurveyUnavailable reason={closureQuery.data} />;
  }
  const personalError = personalQuery.error;
  if (personalError && !isAbortError(personalError)) {
    const invalidLink = personalError.message?.startsWith("Персональная ссылка недействительна")
      || ("code" in personalError && personalError.code === "42501");
    return invalidLink
      ? <SurveyStatus title="Персональная ссылка недействительна" message="Проверьте ссылку или попросите отправителя прислать новую." />
      : <SurveyStatus title="Не удалось открыть персональную ссылку" message="Проверьте подключение и повторите попытку." retry={() => void personalQuery.refetch()} />;
  }
  if (existingResponseQuery.error && !isAbortError(existingResponseQuery.error)) {
    return <SurveyStatus title="Не удалось проверить статус ответа" message="Проверьте подключение и повторите попытку." retry={() => void existingResponseQuery.refetch()} />;
  }
  return (
    <div className={`survey-page survey-page-shell${isPreview ? " survey-page-preview" : ""}`}>
      {isPreview && <div className="survey-preview-toolbar">
        <button type="button" className="app-button survey-preview-back-button" onClick={goBack}>Назад</button>
        <span>Предпросмотр. Ответы и выбранные файлы не отправляются.</span>
      </div>}
      <SurveyRuntimeSurface className="card">
        <Suspense fallback={<SurveyRendererFallback />}>
          <LazySurveyRenderer
            key={`${form.id}:${personalToken ?? "public"}`}
            personalToken={personalToken ?? undefined}
            personalOrganization={hasPersonalLink ? personalQuery.data : undefined}
            schema={form.schema}
            theme={form.theme}
            formId={form.id}
            publicExperience={isPreview ? undefined : { title: form.title, deadlineAt: form.deadline_at }}
            respondentId={user?.id}
            renderMode={renderMode}
            isPreview={isPreview}
            allowAnonymousUploads={form.is_public}
            allowResponseEditing={form.allow_response_editing ?? false}
            existingResponse={existingResponseQuery.data ?? null}
            responseBrowserId={responseBrowserId}
            usePublicClient={usePublicClient}
          />
        </Suspense>
      </SurveyRuntimeSurface>
    </div>
  );
}
