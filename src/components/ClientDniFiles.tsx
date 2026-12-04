"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

const BUCKET = "dni-clientes";
const MAX_SIDE = 1600;
const SIGNED_URL_SECONDS = 60;

type Side = "front" | "back";

type Props = {
  companyId: string;
  clientId: string | null;
  frontPath: string | null;
  backPath: string | null;
  onSaved: () => void;
};

const SIDE_LABEL: Record<Side, string> = {
  front: "Frente",
  back: "Dorso"
};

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

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.85)
  );
  if (!blob) throw new Error("No se pudo comprimir la imagen.");
  return blob;
}

export function ClientDniFiles({
  companyId,
  clientId,
  frontPath,
  backPath,
  onSaved
}: Props) {
  const [paths, setPaths] = useState<Record<Side, string | null>>({
    front: frontPath,
    back: backPath
  });
  const [busy, setBusy] = useState<Side | null>(null);
  const [error, setError] = useState("");

  // Si llegan rutas nuevas desde el padre, las sincronizamos.
  useEffect(() => {
    setPaths({ front: frontPath, back: backPath });
  }, [frontPath, backPath]);

  async function upload(side: Side, file: File) {
    if (!supabaseBrowser || !clientId) return;

    setBusy(side);
    setError("");

    try {
      const blob = await compressImage(file);
      // La primera carpeta es el id de la empresa: la regla de storage la compara con la membresía.
      const path = `${companyId}/${clientId}/dni-${side}.jpg`;

      const { error: uploadError } = await supabaseBrowser.storage
        .from(BUCKET)
        .upload(path, blob, { upsert: true, contentType: "image/jpeg" });
      if (uploadError) throw uploadError;

      const column = side === "front" ? "dni_front_path" : "dni_back_path";
      const { error: updateError } = await supabaseBrowser
        .from("clients")
        .update({ [column]: path })
        .eq("id", clientId);
      if (updateError) throw updateError;

      setPaths((current) => ({ ...current, [side]: path }));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo subir la foto.");
    } finally {
      setBusy(null);
    }
  }

  async function getSignedUrl(side: Side) {
    const path = paths[side];
    if (!supabaseBrowser || !path) return null;

    const { data, error: signError } = await supabaseBrowser.storage
      .from(BUCKET)
      .createSignedUrl(path, SIGNED_URL_SECONDS);
    if (signError || !data) {
      setError("No se pudo generar el enlace de la foto.");
      return null;
    }
    return data.signedUrl;
  }

  async function view(side: Side) {
    const url = await getSignedUrl(side);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }

  async function download(side: Side) {
    const url = await getSignedUrl(side);
    if (!url) return;

    // Descargamos como blob para que el navegador guarde el archivo con nombre.
    const response = await fetch(url);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `dni-${side}-${clientId}.jpg`;
    anchor.click();
    URL.revokeObjectURL(objectUrl);
  }

  if (!clientId) {
    return (
      <div className="form-message">
        Guardá el cliente primero para poder adjuntar las fotos del DNI.
      </div>
    );
  }

  return (
    <div className="client-dni-files">
      {error ? <div className="form-message error">{error}</div> : null}

      {(["front", "back"] as Side[]).map((side) => {
        const hasPhoto = Boolean(paths[side]);
        return (
          <div className="client-dni-item" key={side}>
            <div>
              <strong>DNI {SIDE_LABEL[side]}</strong>
              <span>{hasPhoto ? "Cargada" : "Sin foto"}</span>
            </div>

            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy !== null}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void upload(side, file);
              }}
            />

            {busy === side ? <small>Subiendo...</small> : null}

            {hasPhoto ? (
              <div className="row-actions">
                <button type="button" onClick={() => void view(side)}>Ver</button>
                <button type="button" onClick={() => void download(side)}>Descargar</button>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}