import { listReviewsForModeration, moderateReview } from "@skale/db/aftersales";
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, type ActionState } from "@/components/action-form";
import { Stars } from "@/components/reviews";
import { primaryButton, secondaryButton } from "@/components/ui";
import { attempt } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Avaliações" };

const tabs = { pending: "Aguardando", approved: "Publicadas", rejected: "Recusadas" } as const;

async function moderateAction(_state: ActionState, form: FormData) {
  "use server";
  const user = await requireUser("catalog");
  return attempt(async () =>
    moderateReview(getDb(), Number(form.get("id")), form.get("intent") === "approve" ? "approved" : "rejected", user.id),
  );
}

export default async function ReviewsAdmin({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireUser("catalog");
  const { status } = await searchParams;
  const current = status === "approved" || status === "rejected" ? status : "pending";
  const rows = await listReviewsForModeration(getDb(), current);

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Avaliações</h1>
      <nav aria-label="Situação" className="flex gap-4 text-sm">
        {Object.entries(tabs).map(([key, label]) => (
          <Link key={key} href={`/admin/avaliacoes?status=${key}`} aria-current={key === current} className="underline aria-[current=true]:font-semibold">
            {label}
          </Link>
        ))}
      </nav>
      <ul className="divide-y divide-border border-y border-border">
        {rows.map(({ review, productName }) => (
          <li key={review.id} className="space-y-2 py-3 text-sm">
            <p>
              <Stars value={review.rating} /> <span className="font-medium">{productName}</span> · {review.authorName}
            </p>
            {review.comment && <p className="whitespace-pre-line">{review.comment}</p>}
            <ActionForm action={moderateAction} className="flex gap-2">
              <input type="hidden" name="id" value={review.id} />
              {current !== "approved" && (
                <button type="submit" name="intent" value="approve" className={primaryButton}>
                  Publicar
                </button>
              )}
              {current !== "rejected" && (
                <button type="submit" name="intent" value="reject" className={secondaryButton}>
                  {current === "approved" ? "Retirar da loja" : "Recusar"}
                </button>
              )}
            </ActionForm>
          </li>
        ))}
        {rows.length === 0 && <li className="py-3 text-sm">Nada aqui.</li>}
      </ul>
      <p className="text-xs text-muted-foreground">
        Recuse o que tiver ofensa ou dado pessoal. Esconder só as notas baixas engana o comprador.
      </p>
    </div>
  );
}
