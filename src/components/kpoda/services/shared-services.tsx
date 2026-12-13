import { ServiceSummaryCard } from "@/components/kpoda/services/service-summary-card";
import type { ServiceView } from "@/core/use-cases";

/** « Partagés avec vous » : services d'un proche, en lecture seule, hors de vos totaux. */
export function SharedServices({ services, now }: { services: readonly ServiceView[]; now: Date }) {
  if (services.length === 0) return null;
  return (
    <section aria-labelledby="partages-avec-vous" className="flex flex-col gap-3">
      <div>
        <h2 id="partages-avec-vous" className="font-heading text-xl font-bold">
          Partagés avec vous
        </h2>
        <p className="text-sm text-muted-foreground">Vous pouvez les consulter. Ils ne comptent pas dans votre total.</p>
      </div>
      <ul className="flex flex-col gap-3">
        {services.map((service) => (
          <li key={service.followId}>
            <ServiceSummaryCard service={service} now={now} />
          </li>
        ))}
      </ul>
    </section>
  );
}
