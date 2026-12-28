"use server";

import { updateReturn, type ReturnStatus } from "@skale/db/aftersales";
import { AdminError } from "@skale/db/admin";
import type { ActionState } from "@/components/action-form";
import { attempt, fields } from "@/lib/admin-form";
import { requireUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getOrderQueue, syncShipments } from "@/lib/jobs";
import { refundPayment } from "@/lib/refunds";
import { forgetShipment, sendToCarrier } from "@/lib/shipments";

const orderId = (form: FormData) => Number(form.get("orderId")) || 0;

export async function shipmentAction(_state: ActionState, form: FormData) {
  await requireUser("orders");
  return attempt(async () => {
    const read = fields(form);
    const intent = read.text("intent");
    if (intent === "create") {
      return sendToCarrier(orderId(form), Number(form.get("service")), read.optional("invoiceKey"));
    }
    if (intent === "forget") return forgetShipment(orderId(form));
    try {
      await syncShipments(getDb());
    } catch (error) {
      throw new AdminError(error instanceof Error ? error.message : "Não foi possível consultar o rastreio.");
    }
  });
}

export async function returnStepAction(_state: ActionState, form: FormData) {
  const user = await requireUser("orders");
  return attempt(async () => {
    const read = fields(form);
    const queue = await getOrderQueue();
    await updateReturn(
      getDb(),
      Number(form.get("returnId")),
      read.text("intent") as ReturnStatus,
      read.optional("note"),
      user.id,
      (tx, returnId) => queue.sendShopMail({ kind: "return", returnId }, tx),
    );
  });
}

export async function refundAction(_state: ActionState, form: FormData) {
  const user = await requireUser("settings");
  return attempt(async () => {
    const read = fields(form);
    if (read.text("confirm").trim().toUpperCase() !== "REEMBOLSAR") {
      throw new AdminError('Digite "REEMBOLSAR" para confirmar.');
    }
    const amount = read.optional("amount") ? read.money("amount", "Valor") : null;
    await refundPayment(orderId(form), Number(form.get("paymentId")), amount, user.id);
  });
}
