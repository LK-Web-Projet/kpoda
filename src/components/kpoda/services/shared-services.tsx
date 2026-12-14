import { SharedSection } from "@/components/kpoda/services/shared-section";
import { ServiceSummaryCard } from "@/components/kpoda/services/service-summary-card";
import type { ServiceView } from "@/core/use-cases";

/** « Partagés avec vous » : services d'un proche, en lecture seule, hors de vos totaux. */
export function SharedServices({ services, now }: { services: readonly ServiceView[]; now: Date }) {
  if (services.length === 0) return null;
  return (
    <SharedSection>
      <ul className="flex flex-col gap-3">
        {services.map((service) => (
          <li key={service.followId}>
            <ServiceSummaryCard service={service} now={now} />
          </li>
        ))}
      </ul>
    </SharedSection>
  );
}
