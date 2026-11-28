// Soft grey shapes shown while a page's data loads
export function FormSkeleton() {
  return (
    <div className="flex max-w-[480px] flex-col gap-[18px]" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <div className="h-4 w-24 animate-pulse rounded bg-brand-tint" />
          <div className="h-12 animate-pulse rounded-field bg-brand-tint" />
        </div>
      ))}
    </div>
  );
}

// Same shape as the cards: recipes 4:5, book covers 3:4
export function CardsSkeleton({ shape = "recipe" }: { shape?: "recipe" | "book" }) {
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 sm:gap-x-7 lg:grid-cols-4" aria-hidden="true">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex flex-col gap-3">
          <div className={`${shape === "book" ? "aspect-[3/4]" : "aspect-[4/5]"} animate-pulse rounded-photo bg-brand-tint`} />
          <div className="h-4 w-3/4 animate-pulse rounded bg-brand-tint" />
        </div>
      ))}
    </div>
  );
}
