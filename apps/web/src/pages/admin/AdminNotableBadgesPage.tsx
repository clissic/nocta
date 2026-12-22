import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  NOTABLE_BADGE_CATEGORIES,
  NOTABLE_BADGE_CATEGORY_LABELS,
  NOTABLE_BADGE_PLATFORMS,
  NOTABLE_BADGE_PLATFORM_LABELS,
  NOTABLE_BADGE_STATUS_LABELS,
  type AdminNotableBadge,
  type NotableBadgeCategory,
  type NotableBadgePlatform,
} from "@nocta/shared";
import { api, ApiError } from "../../lib/api";
import { OverflowFade } from "../../components/OverflowFade";
import { NoctaLoading } from "../../components/NoctaLoading";
import { ManualSearchInput } from "../../components/ManualSearchInput";
import {
  ADMIN_PAGE_SIZE,
  AdminPagination,
} from "../../components/admin/AdminPagination";
import { AdminFiltersAccordion } from "../../components/admin/AdminFiltersAccordion";
import { useToast } from "../../components/ToastProvider";
import { OptimizedImage } from "../../components/OptimizedImage";

type Filter = "pending" | "approved" | "rejected" | "revoked" | "all";

const FILTERS: { value: Filter; label: string; icon: string }[] = [
  { value: "pending", label: "Pendientes", icon: "bi-hourglass-split" },
  { value: "approved", label: "Aprobados", icon: "bi-award" },
  { value: "rejected", label: "Rechazados", icon: "bi-x-circle" },
  { value: "revoked", label: "Revocados", icon: "bi-slash-circle" },
  { value: "all", label: "Todos", icon: "bi-list-ul" },
];

export function AdminNotableBadgesPage() {
  const toast = useToast();
  const [items, setItems] = useState<AdminNotableBadge[]>([]);
  const [filter, setFilter] = useState<Filter>("pending");
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AdminNotableBadge | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [revokeReason, setRevokeReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [grantUserId, setGrantUserId] = useState("");
  const [grantCategory, setGrantCategory] =
    useState<NotableBadgeCategory>("influencer");
  const [grantPlatform, setGrantPlatform] = useState<NotableBadgePlatform | "">(
    ""
  );
  const [grantHandle, setGrantHandle] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      limit: String(ADMIN_PAGE_SIZE),
    });
    if (filter !== "all") params.set("status", filter);
    else params.set("status", "all");
    if (submittedQuery) params.set("q", submittedQuery);
    void api<{
      badges: AdminNotableBadge[];
      pagination: { total: number };
    }>(`/api/admin/notable-badges?${params}`)
      .then((res) => {
        setItems(res.badges);
        setTotal(res.pagination.total);
        setError("");
      })
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "No se pudo cargar")
      )
      .finally(() => setLoading(false));
  }, [filter, page, submittedQuery]);

  useEffect(() => {
    load();
  }, [load]);

  async function approve(item: AdminNotableBadge) {
    setBusy(true);
    try {
      const res = await api<{ badge: AdminNotableBadge }>(
        `/api/admin/notable-badges/${item.userId}/approve`,
        { method: "POST", body: JSON.stringify({}) }
      );
      toast.success("Badge aprobado");
      setSelected(null);
      if (filter === "pending") {
        setItems((current) =>
          current.filter((row) => row.userId !== item.userId)
        );
        setTotal((n) => Math.max(0, n - 1));
      } else {
        setItems((current) =>
          current.map((row) => (row.userId === item.userId ? res.badge : row))
        );
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "No se pudo aprobar"
      );
    } finally {
      setBusy(false);
    }
  }

  async function reject(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    try {
      const res = await api<{ badge: AdminNotableBadge }>(
        `/api/admin/notable-badges/${selected.userId}/reject`,
        {
          method: "POST",
          body: JSON.stringify({ reason: rejectReason.trim() }),
        }
      );
      toast.success("Badge rechazado");
      setRejectReason("");
      setSelected(null);
      if (filter === "pending") {
        setItems((current) =>
          current.filter((row) => row.userId !== selected.userId)
        );
        setTotal((n) => Math.max(0, n - 1));
      } else {
        setItems((current) =>
          current.map((row) =>
            row.userId === selected.userId ? res.badge : row
          )
        );
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "No se pudo rechazar"
      );
    } finally {
      setBusy(false);
    }
  }

  async function revoke(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    try {
      const body =
        revokeReason.trim().length >= 5
          ? { reason: revokeReason.trim() }
          : {};
      const res = await api<{ badge: AdminNotableBadge }>(
        `/api/admin/notable-badges/${selected.userId}/revoke`,
        {
          method: "POST",
          body: JSON.stringify(body),
        }
      );
      toast.success("Badge revocado");
      setRevokeReason("");
      setSelected(null);
      if (filter === "approved") {
        setItems((current) =>
          current.filter((row) => row.userId !== selected.userId)
        );
        setTotal((n) => Math.max(0, n - 1));
      } else {
        setItems((current) =>
          current.map((row) =>
            row.userId === selected.userId ? res.badge : row
          )
        );
      }
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "No se pudo revocar"
      );
    } finally {
      setBusy(false);
    }
  }

  async function grantDirect(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api<{ badge: AdminNotableBadge }>("/api/admin/notable-badges/grant", {
        method: "POST",
        body: JSON.stringify({
          userId: grantUserId.trim(),
          category: grantCategory,
          ...(grantPlatform ? { platform: grantPlatform } : {}),
          ...(grantHandle.trim()
            ? { handle: grantHandle.trim() }
            : {}),
        }),
      });
      toast.success("Badge otorgado");
      setGrantUserId("");
      setGrantHandle("");
      setGrantPlatform("");
      load();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "No se pudo otorgar"
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-page">
      <header className="admin-page-head">
        <div>
          <p className="admin-page-eyebrow">Administración</p>
          <h1 className="app-title h3 mb-1">Badges notables</h1>
          <p className="text-secondary small mb-0">
            Revisá solicitudes de Influencer, DJ y otras categorías. Separado
            de la verificación de identidad.
          </p>
        </div>
      </header>

      <form
        className="admin-notable-grant d-grid gap-2 mb-4"
        onSubmit={grantDirect}
      >
        <h2 className="h6 mb-0">Otorgar badge directo</h2>
        <div className="row g-2">
          <div className="col-md-4">
            <label className="form-label small mb-1" htmlFor="grant-user-id">
              ID de usuario
            </label>
            <input
              id="grant-user-id"
              className="form-control bg-transparent border-secondary"
              value={grantUserId}
              onChange={(e) => setGrantUserId(e.target.value)}
              required
              placeholder="ObjectId del usuario"
            />
          </div>
          <div className="col-md-3">
            <label className="form-label small mb-1" htmlFor="grant-category">
              Categoría
            </label>
            <select
              id="grant-category"
              className="form-select bg-transparent border-secondary"
              value={grantCategory}
              onChange={(e) =>
                setGrantCategory(e.target.value as NotableBadgeCategory)
              }
            >
              {NOTABLE_BADGE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {NOTABLE_BADGE_CATEGORY_LABELS[category]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-2">
            <label className="form-label small mb-1" htmlFor="grant-platform">
              Plataforma
            </label>
            <select
              id="grant-platform"
              className="form-select bg-transparent border-secondary"
              value={grantPlatform}
              onChange={(e) =>
                setGrantPlatform(
                  e.target.value
                    ? (e.target.value as NotableBadgePlatform)
                    : ""
                )
              }
            >
              <option value="">Opcional</option>
              {NOTABLE_BADGE_PLATFORMS.map((platform) => (
                <option key={platform} value={platform}>
                  {NOTABLE_BADGE_PLATFORM_LABELS[platform]}
                </option>
              ))}
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label small mb-1" htmlFor="grant-handle">
              Handle
            </label>
            <input
              id="grant-handle"
              className="form-control bg-transparent border-secondary"
              value={grantHandle}
              onChange={(e) => setGrantHandle(e.target.value)}
              placeholder="@usuario"
            />
          </div>
        </div>
        <button
          type="submit"
          className="btn btn-outline-primary justify-self-start"
          disabled={busy || !grantUserId.trim()}
        >
          Otorgar
        </button>
      </form>

      <div
        className="admin-filter-row"
        role="tablist"
        aria-label="Filtrar por estado"
      >
        {FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={filter === item.value}
            className={`admin-filter-chip${
              filter === item.value ? " is-active" : ""
            }`}
            onClick={() => {
              setPage(1);
              setFilter(item.value);
            }}
          >
            <i className={`bi ${item.icon}`} aria-hidden="true" />
            {item.label}
          </button>
        ))}
      </div>

      <AdminFiltersAccordion activeCount={submittedQuery ? 1 : 0}>
        <ManualSearchInput
          className="admin-toolbar"
          placeholder="Buscar por nombre, email, handle o código…"
          ariaLabel="Buscar badges notables"
          value={query}
          onValueChange={setQuery}
          onSearch={(value) => {
            setSubmittedQuery(value);
            setPage(1);
          }}
        />
      </AdminFiltersAccordion>

      {loading ? (
        <NoctaLoading variant="block" />
      ) : error ? (
        <p className="text-danger">{error}</p>
      ) : items.length === 0 ? (
        <p className="text-secondary">No hay solicitudes en este filtro.</p>
      ) : (
        <div className="admin-list">
          {items.map((item) => (
            <button
              key={`${item.userId}-${item.status}`}
              type="button"
              className="admin-list-item text-start"
              onClick={() => {
                setRejectReason("");
                setRevokeReason("");
                setSelected(item);
              }}
            >
              <span className="admin-list-avatar">
                {item.photo ? (
                  <OptimizedImage
                    src={item.photo}
                    alt=""
                    variant="thumb"
                    sizes="48px"
                  />
                ) : (
                  <i className="bi bi-person" aria-hidden="true" />
                )}
              </span>
              <span className="admin-list-main">
                <strong>{item.name}</strong>
                <small className="d-block text-secondary">
                  {item.email}
                  {item.categoryLabel ? ` · ${item.categoryLabel}` : ""}
                </small>
              </span>
              <span className="admin-list-meta">
                {NOTABLE_BADGE_STATUS_LABELS[item.status]}
                {item.submittedAt && (
                  <small className="d-block text-secondary">
                    {new Date(item.submittedAt).toLocaleString("es-UY")}
                  </small>
                )}
              </span>
            </button>
          ))}
        </div>
      )}

      <AdminPagination
        page={page}
        totalItems={total}
        onPageChange={setPage}
        label="Paginación de badges notables"
      />

      {selected && (
        <div
          className="profile-connections-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-notable-title"
        >
          <button
            type="button"
            className="profile-connections-backdrop"
            aria-label="Cerrar"
            onClick={() => !busy && setSelected(null)}
          />
          <div className="profile-connections-dialog">
            <header className="profile-connections-head">
              <h2 id="admin-notable-title">
                Badge · {selected.name}
              </h2>
              <button
                type="button"
                className="profile-connections-close"
                aria-label="Cerrar"
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                <i className="bi bi-x-lg" aria-hidden="true" />
              </button>
            </header>
            <OverflowFade className="profile-connections-body">
              <p className="small text-secondary mb-2">
                {selected.email}
                {" · "}
                {NOTABLE_BADGE_STATUS_LABELS[selected.status]}
              </p>
              <ul className="list-unstyled small mb-3">
                <li>
                  Identidad verificada:{" "}
                  {selected.identityVerified ? "Sí" : "No"}
                </li>
                {selected.categoryLabel && (
                  <li>Categoría: {selected.categoryLabel}</li>
                )}
                {selected.platformLabel && (
                  <li>Plataforma: {selected.platformLabel}</li>
                )}
                {selected.handle && <li>Handle: @{selected.handle}</li>}
                {selected.proofMethodLabel && (
                  <li>Prueba: {selected.proofMethodLabel}</li>
                )}
                {selected.verificationCode && (
                  <li>
                    Código: <code>{selected.verificationCode}</code>
                    {selected.codeExpired ? " (vencido)" : ""}
                  </li>
                )}
                {selected.codeExpiresAt && (
                  <li>
                    Vigencia:{" "}
                    {new Date(selected.codeExpiresAt).toLocaleString("es-UY")}
                  </li>
                )}
                {selected.socialUrl && (
                  <li>
                    Perfil social:{" "}
                    <a
                      href={selected.socialUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Abrir
                    </a>
                  </li>
                )}
                {selected.influencerWelcomeGranted && (
                  <li>Bienvenida Influencer ya otorgada</li>
                )}
              </ul>

              {selected.status === "pending" && (
                <div className="d-grid gap-3">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void approve(selected)}
                  >
                    {busy ? "Procesando…" : "Aprobar"}
                  </button>
                  <form className="d-grid gap-2" onSubmit={reject}>
                    <label
                      className="form-label small mb-0"
                      htmlFor="notable-reject-reason"
                    >
                      Motivo del rechazo
                    </label>
                    <textarea
                      id="notable-reject-reason"
                      className="form-control bg-transparent border-secondary"
                      rows={3}
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      required
                      minLength={5}
                      placeholder="Explicá por qué no se aprueba…"
                    />
                    <button
                      type="submit"
                      className="btn btn-outline-danger"
                      disabled={busy || rejectReason.trim().length < 5}
                    >
                      Rechazar
                    </button>
                  </form>
                </div>
              )}

              {selected.status === "approved" && (
                <form className="d-grid gap-2" onSubmit={revoke}>
                  <label
                    className="form-label small mb-0"
                    htmlFor="notable-revoke-reason"
                  >
                    Motivo de revocación (opcional)
                  </label>
                  <textarea
                    id="notable-revoke-reason"
                    className="form-control bg-transparent border-secondary"
                    rows={3}
                    value={revokeReason}
                    onChange={(e) => setRevokeReason(e.target.value)}
                    placeholder="Motivo visible para el usuario…"
                  />
                  <button
                    type="submit"
                    className="btn btn-outline-danger"
                    disabled={busy}
                  >
                    Revocar badge
                  </button>
                </form>
              )}

              {selected.status === "rejected" && selected.rejectionReason && (
                <p className="small text-danger mb-0">
                  Motivo: {selected.rejectionReason}
                </p>
              )}
              {selected.status === "revoked" && selected.revokeReason && (
                <p className="small text-danger mb-0">
                  Motivo: {selected.revokeReason}
                </p>
              )}
            </OverflowFade>
          </div>
        </div>
      )}
    </div>
  );
}
