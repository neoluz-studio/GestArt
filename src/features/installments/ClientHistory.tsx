"use client";

import { useEffect, useState } from "react";
import { CompactMetric } from "@/components/Metric";
import { useTenant } from "@/contexts/TenantContext";
import { demoMode } from "@/lib/runtime";
import { errorMessage } from "@/lib/pos-format";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { listClients, type ClientSummary } from "@/services/clients";
import { loadClientHistory, type ClientHistoryData } from "@/services/clientHistory";

function formatMoney(value: number) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(value);
}

function formatDate(iso: string) {
  const value = iso.length <= 10 ? `${iso}T00:00:00` : iso;
  return new Date(value).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function installmentLabel(status: string, dueDate: string, today: string) {
  if (status === "paid") return { text: "Pagada", tone: "status-green" };
  if (status === "cancelled") return { text: "Anulada", tone: "status-gray" };
  if (dueDate < today) return { text: "Vencida", tone: "status-orange" };
  return { text: "Pendiente", tone: "status-gray" };
}

export function ClientHistory() {
  const { currentCompany } = useTenant();
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [clientId, setClientId] = useState("");
  const [data, setData] = useState<ClientHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const today = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();

  useEffect(() => {
    if (demoMode || !supabaseBrowser || !currentCompany) return;
    listClients(supabaseBrowser, currentCompany.id, "")
      .then(setClients)
      .catch((err) => setError(errorMessage(err)));
  }, [currentCompany?.id]);

  useEffect(() => {
    if (demoMode || !supabaseBrowser || !currentCompany || !clientId) {
      setData(null);
      return;
    }
    setLoading(true);
    setError("");
    loadClientHistory(supabaseBrowser, currentCompany.id, clientId)
      .then(setData)
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [clientId, currentCompany?.id]);

  if (demoMode) return null;

  const client = clients.find((c) => c.id === clientId);

  return (
    <section className="page-stack client-history">
      <div className="module-intro">
        <div className="module-copy">
          <span className="module-kicker">HISTORIAL</span>
          <h2>Todo lo que compró <span>cada cliente.</span></h2>
          <p>Compras, planes de cuotas, estado de cada cuota y pagos registrados.</p>
        </div>
      </div>

      <div className="content-card" style={{ padding: 20 }}>
        <label className="form-field">
          <span>Elegí un cliente</span>
          <select value={clientId} onChange={(event) => setClientId(event.target.value)}>
            <option value="">Seleccioná un cliente</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
      </div>

      {error ? <div className="form-message error">{error}</div> : null}
      {loading ? <p className="muted-small">Cargando historial...</p> : null}

      {data && client ? (
        <>
          <section className="compact-metrics">
            <CompactMetric icon="orders" tone="purple" label="Total comprado" value={formatMoney(data.totals.purchased)} />
            <CompactMetric icon="money" tone="green" label="Total cobrado" value={formatMoney(data.totals.collected)} />
            <CompactMetric icon="calendar" tone="blue" label="Saldo pendiente" value={formatMoney(data.totals.pending)} />
            <CompactMetric icon="alert" tone="orange" label="Vencido" value={formatMoney(data.totals.overdue)} />
          </section>

          <section className="gestart-card">
            <div className="gestart-card-body">
              <div className="gestart-card-title"><div><h3>Compras</h3><p>{data.sales.length} registradas</p></div></div>
              {data.sales.length === 0 ? (
                <p className="muted-small">Este cliente todavía no tiene compras.</p>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Venta</th><th>Fecha</th><th>Productos</th><th>Forma</th><th>Total</th><th>Estado</th></tr></thead>
                    <tbody>
                      {data.sales.map((sale) => (
                        <tr key={sale.id} className={sale.status === "cancelled" ? "pos-row-inactive" : ""}>
                          <td><strong>#{sale.sale_number}</strong></td>
                          <td>{formatDate(sale.sold_at)}</td>
                          <td>{sale.items_label || "—"}</td>
                          <td>{sale.financed ? `Financiada (seña ${formatMoney(sale.down_payment)})` : "Contado"}</td>
                          <td className="money">{formatMoney(sale.total)}</td>
                          <td>
                            <span className={`status-pill ${sale.status === "cancelled" ? "status-gray" : "status-green"}`}>
                              {sale.status === "cancelled" ? "Anulada" : "Completada"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          <section className="gestart-card">
            <div className="gestart-card-body">
              <div className="gestart-card-title"><div><h3>Planes de cuotas</h3><p>{data.plans.length} planes</p></div></div>
              {data.plans.length === 0 ? (
                <p className="muted-small">Todavía no hay planes de cuotas para este cliente.</p>
              ) : (
                data.plans.map((plan) => {
                  const paid = plan.installments.filter((i) => i.status === "paid").length;
                  return (
                    <div key={plan.id} className="drawer-section">
                      <div className="drawer-section-head">
                        <h4>{plan.product_description}</h4>
                        <span>{formatMoney(plan.total_amount)} · {paid} de {plan.installment_count} pagadas</span>
                      </div>
                      <div className="data-table-wrap">
                        <table className="data-table">
                          <thead><tr><th>Cuota</th><th>Vence</th><th>Monto</th><th>Pagado</th><th>Forma</th><th>Estado</th></tr></thead>
                          <tbody>
                            {plan.installments.map((inst) => {
                              const label = installmentLabel(inst.status, inst.due_date, today);
                              return (
                                <tr key={inst.id} className={label.text === "Vencida" ? "balance-due" : ""}>
                                  <td>{inst.number} de {plan.installment_count}</td>
                                  <td>{formatDate(inst.due_date)}</td>
                                  <td className="money">{formatMoney(inst.amount)}</td>
                                  <td className="money">{inst.paid_amount > 0 ? formatMoney(inst.paid_amount) : "—"}</td>
                                  <td>{inst.payment_method === "transfer" ? "Transferencia" : inst.payment_method === "cash" ? "Efectivo" : "—"}</td>
                                  <td><span className={`status-pill ${label.tone}`}>{label.text}</span></td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          <section className="gestart-card">
            <div className="gestart-card-body">
              <div className="gestart-card-title"><div><h3>Pagos registrados</h3><p>{data.payments.length} movimientos de caja</p></div></div>
              {data.payments.length === 0 ? (
                <p className="muted-small">No hay pagos registrados para este cliente.</p>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Fecha</th><th>Concepto</th><th>Cuenta</th><th>Monto</th></tr></thead>
                    <tbody>
                      {data.payments.map((payment) => (
                        <tr key={payment.id}>
                          <td>{formatDate(payment.occurred_at)}</td>
                          <td>{payment.concept}</td>
                          <td>{payment.method || "—"}</td>
                          <td className="money">{formatMoney(payment.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        </>
      ) : null}
    </section>
  );
}