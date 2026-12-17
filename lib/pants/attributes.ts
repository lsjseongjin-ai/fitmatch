// These describe a listing. Neither the wearer's gender nor a size conversion
// can be inferred from them.
export const audiences = { women: "여성", men: "남성", unisex: "공용" } as const;
export const pantsTypes = { denim: "데님", slacks: "슬랙스", cotton: "코튼", chino: "치노", cargo: "카고" } as const;

export type Audience = keyof typeof audiences;
export type PantsType = keyof typeof pantsTypes;

export type PantsAttributes = {
  audience?: Audience;
  pantsType?: PantsType;
  sizeLabel?: string;
};

export function hasValidAttributes(value: Record<string, unknown>): boolean {
  const { audience, pantsType, sizeLabel } = value;
  return (audience === undefined || (typeof audience === "string" && Object.hasOwn(audiences, audience))) &&
    (pantsType === undefined || (typeof pantsType === "string" && Object.hasOwn(pantsTypes, pantsType))) &&
    (sizeLabel === undefined || (typeof sizeLabel === "string" && sizeLabel.trim().length > 0));
}

export function describePants(product: PantsAttributes): string {
  return [
    product.audience ? audiences[product.audience] : "대상 미분류",
    product.pantsType ? pantsTypes[product.pantsType] : "종류 미분류",
  ].join(" · ");
}
