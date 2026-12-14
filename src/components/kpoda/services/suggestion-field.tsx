"use client";

import { type ComponentProps, useState } from "react";
import { FieldWithHelp } from "@/components/kpoda/field-with-help";

/** Champ libre avec des suggestions à toucher ; toucher à nouveau celle qui est choisie vide le champ. */
export function SuggestionField({
  suggestions,
  defaultValue = "",
  ...field
}: Omit<ComponentProps<typeof FieldWithHelp>, "value" | "defaultValue" | "onChange"> & { suggestions: readonly string[]; defaultValue?: string }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <div className="flex flex-col gap-3">
      <FieldWithHelp {...field} value={value} onChange={(event) => setValue(event.target.value)} />
      <ul aria-label="Suggestions" className="flex flex-wrap gap-2">
        {suggestions.map((suggestion) => (
          <li key={suggestion}>
            <button
              type="button"
              aria-pressed={value === suggestion}
              onClick={() => setValue(value === suggestion ? "" : suggestion)}
              className="inline-flex min-h-11 items-center rounded-full bg-card px-4 text-base font-medium ring-1 ring-border outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:ring-primary"
            >
              {suggestion}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
