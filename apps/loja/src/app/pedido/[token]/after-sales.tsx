import { listOrderReturns, reviewableItems } from "@skale/db/aftersales";
import { ActionForm } from "@/components/action-form";
import { field, primaryButton, secondaryButton } from "@/components/ui";
import { getDb } from "@/lib/db";
import { returnAction, reviewAction } from "./after-sales-actions";

export const returnStatusLabels = {
  requested: "Aguardando resposta da loja",
  approved: "Aprovada",
  rejected: "Não aprovada",
  received: "Produto recebido pela loja",
  finished: "Concluída",
};

/** Avaliação e troca, para quem tem o link do pedido. */
export async function AfterSales({ token, orderId, status }: { token: string; orderId: number; status: string }) {
  if (status !== "shipped" && status !== "delivered") return null;
  const db = getDb();
  const [toReview, requests] = await Promise.all([reviewableItems(db, token), listOrderReturns(db, orderId)]);
  const open = requests.some((request) => ["requested", "approved", "received"].includes(request.status));

  return (
    <>
      {toReview.length > 0 && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Avalie o que você recebeu</h2>
          {toReview.map((item) => (
            <ActionForm key={item.productId} action={reviewAction} className="space-y-2 rounded-md border border-border p-4">
              <input type="hidden" name="token" value={token} />
              <input type="hidden" name="productId" value={item.productId} />
              <p className="font-medium">{item.name}</p>
              <label className="block space-y-1">
                <span className="text-sm">Nota</span>
                <select name="rating" required defaultValue="" className={field}>
                  <option value="" disabled>
                    Escolha
                  </option>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? "estrela" : "estrelas"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-sm">Comentário (opcional)</span>
                <textarea name="comment" rows={3} maxLength={1000} className={field} />
              </label>
              <p className="text-xs text-muted-foreground">Publicamos com o seu primeiro nome, depois de conferir.</p>
              <button type="submit" className={primaryButton}>
                Enviar avaliação
              </button>
            </ActionForm>
          ))}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Troca ou devolução</h2>
        {requests.map((request) => (
          <div key={request.id} className="rounded-md bg-muted p-3 text-sm">
            <p className="font-medium">
              {request.kind === "exchange" ? "Troca" : "Devolução"}: {returnStatusLabels[request.status]}
            </p>
            <p className="whitespace-pre-line">{request.reason}</p>
            {request.storeNote && <p className="whitespace-pre-line">Recado da loja: {request.storeNote}</p>}
          </div>
        ))}
        {!open && (
          <details>
            <summary className="cursor-pointer text-sm underline">Pedir troca ou devolução</summary>
            <ActionForm action={returnAction} className="mt-3 space-y-3">
              <input type="hidden" name="token" value={token} />
              <label className="block space-y-1">
                <span className="text-sm">O que você quer</span>
                <select name="kind" className={field}>
                  <option value="return">Devolver e receber o dinheiro</option>
                  <option value="exchange">Trocar</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-sm">Conte o que aconteceu (quais itens e por quê)</span>
                <textarea name="reason" required minLength={10} maxLength={1000} rows={4} className={field} />
              </label>
              <button type="submit" className={secondaryButton}>
                Enviar pedido
              </button>
            </ActionForm>
          </details>
        )}
      </section>
    </>
  );
}
