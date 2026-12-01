import { createHmac, timingSafeEqual } from "node:crypto";

function obtenerSecretoPdf(): string {
  return (
    process.env.PDF_LINK_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "erp-pdf-token-dev-fallback"
  );
}

function firmarPayload(payload: string): string {
  return createHmac("sha256", obtenerSecretoPdf())
    .update(payload)
    .digest("hex");
}

export function crearTokenPdfTemporal(
  tipo: string,
  docId: string,
  ttlMs = 1000 * 60 * 60 * 48
): string {
  const exp = Date.now() + ttlMs;
  const payload = `${tipo.toLowerCase()}|${docId}|${exp}`;
  const sig = firmarPayload(payload);
  return `${exp}.${sig}`;
}

export function verificarTokenPdfTemporal(
  tipo: string,
  docId: string,
  token: string | null | undefined
): boolean {
  if (!token) return false;
  const partes = token.split(".");
  if (partes.length !== 2) return false;
  const [expStr, sig] = partes;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;

  const esperada = firmarPayload(`${tipo.toLowerCase()}|${docId}|${expStr}`);
  const bufA = Buffer.from(sig);
  const bufB = Buffer.from(esperada);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}
