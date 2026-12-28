type Review = { id: number; authorName: string; rating: number; comment: string | null; createdAt: Date };

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });

export function Stars({ value }: { value: number }) {
  const full = Math.round(value);
  return (
    <span role="img" aria-label={`${value} de 5 estrelas`}>
      {"★".repeat(full)}
      <span className="text-muted-foreground">{"☆".repeat(5 - full)}</span>
    </span>
  );
}

export function Reviews({ average, total, reviews }: { average: number; total: number; reviews: Review[] }) {
  if (total === 0) return null;
  return (
    <section id="avaliacoes" className="max-w-prose space-y-3">
      <h2 className="text-xl font-semibold">Avaliações</h2>
      <p>
        <Stars value={average} /> {average.toLocaleString("pt-BR")} de 5, {total === 1 ? "1 avaliação" : `${total} avaliações`}
      </p>
      <ul className="divide-y divide-border border-y border-border">
        {reviews.map((review) => (
          <li key={review.id} className="space-y-1 py-3 text-sm">
            <p>
              <Stars value={review.rating} /> <span className="font-medium">{review.authorName}</span>{" "}
              <span className="text-muted-foreground">· compra confirmada · {date.format(review.createdAt)}</span>
            </p>
            {review.comment && <p className="whitespace-pre-line">{review.comment}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
