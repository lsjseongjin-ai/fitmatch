import type { CatalogCategory } from "../measurements/definitions";
import type { MeasurementValue } from "../measurements/model";

export const measurementProtocolVersion = "garment-v1";

export type Brand = Readonly<{
  id: string;
  name: string;
  verifiedAliases: readonly string[];
}>;

export type Product = Readonly<{
  id: string;
  brandId: string;
  modelName: string;
  modelCode?: string;
  category: CatalogCategory;
}>;

export type ProductVariant = Readonly<{
  id: string;
  productId: string;
  color?: string;
  season?: string;
  version?: string;
}>;

export type ProductSize = Readonly<{
  id: string;
  variantId: string;
  label: string;
  sizeSystem?: string;
}>;

export type VerificationStatus = "verified" | "unverified" | "rejected";
export type PermissionStatus = "allowed" | "denied" | "unknown";

export type ProductSource = Readonly<{
  id: string;
  provider: string;
  method: "manual" | "url" | "csv" | "api";
  externalId?: string;
  url?: string;
  checkedAt?: string;
  verificationStatus: VerificationStatus;
  permissions: Readonly<Record<"lookup" | "store" | "reuse" | "display", PermissionStatus>>;
  permissionEvidence?: string;
} & (
  | { kind: "seller_provided"; sellerId: string }
  | { kind: "external_lookup" }
)>;

export type Seller = Readonly<{ id: string; name: string }>;

export type ProductSelection = Readonly<{
  brandId: string;
  productId: string;
  variantId: string;
  sizeId: string;
}>;

export type SellerListing = Readonly<{
  id: string;
  sellerId: string;
  selection: ProductSelection;
  sourceId: string;
  price: Readonly<{ amount: number; currency: string }>;
  stock: number | null;
  purchaseUrl: string;
}>;

export type IdentityLevel = "brand" | "model" | "variant" | "size";

export type IdentityEvidence = Readonly<{
  kind: "verified_identifier" | "user_confirmation" | "name_similarity";
  resolvedId: string;
  // Automatic verification uses the ID of a trusted record for each level.
  reference: string;
}>;

export type CatalogIdentityRecord = Readonly<{
  id: string;
  sourceId: string;
  selection: ProductSelection;
}>;

export type ProductIdentityMatch = Readonly<{
  sourceId: string;
  selection: ProductSelection;
  // These fields describe the claim. Trusted verification is checked separately.
  status: "confirmed" | "unconfirmed" | "conflict";
  confirmation: "automatic" | "user" | null;
  evidence: Readonly<Partial<Record<IdentityLevel, IdentityEvidence>>>;
}>;

export type MeasurementSet = Readonly<{
  id: string;
  productSizeId: string;
  category: CatalogCategory;
  protocolVersion: string;
  measurementKind: "garment" | "body";
  verificationStatus: VerificationStatus;
  sourceId: string;
  identityMatch: ProductIdentityMatch;
  values: readonly MeasurementValue[];
}>;

export type WardrobeItem = Readonly<{
  id: string;
  ownerId: string;
  input: Readonly<
    | { kind: "name"; brand: string; productName: string }
    | { kind: "url"; url: string }
  >;
  purchasedSizeLabel: string;
  identityMatch?: ProductIdentityMatch;
}>;

export type Catalog = Readonly<{
  brands: readonly Brand[];
  products: readonly Product[];
  variants: readonly ProductVariant[];
  sizes: readonly ProductSize[];
  sellers: readonly Seller[];
  sources: readonly ProductSource[];
  // Supply these records from a trusted catalog. Search and user payloads must not populate this collection.
  trustedIdentityRecords?: readonly CatalogIdentityRecord[];
}>;
