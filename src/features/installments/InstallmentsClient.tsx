"use client";

import { FormEvent, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Topbar } from "@/components/Topbar";
import { CompactMetric } from "@/components/Metric";
import { useAuth } from "@/contexts/AuthContext";
import { useTenant } from "@/contexts/TenantContext";
import { demoMode } from "@/lib/runtime";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { listClients, type ClientSummary } from "@/services/clients";
import { listPaymentMethods, type PaymentMethod } from "@/services/cash";
import {
  buildReminderMessage,
  buildWhatsAppLink,
  createInstallmentPlan,
  listInstallments,
  listPlans,
  payInstallment,
  toISODate,
  type InstallmentRow,
  type PlanRow
} from "@/services/installments";

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error && "message" in error) return String((error as { message: unknown }).message);
  return "Ocurrió un error inesperado.";
}

function formatMoney(value: number) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(value);
}

function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

const EMPTY_PLAN = {
  client_id: "",
  product_description: "",
  total_amount: "",
  installment_count: "6",
  first_due_date: "",
  notes: ""
};

export function InstallmentsClient() {
  const { user } = useAuth();
  const { currentCompany } = useTenant();
  const [tab, setTab] = useState<"mes" | "planes">("mes");
  const [rows, setRows] = useState<InstallmentRow[]>([]);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [planOpen, setPlanOpen] = useState(false);
  const [planForm, setPlanForm] = useState(EMPTY_PLAN);
  const [saving, setSaving] = useState(false);
  const [paying, setPaying] = useState<InstallmentRow | null>(null);
  const [payMode, setPayMode] = useState<"efectivo" | "transferencia">("efectivo");
  const [payMethodId, setPayMethodId] = useState("");
  const [receipt, setReceipt] = useState<File | null>(null);

  const today = toISODate(new Date());
  const monthEnd = toISODate(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0));
  const overdue = rows.filter((row) => row.due_date < today);
  const dueThisMonth = rows.filter((row) => row.due_date >= today);

  async function load() {
    if (!supabaseBrowser || !currentCompany) return;
    setLoading(true);
    setError("");
    try {
      const [inst, pl, cl, pm] = await Promise.all([
        listInstallments(supabaseBrowser, currentCompany.id, monthEnd),
        listPlans(supabaseBrowser, currentCompany.id),
        listClients(supabaseBrowser, currentCompany.id, ""),
        listPaymentMethods(supabaseBrowser, currentCompany.id)
      ]);
      setRows(inst);
      setPlans(pl);
      setClients(cl);
      setMethods(pm);
      setPayMethodId((current) => current || pm[0]?.id || "");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!demoMode) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCompany?.id]);

  async function submitPlan(event: FormEvent) {
    event.preventDefault();
    if (!supabaseBrowser || !currentCompany || !user) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await createInstallmentPlan(supabaseBrowser, currentCompany.id, user.id, {
        client_id: planForm.client_id,
        product_description: planForm.product_description,
        total_amount: Number(planForm.total_amount),
        installment_count: Number(planForm.installment_count),
        first_due_date: planForm.first_due_date,
        notes: planForm.notes
      });
      setSuccess("Plan de cuotas creado.");
      setPlanOpen(false);
      setPlanForm(EMPTY_PLAN);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function confirmPayment(event: FormEvent) {
    event.preventDefault();
    if (!supabaseBrowser || !currentCompany || !paying) return;
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await payInstallment(supabaseBrowser, currentCompany.id, paying, {
        paymentMethodId: payMethodId,
        mode: payMode,
        receipt
      });
      setSuccess(`Cuota ${paying.number} cobrada y registrada en caja.`);
      setPaying(null);
      setReceipt(null);
      setPayMode("efectivo");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (demoMode) {
    return (
      <>
        <Topbar eyebrow="Comercio" title="Cuotas y cobranzas" />
        <div className="page-content">
          <div className="form-message">Las cuotas se gestionan con datos reales. Desactivá el modo demo para usarlas.</div>
        </div>
      </>
    );
  }

  function renderInstallmentRow(row: InstallmentRow, overdueRow: boolean) {
    const message = currentCompany ? buildReminderMessage(currentCompany.name, row) : "";
    const link = buildWhatsAppLink(row.client_phone, message);
    return (
      <tr key={row.id} className={overdueRow ? "balance-due" : ""}>
        <td><strong>{row.client_name}</strong><span className="cell-sub">{row.client_phone || "Sin teléfono"}</span></td>
        <td>{row.product_description}<span className="cell-sub">Cuota {row.number} de {row.installment_count}</span></td>
        <td>{formatDate(row.due_date)}{overdueRow ? <span className="cell-sub">Vencida</span> : null}</td>
        <td className="money">{formatMoney(row.amount)}</td>
        <td>
          <div className="row-actions">
            <button type="button" onClick={() => { setPaying(row); setPayMode("efectivo"); setReceipt(null); }}>Cobrar</button>
            {link ? (
              <a className="button modal-secondary" href={link} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            ) : (
              <span className="cell-sub">Sin teléfono</span>
            )}
          </div>
        </td>
      </tr>
    );
  }

  return (
    <>
      <Topbar eyebrow="Comercio" title="Cuotas y cobranzas" />
      <div className="page-content page-stack">
        <section className="module-intro">
          <div className="module-copy">
            <span className="module-kicker">FINANCIACIÓN</span>
            <h2>Cuotas <span>del mes.</span></h2>
            <p>Qué vence, qué está vencido y cobro con un clic. El cobro entra directo a caja.</p>
          </div>
          <div className="module-actions">
            <button className="button button-dark" type="button" onClick={() => setPlanOpen(true)}>
              <Icon name="plus" size={14}/> Nuevo plan
            </button>
          </div>
        </section>

        <section className="compact-metrics">
          <CompactMetric icon="alert" tone="orange" label="Vencidas" value={String(overdue.length)}/>
          <CompactMetric icon="money" tone="green" label="Monto vencido" value={formatMoney(overdue.reduce((sum, r) => sum + r.amount, 0))}/>
          <CompactMetric icon="calendar" tone="blue" label="Vencen este mes" value={String(dueThisMonth.length)}/>
          <CompactMetric icon="money" tone="purple" label="Monto a cobrar" value={formatMoney(dueThisMonth.reduce((sum, r) => sum + r.amount, 0))}/>
        </section>

        {error ? <div className="form-message error">{error}</div> : null}
        {success ? <div className="form-message success">{success}</div> : null}

        <section className="filter-bar">
          <button className={`button ${tab === "mes" ? "button-dark" : "modal-secondary"}`} type="button" onClick={() => setTab("mes")}>Cuotas pendientes</button>
          <button className={`button ${tab === "planes" ? "button-dark" : "modal-secondary"}`} type="button" onClick={() => setTab("planes")}>Planes</button>
          <button className="button modal-secondary" type="button" onClick={() => void load()}>Actualizar</button>
        </section>

        <section className="gestart-card">
          <div className="gestart-card-body client-table-card">
            {loading ? <p>Cargando...</p> : tab === "mes" ? (
              rows.length === 0 ? (
                <div className="clients-empty"><strong>No hay cuotas pendientes</strong><p>Cuando crees un plan, las cuotas aparecen acá.</p></div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Cliente</th><th>Producto</th><th>Vence</th><th>Monto</th><th></th></tr></thead>
                    <tbody>
                      {overdue.map((row) => renderInstallmentRow(row, true))}
                      {dueThisMonth.map((row) => renderInstallmentRow(row, false))}
                    </tbody>
                  </table>
                </div>
              )
            ) : (
              plans.length === 0 ? (
                <div className="clients-empty"><strong>Todavía no hay planes</strong><p>Creá el primero con el botón Nuevo plan.</p></div>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Cliente</th><th>Producto</th><th>Total</th><th>Cuotas</th><th>Primer vencimiento</th><th>Estado</th></tr></thead>
                    <tbody>
                      {plans.map((plan) => (
                        <tr key={plan.id}>
                          <td><strong>{plan.client_name}</strong></td>
                          <td>{plan.product_description}</td>
                          <td className="money">{formatMoney(plan.total_amount)}</td>
                          <td>{plan.installment_count} de {formatMoney(plan.total_amount / plan.installment_count)}</td>
                          <td>{formatDate(plan.first_due_date)}</td>
                          <td><span className={`status-pill ${plan.status === "active" ? "status-green" : "status-orange"}`}>{plan.status === "active" ? "Activo" : plan.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </div>
        </section>
      </div>

      {planOpen ? (
        <div className="modal-backdrop" onMouseDown={() => !saving && setPlanOpen(false)}>
          <form className="modal-card" onSubmit={submitPlan} onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-head"><div><span>NUEVO PLAN</span><h3>Compra en cuotas</h3></div><button className="modal-close" type="button" onClick={() => setPlanOpen(false)}>×</button></div>
            <div className="client-form-grid">
              <div className="field full">
                <label>Cliente *</label>
                <select value={planForm.client_id} onChange={(event) => setPlanForm((c) => ({ ...c, client_id: event.target.value }))}>
                  <option value="">Elegí un cliente</option>
                  {clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}
                </select>
              </div>
              <div className="field full"><label>Producto *</label><input value={planForm.product_description} onChange={(event) => setPlanForm((c) => ({ ...c, product_description: event.target.value }))} placeholder="Smart TV 50 pulgadas"/></div>
              <div className="field"><label>Monto total *</label><input type="number" min="0" step="0.01" value={planForm.total_amount} onChange={(event) => setPlanForm((c) => ({ ...c, total_amount: event.target.value }))}/></div>
              <div className="field"><label>Cantidad de cuotas *</label><input type="number" min="1" max="60" value={planForm.installment_count} onChange={(event) => setPlanForm((c) => ({ ...c, installment_count: event.target.value }))}/></div>
              <div className="field"><label>Primer vencimiento *</label><input type="date" value={planForm.first_due_date} onChange={(event) => setPlanForm((c) => ({ ...c, first_due_date: event.target.value }))}/></div>
              <div className="field"><label>Cuota aproximada</label><input disabled value={Number(planForm.total_amount) > 0 && Number(planForm.installment_count) > 0 ? formatMoney(Number(planForm.total_amount) / Number(planForm.installment_count)) : "—"}/></div>
              <div className="field full"><label>Observaciones</label><textarea value={planForm.notes} onChange={(event) => setPlanForm((c) => ({ ...c, notes: event.target.value }))}/></div>
            </div>
            <div className="modal-actions"><button className="button modal-secondary" type="button" onClick={() => setPlanOpen(false)}>Cancelar</button><button className="button button-dark" disabled={saving} type="submit">{saving ? "Guardando..." : "Crear plan"}</button></div>
          </form>
        </div>
      ) : null}

      {paying ? (
        <div className="modal-backdrop" onMouseDown={() => !saving && setPaying(null)}>
          <form className="modal-card" onSubmit={confirmPayment} onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-head"><div><span>COBRAR CUOTA</span><h3>{paying.client_name}</h3></div><button className="modal-close" type="button" onClick={() => setPaying(null)}>×</button></div>
            <p>Cuota {paying.number} de {paying.installment_count} · {paying.product_description} · <strong>{formatMoney(paying.amount)}</strong></p>
            <div className="client-form-grid">
              <div className="field full">
                <label>Forma de pago</label>
                <select value={payMode} onChange={(event) => setPayMode(event.target.value as "efectivo" | "transferencia")}>
                  <option value="efectivo">Efectivo</option>
                  <option value="transferencia">Transferencia</option>
                </select>
              </div>
              <div className="field full">
                <label>Cuenta donde entra el dinero</label>
                <select value={payMethodId} onChange={(event) => setPayMethodId(event.target.value)}>
                  {methods.map((method) => <option key={method.id} value={method.id}>{method.name}</option>)}
                </select>
              </div>
              {payMode === "transferencia" ? (
                <div className="field full">
                  <label>Comprobante de transferencia *</label>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setReceipt(event.target.files?.[0] ?? null)}/>
                </div>
              ) : null}
            </div>
            <div className="modal-actions"><button className="button modal-secondary" type="button" onClick={() => setPaying(null)}>Cancelar</button><button className="button button-dark" disabled={saving} type="submit">{saving ? "Registrando..." : "Confirmar cobro"}</button></div>
          </form>
        </div>
      ) : null}
    </>
  );
}