import { PagePlaceholder } from "@/components/kpoda/page-placeholder";
import type { Permission } from "@/core/security";
import { requireStaff } from "@/server/staff/session";

/** Rubrique du back-office pas encore construite : la permission est déjà vérifiée. */
export async function AdminPlaceholder({
  permission,
  title,
  description,
}: {
  permission: Permission;
  title: string;
  description: string;
}) {
  await requireStaff(permission);
  return <PagePlaceholder title={title} description={description} />;
}
