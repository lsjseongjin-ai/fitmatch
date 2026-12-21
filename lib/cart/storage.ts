export const cartKey = "fitmatch:shopping-cart:v1";
export type CartItem = {
  kind: "approved" | "demo";
  variantId: string;
  sizeId: string;
  brand: string;
  name: string;
  sizeLabel: string;
  color?: string;
  url?: string;
  priceKrw?: number;
};
export function safePurchaseUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return;
  try {
    const url = new URL(raw);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch { /* invalid URL */ }
}
export function cartIdentity(item: CartItem) {
  return JSON.stringify([item.kind, item.variantId, item.sizeId]);
}
export function readCart(raw: string | null): CartItem[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Invalid cart");
  const items = new Map<string, CartItem>();
  for (const value of parsed) {
    if (!value || typeof value !== "object" || !["approved", "demo"].includes(value.kind) ||
        !["variantId", "sizeId", "brand", "name", "sizeLabel"].every(key => typeof value[key] === "string" && value[key].length > 0 && value[key].length <= 500)) continue;
    const item: CartItem = {kind:value.kind, variantId:value.variantId, sizeId:value.sizeId, brand:value.brand,name:value.name,sizeLabel:value.sizeLabel};
    if (typeof value.color === "string") item.color=value.color.slice(0,500);
    if (item.kind === "approved") {
      item.url=safePurchaseUrl(value.url);
      if (Number.isSafeInteger(value.priceKrw) && value.priceKrw >= 0) item.priceKrw=value.priceKrw;
    }
    items.set(cartIdentity(item),item);
  }
  return [...items.values()];
}
export function addCartItem(items: CartItem[], item: CartItem): CartItem[] {
  const normalized = readCart(JSON.stringify([item]))[0];
  if (!normalized) throw new Error("Invalid product");
  const id=cartIdentity(normalized);
  return [...items.filter(existing=>cartIdentity(existing)!==id),normalized];
}
export function removeCartItem(items: CartItem[], item: CartItem) {
  return items.filter(existing=>cartIdentity(existing)!==cartIdentity(item));
}
export function updateCart(storage: Pick<Storage,"getItem"|"setItem">, update: (items:CartItem[])=>CartItem[]) {
  const items=update(readCart(storage.getItem(cartKey)));
  storage.setItem(cartKey,JSON.stringify(items));
  return items;
}
