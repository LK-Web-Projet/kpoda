"use client";

/**
 * « Il peut aussi les voir dans son compte Kpoda » (page Proches), en lecture seule et après son accord.
 * La valeur part par un champ caché : une remise à zéro du formulaire ne change pas le choix.
 */
import { useRef, useState } from "react";
import { useFormResets } from "@/components/kpoda/use-form-resets";

export function AppAccessChoice({ initial }: { initial: boolean }) {
  const [open, setOpen] = useState(initial);
  const ref = useRef<HTMLDivElement>(null);
  const resets = useFormResets(ref);
  return (
    <div ref={ref}>
      <input type="hidden" name="appAccess" value={open ? "1" : "0"} />
      <label
        key={resets}
        className="flex cursor-pointer items-start gap-3 rounded-control bg-card p-3 ring-1 ring-border has-checked:ring-2 has-checked:ring-primary has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
      >
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-primary" />
        <span className="flex flex-col">
          <span className="text-base font-medium">Il peut aussi les voir dans son compte Kpoda</span>
          <span className="text-sm text-muted-foreground">
            En lecture seule et avec son accord, s&apos;il se connecte avec ce même email ou ce même numéro
          </span>
        </span>
      </label>
    </div>
  );
}
