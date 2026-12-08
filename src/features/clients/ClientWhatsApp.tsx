"use client";

import { useTenant } from "@/contexts/TenantContext";
import { buildWhatsAppLink } from "@/services/installments";

/** Abre WhatsApp con un mensaje armado para el cliente. Sin envío automático. */
export function ClientWhatsApp({ phone, clientName }: { phone: string | null; clientName: string }) {
  const { currentCompany } = useTenant();
  const firstName = clientName.split(" ")[0] || "";
  const message = `Hola ${firstName}, te escribe ${currentCompany?.name ?? "tu negocio"}. ¿Cómo estás?`;
  const link = buildWhatsAppLink(phone, message);

  if (!link) {
    return <span className="cell-sub">Cargá un teléfono para usar WhatsApp</span>;
  }

  return (
    <a className="button button-dark" href={link} target="_blank" rel="noopener noreferrer">
      Enviar WhatsApp
    </a>
  );
}