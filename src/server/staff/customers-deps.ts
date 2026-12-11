/**
 * Assemblage de la fiche client du back-office : PostgreSQL, cas d'usage des services, clés.
 */
import "server-only";
import { providers } from "@/core/providers/registry";
import type { CustomerAdminDeps } from "@/core/staff";
import { db } from "@/lib/db";
import { prismaCustomerAdminStore } from "@/lib/stores/customers-admin";
import { serviceDeps } from "@/server/services/deps";
import { staffDeps } from "./deps";

let cached: CustomerAdminDeps | undefined;

export function customerAdminDeps(): CustomerAdminDeps {
  if (!cached) {
    const staff = staffDeps();
    cached = {
      customers: prismaCustomerAdminStore(db),
      services: serviceDeps(),
      crypto: staff.crypto,
      providers,
      rateLimits: staff.rateLimits,
      audit: staff.audit,
    };
  }
  return cached;
}
