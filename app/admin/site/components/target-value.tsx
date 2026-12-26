import { UuidText } from './uuid-text';

/** Keeps YYYY-MM-DD dates on one line; a narrow screen otherwise breaks them at the hyphens. */
export function KeepDates({ text }: { text: string }) {
  return text.split(/(\d{4}-\d{2}-\d{2})/).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    )
  );
}

/** A readable label with its ID one click away (labels such as an event's league and date aren't unique); the ID alone when there's no label. */
export function TargetValue({ label, id, idLabel }: { label: string | null; id: string; idLabel: string }) {
  if (!label) return <UuidText value={id} label={idLabel} />;
  return (
    <details className="group min-w-0 pt-1.5">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 gap-y-0.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 break-words">
          <KeepDates text={label} />
        </span>
        <span className="shrink-0 text-xs font-normal text-muted-foreground underline-offset-2 group-open:hidden hover:underline">Show ID</span>
        <span className="hidden shrink-0 text-xs font-normal text-muted-foreground underline-offset-2 group-open:inline hover:underline">Hide ID</span>
      </summary>
      <UuidText value={id} label={idLabel} className="mt-1 font-normal" />
    </details>
  );
}
