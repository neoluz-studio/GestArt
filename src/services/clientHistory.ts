import type { SupabaseClient } from "@supabase/supabase-js";

export type HistorySale = {
  id: string;
  sale_number: number;
  sold_at: string;
  total: number;
  financed: boolean;
  down_payment: number;
  status: "completed" | "cancelled";
  items_label: string;
};

export type HistoryInstallment = {
  id: string;
  number: number;
  due_date: string;
  amount: number;
  paid_amount: number;
  status: "pending" | "paid" | "cancelled";
  paid_at: string | null;
  payment_method: "cash" | "transfer" | null;
  receipt_path: string | null;};

export type HistoryPlan = {
  id: string;
  product_description: string;
  total_amount: number;
  installment_count: number;
  first_due_date: string;
  status: "active" | "completed" | "cancelled";
  sale_id: string | null;
  installments: HistoryInstallment[];
};

export type HistoryPayment = {
  id: string;
  amount: number;
  occurred_at: string;
  concept: string;
  method: string | null;
};

export type ClientHistoryData = {
  sales: HistorySale[];
  plans: HistoryPlan[];
  payments: HistoryPayment[];
  totals: {
    purchased: number;
    collected: number;
    pending: number;
    overdue: number;
  };
};

const num = (value: unknown) => Number(value ?? 0);

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Todo lo que compró y pagó un cliente, para la vista de historial. */
export async function loadClientHistory(
  supabase: SupabaseClient,
  companyId: string,
  clientId: string
): Promise<ClientHistoryData> {
  const [salesRes, plansRes, cashRes] = await Promise.all([
    supabase
      .from("sales")
      .select("id,sale_number,sold_at,total,financed,down_payment,status,sale_items(name,quantity)")
      .eq("company_id", companyId)
      .eq("client_id", clientId)
      .order("sold_at", { ascending: false })
      .limit(100),
    supabase
      .from("installment_plans")
      .select("id,product_description,total_amount,installment_count,first_due_date,status,sale_id,installments(id,number,due_date,amount,paid_amount,status,paid_at,payment_method,receipt_path)")
      .eq("company_id", companyId)
      .eq("client_id", clientId)
      .order("created_at", { ascending: false }),
    supabase
      .from("cash_movements")
      .select("id,amount,concept,occurred_at,movement_type,payment_methods(name)")
      .eq("company_id", companyId)
      .eq("client_id", clientId)
      .eq("movement_type", "income")
      .order("occurred_at", { ascending: false })
      .limit(100)
  ]);

  if (salesRes.error) throw salesRes.error;
  if (plansRes.error) throw plansRes.error;
  if (cashRes.error) throw cashRes.error;

  const sales: HistorySale[] = (salesRes.data ?? []).map((row: any) => ({
    id: String(row.id),
    sale_number: num(row.sale_number),
    sold_at: String(row.sold_at),
    total: num(row.total),
    financed: Boolean(row.financed),
    down_payment: num(row.down_payment),
    status: row.status,
    items_label: (row.sale_items ?? [])
      .map((item: { name: string; quantity: number }) =>
        num(item.quantity) > 1 ? `${item.name} x${num(item.quantity)}` : item.name
      )
      .join(", ")
  }));

  const plans: HistoryPlan[] = (plansRes.data ?? []).map((row: any) => ({
    id: String(row.id),
    product_description: String(row.product_description),
    total_amount: num(row.total_amount),
    installment_count: num(row.installment_count),
    first_due_date: String(row.first_due_date),
    status: row.status,
    sale_id: row.sale_id ?? null,
    installments: ((row.installments ?? []) as any[])
      .map((i) => ({
        id: String(i.id),
        number: num(i.number),
        due_date: String(i.due_date),
        amount: num(i.amount),
        paid_amount: num(i.paid_amount),
        status: i.status,
        paid_at: i.paid_at ?? null,
        payment_method: i.payment_method ?? null,
        receipt_path: i.receipt_path ?? null
      }))
      .sort((a, b) => a.number - b.number)
  }));

  const payments: HistoryPayment[] = (cashRes.data ?? []).map((row: any) => ({
    id: String(row.id),
    amount: num(row.amount),
    occurred_at: String(row.occurred_at),
    concept: String(row.concept ?? ""),
    method: Array.isArray(row.payment_methods)
      ? row.payment_methods[0]?.name ?? null
      : row.payment_methods?.name ?? null
  }));

  const today = todayISO();
  const activeSales = sales.filter((s) => s.status === "completed");
  const allInstallments = plans
    .filter((p) => p.status !== "cancelled")
    .flatMap((p) => p.installments)
    .filter((i) => i.status !== "cancelled");
  const pendingInstallments = allInstallments.filter((i) => i.status === "pending");

  const round = (value: number) => Math.round(value * 100) / 100;

  return {
    sales,
    plans,
    payments,
    totals: {
      purchased: round(activeSales.reduce((sum, s) => sum + s.total, 0)),
      collected: round(
        activeSales.reduce((sum, s) => sum + s.down_payment, 0) +
          allInstallments.reduce((sum, i) => sum + i.paid_amount, 0)
      ),
      pending: round(pendingInstallments.reduce((sum, i) => sum + i.amount, 0)),
      overdue: round(pendingInstallments.filter((i) => i.due_date < today).reduce((sum, i) => sum + i.amount, 0))
    }
  };
}