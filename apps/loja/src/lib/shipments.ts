import "server-only";
import { buildPackage } from "@skale/core";
import { createShipment, listShipmentItems, removeShipment } from "@skale/db/aftersales";
import { AdminError } from "@skale/db/admin";
import { getOrderById } from "@skale/db/orders";
import { getDb } from "./db";
import { getShipmentClient } from "./jobs";
import { getStoreConfig } from "./store-config";

export const forgetShipment = (orderId: number) => removeShipment(getDb(), orderId);

export async function sendToCarrier(orderId: number, serviceId: number, invoiceKey: string | null) {
  const db = getDb();
  const [client, store, order] = await Promise.all([getShipmentClient(db), getStoreConfig(), getOrderById(db, orderId)]);
  const sender = store.sender;
  if (!client || !sender) throw new AdminError("Configure o token do Melhor Envio e o remetente.");
  const address = order?.shippingAddress;
  if (!order || !address) throw new AdminError("Pedido sem endereço de entrega.");
  if (!store.shipping.services.includes(String(serviceId))) throw new AdminError("Serviço não configurado.");
  const key = invoiceKey?.replace(/\s/g, "") || null;
  if (key && !/^\d{44}$/.test(key)) throw new AdminError("A chave da nota tem 44 números.");

  const items = await listShipmentItems(db, orderId);
  const value = Math.max(1, order.subtotalCents - order.couponDiscountCents);
  try {
    await createShipment(db, orderId, serviceId, () =>
      client.addToCart({
        serviceId,
        sender,
        recipient: {
          ...address,
          address: address.street,
          name: order.customerName!,
          document: order.customerCpf!,
          phone: order.customerPhone!,
          email: order.customerEmail!,
        },
        products: order.items.map((item) => ({ name: item.snapshot.productName, totalCents: item.totalCents })),
        parcel: buildPackage(items),
        insuranceCents: value,
        invoiceKey: key,
      }),
    );
  } catch (error) {
    if (error instanceof Error && error.name === "Error") throw new AdminError(error.message);
    throw error;
  }
}
