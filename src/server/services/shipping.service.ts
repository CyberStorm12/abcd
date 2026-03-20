export type ShippingZone = "INSIDE_DHAKA" | "OUTSIDE_DHAKA";
export type ShippingMethod = "STANDARD" | "EXPRESS";

export function calculateShipping({ zone, method, subtotal }: { zone: ShippingZone; method: ShippingMethod; subtotal: number }) {
  const freeThreshold = Number(process.env.FREE_SHIPPING_THRESHOLD || 3000);
  if (subtotal >= freeThreshold && method === "STANDARD") return 0;

  if (zone === "INSIDE_DHAKA") {
    return method === "EXPRESS"
      ? Number(process.env.DHAKA_EXPRESS_FEE || 120)
      : Number(process.env.DHAKA_STANDARD_FEE || 70);
  }

  return method === "EXPRESS"
    ? Number(process.env.OUTSIDE_DHAKA_EXPRESS_FEE || 180)
    : Number(process.env.OUTSIDE_DHAKA_STANDARD_FEE || 120);
}
