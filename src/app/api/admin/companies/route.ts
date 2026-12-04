import { createClient } from "@supabase/supabase-js";

function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : null;

  if (!token) return jsonError("Sesión requerida.", 401);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !publicKey || !serviceKey) {
    return jsonError("Supabase no está configurado en el servidor.", 500);
  }

  const userClient = createClient(url, publicKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const {
    data: { user },
    error: userError
  } = await userClient.auth.getUser(token);

  if (userError || !user) return jsonError("Sesión inválida.", 401);

  const service = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const { data: profile } = await service
    .from("profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profile?.role !== "superadmin") {
    return jsonError("Sin permiso.", 403);
  }

  const [companies, memberships, profiles] = await Promise.all([
    service
      .from("companies")
      .select("id, name, industry, created_at")
      .order("created_at", { ascending: false }),
    service.from("company_memberships").select("company_id, user_id, status"),
    service.from("profiles").select("user_id, email")
  ]);

  return Response.json({
    companies: companies.data ?? [],
    memberships: memberships.data ?? [],
    profiles: profiles.data ?? []
  });
}