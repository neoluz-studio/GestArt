"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Company = {
  id: string;
  name: string;
  industry: string | null;
  created_at: string;
};

type Membership = {
  company_id: string;
  user_id: string;
  status: string | null;
};

type ProfileEmail = {
  user_id: string;
  email: string | null;
};

type AdminData = {
  companies: Company[];
  memberships: Membership[];
  profiles: ProfileEmail[];
};

export default function AdminPage() {
  const router = useRouter();
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      if (!supabaseBrowser) {
        setError("Falta configurar Supabase en .env.local.");
        setLoading(false);
        return;
      }

      const { data: sessionData } = await supabaseBrowser.auth.getSession();
      const token = sessionData.session?.access_token;

      if (!token) {
        router.replace("/login");
        return;
      }

      const response = await fetch("/api/admin/companies", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });

      const json = await response.json();

      if (!response.ok) {
        setError(json.error ?? "No se pudo cargar el panel.");
        setLoading(false);
        return;
      }

      setData(json as AdminData);
      setLoading(false);
    }

    load();
  }, [router]);

  const emailById = useMemo(() => {
    const map: Record<string, string> = {};
    (data?.profiles ?? []).forEach((p) => {
      map[p.user_id] = p.email ?? "sin email";
    });
    return map;
  }, [data]);

  if (loading) {
    return <main style={{ padding: 24 }}>Cargando panel...</main>;
  }

  if (error) {
    return (
      <main style={{ padding: 24 }}>
        <h1>Panel de administración</h1>
        <p style={{ color: "crimson" }}>{error}</p>
        <button onClick={() => router.push("/dashboard")}>Ir al dashboard</button>
      </main>
    );
  }

  return (
    <main style={{ padding: 24 }}>
      <h1>Panel de administración</h1>

      <h2>Empresas</h2>
      <table>
        <thead>
          <tr>
            <th>Empresa</th>
            <th>Rubro</th>
            <th>Creada</th>
            <th>Administrador</th>
          </tr>
        </thead>
        <tbody>
          {(data?.companies ?? []).map((company) => {
            const members = (data?.memberships ?? []).filter(
              (m) => m.company_id === company.id
            );
            return (
              <tr key={company.id}>
                <td>{company.name}</td>
                <td>{company.industry ?? "-"}</td>
                <td>
                  {new Date(company.created_at).toLocaleDateString("es-AR")}
                </td>
                <td>
                  {members.length
                    ? members.map((m) => emailById[m.user_id] ?? "sin email").join(", ")
                    : "sin miembros"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </main>
  );
}