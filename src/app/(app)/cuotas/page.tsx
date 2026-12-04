import { ModuleGate } from "@/components/ModuleGate";
import { InstallmentsClient } from "@/features/installments/InstallmentsClient";

export default function CuotasPage() {
  return (
    <ModuleGate code="installments" label="Cuotas y cobranzas">
      <InstallmentsClient />
    </ModuleGate>
  );
}