"use client";

import { useEffect, useState } from "react";
import { CompactMetric } from "@/components/Metric";
import { useTenant } from "@/contexts/TenantContext";
import { demoMode } from "@/lib/runtime";
import { errorMessage } from "@/lib/pos-format";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { listClients, type ClientSummary } from "@/services/clients";
import { loadClientHistory, type ClientHistoryData, type HistoryInstallment } from "@/services/clientHistory";

const RECEIPT_BUCKET = "comprobantes-pago";
const MAX_SIDE = 1600;

function formatMoney(value: number) {
  return new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(value);
}

function formatDate(iso: string) {
  const value = iso.length <= 10 ? `${iso}T00:00:00` : iso;
  return new Date(value).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function installmentLabel(status: string, dueDate: string, today: string) {
  if (status === "paid") return { text: "Pagada", tone: "status-green" };
  if (status === "cancelled") return { text: "Anulada", tone: "status-gray" };
  if (dueDate < today) return { text: "Vencida", tone: "status-orange" };
  return { text: "Pendiente", tone: "status-gray" };
}

async function compressImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No se pudo procesar la imagen.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("No se pudo comprimir la imagen.");
  return blob;
}

export function ClientHistory() {
  const { currentCompany } = useTenant();
  const [clients, setClients] = useState<ClientSummary[]>([]);
  const [clientId, setClientId] = useState("");
  const [data, setData] = useState<ClientHistoryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const today = todayISO();

  useEffect(() => {
    if (demoMode || !supabaseBrowser || !currentCompany) return;
    listClients(supabaseBrowser, currentCompany.id, "")
      .then(setClients)
      .catch((err) => setError(errorMessage(err)));
  }, [currentCompany?.id]);

  async function reload(id = clientId) {
    if (demoMode || !supabaseBrowser || !currentCompany || !id) {
      setData(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      setData(await loadClientHistory(supabaseBrowser, currentCompany.id, id));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload(clientId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, currentCompany?.id]);

  async function viewReceipt(inst: HistoryInstallment) {
    if (!supabaseBrowser || !inst.receipt_path) return;
    const { data: signed, error: signError } = await supabaseBrowser.storage
      .from(RECEIPT_BUCKET)
      .createSignedUrl(inst.receipt_path, 60);
    if (signError || !signed) {
      setError("No se pudo abrir el comprobante.");
      return;
    }
    window.open(signed.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function attachReceipt(inst: HistoryInstallment, file: File) {
    if (!supabaseBrowser || !currentCompany) return;
    setBusyId(inst.id);
    setError("");
    setSuccess("");
    try {
      const blob = await compressImage(file);
      const path = `${currentCompany.id}/${inst.id}.jpg`;
      const { error: uploadError } = await supabaseBrowser.storage
        .from(RECEIPT_BUCKET)
        .upload(path, blob, { upsert: true, contentType: "image/jpeg" });
      if (uploadError) throw uploadError;

      const { error: updateError } = await supabaseBrowser
        .from("installments")
        .update({ receipt_path: path })
        .eq("id", inst.id)
        .eq("company_id", currentCompany.id);
      if (updateError) throw updateError;

      setSuccess("Comprobante guardado.");
      await reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (demoMode) return null;

  const client = clients.find((c) => c.id === clientId);

  return (
    <section className="page-stack client-history">
      <div className="module-intro">
        <div className="module-copy">
          <span className="module-kicker">HISTORIAL</span>
          <h2>Todo lo que compró <span>cada cliente.</span></h2>
          <p>Compras, planes de cuotas, comprobantes y pagos registrados.</p>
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
      {success ? <div className="form-message success">{success}</div> : null}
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
                          <thead><tr><th>Cuota</th><th>Vence</th><th>Monto</th><th>Pagado</th><th>Forma</th><th>Estado</th><th>Comprobante</th></tr></thead>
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
                                  <td>
                                    {inst.status === "cancelled" ? "—" : inst.receipt_path ? (
                                      <button type="button" className="button modal-secondary" onClick={() => void viewReceipt(inst)}>Ver comprobante</button>
                                    ) : (
                                      <label className="button modal-secondary" style={{ cursor: "pointer" }}>
                                        {busyId === inst.id ? "Subiendo..." : "Adjuntar foto"}
                                        <input
                                          type="file"
                                          accept="image/jpeg,image/png,image/webp"
                                          style={{ display: "none" }}
                                          disabled={busyId !== null}
                                          onChange={(event) => {
                                            const file = event.target.files?.[0];
                                            event.target.value = "";
                                            if (file) void attachReceipt(inst, file);
                                          }}
                                        />
                                      </label>
                                    )}
                                  </td>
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