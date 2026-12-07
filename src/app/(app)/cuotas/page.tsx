import { ModuleGate } from "@/components/ModuleGate";
import { ClientHistory } from "@/features/installments/ClientHistory";
import { InstallmentsClient } from "@/features/installments/InstallmentsClient";

export default function CuotasPage() {
  return (
    <ModuleGate code="installments" label="Cuotas y cobranzas">
      <InstallmentsClient />
      <ClientHistory />
    </ModuleGate>
  );
}