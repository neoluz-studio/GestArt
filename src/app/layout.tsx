import type { Metadata, Viewport } from "next";
import { DM_Sans, Manrope } from "next/font/google";
import { Providers } from "@/components/Providers";
import "@/styles/base.css";
import "@/styles/pedidos.css";
import "@/styles/presupuestos.css";
import "@/styles/gestart.css";
import "@/styles/pos.css";
import "@/styles/premium.css";

const bodyFont = DM_Sans({ subsets: ["latin"], variable: "--font-body", display: "swap" });
const displayFont = Manrope({ subsets: ["latin"], variable: "--font-display", display: "swap" });

export const metadata: Metadata = {
  title: "GestArt | Gestión inteligente",
  description: "GestArt: gestión empresarial configurable para clientes, ventas, cuotas, caja, inventario y reportes",
  applicationName: "GestArt"
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#17151d"
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" className={`${bodyFont.variable} ${displayFont.variable}`} data-scroll-behavior="smooth">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}