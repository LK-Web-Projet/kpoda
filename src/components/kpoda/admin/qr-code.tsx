import "server-only";
import { qrDrawing } from "@/lib/qr";

/**
 * QR code dessiné sur le serveur. Toujours noir sur blanc, même en mode sombre :
 * beaucoup d'applications ne lisent pas un code aux couleurs inversées.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
  const { size, path } = qrDrawing(value);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className="size-56 rounded-control">
      <path d={`M0 0h${size}v${size}H0z`} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
