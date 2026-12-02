> ⚠️ **Document remplacé** par [idéé.md](idéé.md) v2.0 (sections 6 et 7 : structure du projet et contrat des fournisseurs).
> Conservé pour mémoire.

factubip/
├── prisma/
│   └── schema.prisma
├── src/
│   ├── app/                     # Next.js (pages, Server Actions, routes API)
│   │   ├── (auth)/connexion/
│   │   ├── (app)/tableau-de-bord/
│   │   ├── (app)/services/[id]/       # historique par service
│   │   ├── p/[token]/                 # page de paiement
│   │   └── api/webhooks/whatsapp/route.ts
│   ├── lib/
│   │   ├── db.ts
│   │   ├── providers/            # ← extensible
│   │   │   ├── base.ts
│   │   │   ├── service-public-bj.ts
│   │   │   ├── sbee.ts
│   │   │   ├── soneb.ts
│   │   │   └── registry.ts
│   │   ├── notifiers/
│   │   │   ├── base.ts
│   │   │   └── whatsapp-cloud.ts
│   │   ├── sync.ts               # détection nouvelles factures / payées
│   │   └── messages.ts
│   └── worker/
│       └── index.ts              # pg-boss : planification et tâches
├── tests/fixtures/
├── docker-compose.yml
└── package.json


Aperçu : la couche fournisseurs en TypeScript
// src/lib/providers/base.ts
export type NormalizedBill = {
  externalId: string;
  reference: string;
  period: Date;          // 1er jour du mois
  amount: number;
  balance: number;
  dueDate: Date | null;
  holderName: string | null;
  raw: unknown;
};

export class ProviderUnavailable extends Error {}
export class ProviderFormatChanged extends Error {}

export interface Provider {
  code: string;            // "SBEE"
  label: string;           // "SBEE – Électricité"
  icon: string;            // "💡"
  category: "electricity" | "water" | "internet" | "other";
  referenceRegex: RegExp;
  referenceHint: string;
  paymentUrl: string;
  fetchBills(reference: string): Promise<NormalizedBill[]>;
}

// src/lib/providers/registry.ts
import { servicePublicProvider } from "./service-public-bj";

export const providers = [
  servicePublicProvider({
    code: "SBEE", label: "SBEE – Électricité", icon: "💡", category: "electricity",
    path: "/sbee/postpaid/bill", paymentUrl: "https://sbee.service-public.bj/sbee/info",
  }),
  servicePublicProvider({
    code: "SONEB", label: "SONEB – Eau", icon: "💧", category: "water",
    path: "/soneb/subscriber/bill", paymentUrl: "https://soneb.service-public.bj/soneb/info",
  }),
];

export const getProvider = (code: string) => {
  const p = providers.find((p) => p.code === code);
  if (!p) throw new Error(`Fournisseur inconnu : ${code}`);
  return p;
};