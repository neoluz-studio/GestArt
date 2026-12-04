import type { SupabaseClient } from "@supabase/supabase-js";
import { createManualCashMovement } from "@/services/cash";

const RECEIPT_BUCKET = "comprobantes-pago";
const MAX_SIDE = 1600;

export type InstallmentStatus = "pending" | "paid" | "cancelled";

export type InstallmentRow = {
  id: string;
  plan_id: string;
  number: number;
  due_date: string;
  amount: number;
  paid_amount: number;
  status: InstallmentStatus;
  payment_method: "cash" | "transfer" | null;
  paid_at: string | null;
  receipt_path: string | null;
  client_id: string;
  client_name: string;
  client_phone: string | null;
  product_description: string;
  installment_count: number;
};

export type PlanRow = {
  id: string;
  client_id: string;
  client_name: string;
  client_phone: string | null;
  product_description: string;
  total_amount: number;
  installment_count: number;
  first_due_date: string;
  status: "active" | "completed" | "cancelled";
  notes: string | null;
  created_at: string;
};

export type PlanInput = {
  client_id: string;
  product_description: string;
  total_amount: number;
  installment_count: number;
  first_due_date: string;
  notes?: string | null;
};

export type PaymentInput = {
  paymentMethodId: string;
  mode: "efectivo" | "transferencia";
  receipt?: File | null;
};

type ClientJoin = { name: string; phone: string | null } | { name: string; phone: string | null }[] | null;

type InstallmentJoin = {
  id: string;
  plan_id: string;
  number: number;
  due_date: string;
  amount: number;
  paid_amount: number;
  status: InstallmentStatus;
  payment_method: "cash" | "transfer" | null;
  paid_at: string | null;
  receipt_path: string | null;
  installment_plans: {
    client_id: string;
    product_description: string;
    installment_count: number;
    clients: ClientJoin;
  } | null;
};

type PlanJoin = {
  id: string;
  client_id: string;
  product_description: string;
  total_amount: number;
  installment_count: number;
  first_due_date: string;
  status: "active" | "completed" | "cancelled";
  notes: string | null;
  created_at: string;
  clients: ClientJoin;
};

const INSTALLMENT_COLUMNS =
  "id,plan_id,number,due_date,amount,paid_amount,status,payment_method,paid_at,receipt_path," +
  "installment_plans!inner(client_id,product_description,installment_count,clients(name,phone))";

function pickClient(value: ClientJoin) {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

export function toISODate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

// Reparte el total en centavos. La última cuota absorbe la diferencia de redondeo.
export function buildSchedule(total: number, count: number, firstDue: string) {
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / count);
  const remainder = cents - base * count;
  const [year, month, day] = firstDue.split("-").map(Number);

  return Array.from({ length: count }, (_, index) => {
    const targetMonth = month - 1 + index;
    const lastDay = new Date(year, targetMonth + 1, 0).getDate();
    const date = new Date(year, targetMonth, Math.min(day, lastDay));
    const amountCents = index === count - 1 ? base + remainder : base;
    return {
      number: index + 1,
      due_date: toISODate(date),
      amount: amountCents / 100
    };
  });
}

function mapInstallment(row: InstallmentJoin): InstallmentRow | null {
  const plan = row.installment_plans;
  if (!plan) return null;
  const client = pickClient(plan.clients);
  return {
    id: row.id,
    plan_id: row.plan_id,
    number: row.number,
    due_date: row.due_date,
    amount: Number(row.amount),
    paid_amount: Number(row.paid_amount),
    status: row.status,
    payment_method: row.payment_method,
    paid_at: row.paid_at,
    receipt_path: row.receipt_path,
    client_id: plan.client_id,
    client_name: client?.name ?? "Sin nombre",
    client_phone: client?.phone ?? null,
    product_description: plan.product_description,
    installment_count: plan.installment_count
  };
}

// Cuotas pendientes con vencimiento hasta la fecha indicada (incluye las vencidas).
export async function listInstallments(
  supabase: SupabaseClient,
  companyId: string,
  untilDate: string
): Promise<InstallmentRow[]> {
  const { data, error } = await supabase
    .from("installments")
    .select(INSTALLMENT_COLUMNS)
    .eq("company_id", companyId)
    .eq("status", "pending")
    .lte("due_date", untilDate)
    .order("due_date");

  if (error) throw error;
  return ((data ?? []) as unknown as InstallmentJoin[])
    .map(mapInstallment)
    .filter((row): row is InstallmentRow => row !== null);
}

export async function listPlans(supabase: SupabaseClient, companyId: string): Promise<PlanRow[]> {
  const { data, error } = await supabase
    .from("installment_plans")
    .select("id,client_id,product_description,total_amount,installment_count,first_due_date,status,notes,created_at,clients(name,phone)")
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) throw error;
  return ((data ?? []) as unknown as PlanJoin[]).map((row) => {
    const client = pickClient(row.clients);
    return {
      id: row.id,
      client_id: row.client_id,
      client_name: client?.name ?? "Sin nombre",
      client_phone: client?.phone ?? null,
      product_description: row.product_description,
      total_amount: Number(row.total_amount),
      installment_count: row.installment_count,
      first_due_date: row.first_due_date,
      status: row.status,
      notes: row.notes,
      created_at: row.created_at
    };
  });
}

export async function createInstallmentPlan(
  supabase: SupabaseClient,
  companyId: string,
  userId: string,
  input: PlanInput
): Promise<string> {
  const product = input.product_description.trim();
  if (!input.client_id) throw new Error("Elegí un cliente.");
  if (!product) throw new Error("Indicá el producto.");
  if (!(input.total_amount > 0)) throw new Error("El monto total tiene que ser mayor a cero.");
  if (!(input.installment_count >= 1 && input.installment_count <= 60)) {
    throw new Error("La cantidad de cuotas tiene que estar entre 1 y 60.");
  }
  if (!input.first_due_date) throw new Error("Indicá la fecha del primer vencimiento.");

  const { data: plan, error: planError } = await supabase
    .from("installment_plans")
    .insert({
      company_id: companyId,
      client_id: input.client_id,
      product_description: product,
      total_amount: input.total_amount,
      installment_count: input.installment_count,
      first_due_date: input.first_due_date,
      notes: input.notes?.trim() || null,
      created_by: userId
    })
    .select("id")
    .single();

  if (planError) throw planError;

  const schedule = buildSchedule(input.total_amount, input.installment_count, input.first_due_date).map((item) => ({
    company_id: companyId,
    plan_id: plan.id,
    number: item.number,
    due_date: item.due_date,
    amount: item.amount
  }));

  const { error: itemsError } = await supabase.from("installments").insert(schedule);
  if (itemsError) {
    // Si fallan las cuotas, borramos el plan para no dejar un plan sin cuotas.
    await supabase.from("installment_plans").delete().eq("id", plan.id);
    throw itemsError;
  }

  return plan.id as string;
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

// Cobro de una cuota: primero sube el comprobante (si hay), después registra en caja y por último marca la cuota.
export async function payInstallment(
  supabase: SupabaseClient,
  companyId: string,
  row: InstallmentRow,
  input: PaymentInput
) {
  if (row.status !== "pending") throw new Error("Esta cuota ya no está pendiente.");
  if (!input.paymentMethodId) throw new Error("Elegí la cuenta donde entra el dinero.");
  if (input.mode === "transferencia" && !input.receipt) {
    throw new Error("Para transferencia tenés que adjuntar el comprobante.");
  }

  let receiptPath: string | null = null;
  if (input.mode === "transferencia" && input.receipt) {
    const blob = await compressImage(input.receipt);
    receiptPath = `${companyId}/${row.id}.jpg`;
    const { error: uploadError } = await supabase.storage
      .from(RECEIPT_BUCKET)
      .upload(receiptPath, blob, { upsert: true, contentType: "image/jpeg" });
    if (uploadError) throw uploadError;
  }

  const cashId = await createManualCashMovement(supabase, companyId, {
    movement_type: "income",
    concept: `Cuota ${row.number}/${row.installment_count} · ${row.product_description}`,
    amount: row.amount,
    payment_method_id: input.paymentMethodId,
    client_id: row.client_id,
    reference: `cuota:${row.id}`
  });

  const { error } = await supabase
    .from("installments")
    .update({
      status: "paid",
      paid_amount: row.amount,
      payment_method: input.mode === "transferencia" ? "transfer" : "cash",
      paid_at: new Date().toISOString(),
      receipt_path: receiptPath,
      cash_movement_id: cashId
    })
    .eq("id", row.id)
    .eq("company_id", companyId);

  if (error) {
    throw new Error(`El cobro quedó registrado en caja, pero no se pudo marcar la cuota: ${error.message}`);
  }
}

export function buildWhatsAppLink(phone: string | null, message: string) {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = digits.slice(1);
  if (!digits.startsWith("54")) digits = `54${digits}`;
  if (!digits.startsWith("549")) digits = `549${digits.slice(2)}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function buildReminderMessage(companyName: string, row: InstallmentRow) {
  const firstName = row.client_name.split(" ")[0];
  const due = new Date(`${row.due_date}T00:00:00`).toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
  const amount = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(row.amount);
  return `Hola ${firstName}, soy ${companyName}. Te recordamos que la cuota ${row.number} de ${row.installment_count} de ${row.product_description} vence el ${due} por ${amount}. ¡Gracias!`;
}