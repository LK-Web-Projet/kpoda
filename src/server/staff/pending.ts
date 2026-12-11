/**
 * Connexion de l'équipe en cours : identifiant de la demande de code + adresse masquée,
 * dans un cookie HttpOnly de 10 minutes. Aucune donnée en clair.
 */
import "server-only";
import { cookies } from "next/headers";
import { COOKIES } from "@/server/auth/cookies";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url").toString("utf8").slice(0, 200);

export type StaffCodeCookie = { readonly tokenId: string; readonly maskedTarget: string };

export const encodeStaffCodeCookie = (p: StaffCodeCookie) => `${p.tokenId}.${b64(p.maskedTarget)}`;

export async function readStaffCodeCookie(): Promise<StaffCodeCookie | null> {
  const [tokenId, masked] = (await cookies()).get(COOKIES.staffCode)?.value.split(".") ?? [];
  if (!tokenId || !masked || !/^[a-z0-9]{10,40}$/.test(tokenId)) return null;
  return { tokenId, maskedTarget: unb64(masked) };
}
