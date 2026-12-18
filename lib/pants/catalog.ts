import type { Product } from "../product-storage";
import type { Audience, PantsType } from "./attributes";

// Handwritten fixtures. Each row is a garment measurement in cm, never a
// conversion from a body size or an inference from the target audience.
type SizeRow = readonly [
  label: string, waist: number, hip: number, thigh: number, rise: number, hem: number, length: number,
];

type Sample = {
  id: number;
  brand: string;
  name: string;
  audience: Audience;
  pantsType: PantsType;
  price: number;
  rows: readonly SizeRow[];
};

const lab = "FITMATCH LAB";
const samples: readonly Sample[] = [
  { id: 1, brand: lab, name: "Relaxed Straight Denim", audience: "men", pantsType: "denim", price: 59000,
    rows: [["28",36,48,30,29,22,101], ["30",38,50,31,30,22.5,103], ["32",40,52,32,31,23,104], ["34",42,54,33,32,23.5,105]] },
  { id: 2, brand: lab, name: "Vintage Wide Denim", audience: "unisex", pantsType: "denim", price: 69000,
    rows: [["XS",33,46,30,28,22,98], ["S",35,48,31,28.5,22.5,100], ["M",38,51,32.5,29,23,103], ["L",41,54,34,30,24,105]] },
  { id: 3, brand: lab, name: "Classic Straight Pants", audience: "unisex", pantsType: "cotton", price: 49000,
    rows: [["XS",33,45,28,29,20,97], ["S",36,48,29.5,30,21,100], ["M",39,51,31,32,22,102], ["L",42,54,32.5,33,23,104]] },
  { id: 4, brand: lab, name: "Wide Chino Pants", audience: "men", pantsType: "chino", price: 79000,
    rows: [["28",36,50,32,30,23,100], ["30",38,52,33,31,24,102], ["32",40,54,34,32,24.5,104], ["34",42,56,35,33,25,106]] },
  { id: 5, brand: lab, name: "Minimal Slacks", audience: "men", pantsType: "slacks", price: 65000,
    rows: [["S",36,49,31,27,20,99], ["M",38,51,32,28,20.5,101], ["L",40,53,33,29,21,103], ["XL",42,55,34,30,21.5,105]] },
  { id: 6, brand: lab, name: "Loose Fit Cargo", audience: "men", pantsType: "cargo", price: 85000,
    rows: [["S",37,53,34,31,23.5,102], ["M",39,55,35,32,24,104], ["L",41,57,36,33,24.5,106], ["XL",43,59,37,34,25,108]] },
  { id: 7, brand: lab, name: "Basic Straight Denim", audience: "women", pantsType: "denim", price: 55000,
    rows: [["25",32,43,27,27,20,96], ["27",35,46,29,29,21,99], ["29",38,49,30.5,30,22,101], ["31",41,52,32,31,23,103]] },
  { id: 8, brand: lab, name: "Slim Straight Pants", audience: "women", pantsType: "cotton", price: 45000,
    rows: [["XS",32,44,27,27,19,96], ["S",34,46,29,28,20,98], ["M",36,48,31,29,21,99], ["L",38,50,33,30,22,101]] },
  { id: 9, brand: lab, name: "Heavy Wide Denim", audience: "men", pantsType: "denim", price: 89000,
    rows: [["28",36,51,32,30,24,103], ["30",38,53,33,31,24.5,105], ["32",40,55,34,32,25,107], ["34",42,57,35,33,25.5,109]] },
  { id: 10, brand: lab, name: "Semi Wide Trousers", audience: "unisex", pantsType: "slacks", price: 72000,
    rows: [["XS",33,44,27.5,27,21,97], ["S",36,47,29,28,22,100], ["M",39,50,30.5,29,23,102], ["L",42,53,32,30,24,104]] },
  { id: 11, brand: "루프웨어", name: "투턱 와이드 슬랙스", audience: "women", pantsType: "slacks", price: 54000,
    rows: [["XS",32,45,28,28,21,97], ["S",34.5,47,29,29,21.5,100], ["M",37,49,30,30,22,102], ["L",39.5,51,31,31,22.5,104]] },
  { id: 12, brand: "루프웨어", name: "라이트 카고 팬츠", audience: "women", pantsType: "cargo", price: 63000,
    rows: [["S",33,47,30,28,23,97], ["M",35.5,49,31,29,23.5,99], ["L",38,51,32,30,24,102]] },
  { id: 13, brand: "루프웨어", name: "유틸리티 카고 팬츠", audience: "unisex", pantsType: "cargo", price: 68000,
    rows: [["XS",33,48,29,28,21,97], ["S",35,50,30,29,22,99], ["M",38,52,32,31,23,102], ["L",40,54,33,32,24,105]] },
  { id: 14, brand: "루프웨어", name: "미드라이즈 데님", audience: "women", pantsType: "denim", price: 49000,
    rows: [["25",32,44,27,25,20,95], ["26",34,46,28,26,20.5,97], ["27",35,47,29,27,21,99], ["28",36.5,49,30,28,21.5,101]] },
  { id: 15, brand: "루프웨어", name: "원턱 치노 팬츠", audience: "men", pantsType: "chino", price: 59000,
    rows: [["S",36,49,30,29,21,100], ["M",38,51,31,30,22,102], ["L",40,52.5,32.5,31,22.5,104], ["XL",42,55,34,32,23,105]] },
  { id: 16, brand: "루프웨어", name: "데일리 팬츠", audience: "unisex", pantsType: "slacks", price: 56000,
    rows: [["28",35,47,29,28.5,21,99], ["30",38,50,31,30,22,102], ["32",40.5,53,32,31.5,22.5,104]] },
  { id: 17, brand: lab, name: "Tapered Cotton Pants", audience: "men", pantsType: "cotton", price: 53000,
    rows: [["30",38,51,31,29,19,101], ["32",40,53,32,30,20,103], ["34",42,55,33,31,21,105]] },
  { id: 18, brand: "루프웨어", name: "크롭 치노 팬츠", audience: "women", pantsType: "chino", price: 52000,
    rows: [["S",33,46,28,28,19,94], ["M",35,48,29,29,20,96], ["L",37,50,30,30,21,98]] },
  { id: 19, brand: lab, name: "Relaxed Chino Pants", audience: "unisex", pantsType: "chino", price: 62000,
    rows: [["S",35,48,30,29,21,99], ["M",38,51,32,30,22,102], ["L",41,54,34,31,23,105]] },
];

export type PantsOption = Product & {
  origin: "sample" | "local" | "seller";
  sellerDataKind?: "demo" | "seller_provided";
  modelKey: string;
  optionKey: string;
};

export const sampleModels = samples.map(({ rows, ...model }) => {
  // Keep the original MY FIT selection IDs for the navy 데일리 팬츠.
  const modelKey = model.id === 16 ? "demo-pants-navy" : "sample-pants-" + model.id;
  const options = rows.map(([sizeLabel, waist, hip, thigh, rise, hem, length]) => ({
    ...model, origin: "sample" as const, modelKey, sizeLabel,
    optionKey: modelKey + "-" + sizeLabel.toLowerCase(),
    measurements: { waist, hip, thigh, rise, hem, length },
  }));
  return { ...model, modelKey, options };
});

export const sampleOptions = sampleModels.flatMap((model) => model.options);

export function localOptions(products: readonly Product[]): PantsOption[] {
  // Only sizes saved in the same record share a model. Legacy IDs can repeat.
  return products.flatMap(({ additionalSizes = [], ...product }, index) => {
    const modelKey = "local-" + product.id + "-" + index;
    const primary = { ...product, origin: "local" as const, modelKey, optionKey: modelKey };
    return [
      primary,
      ...additionalSizes.map(({ sizeLabel, measurements }, sizeIndex) => ({
        ...primary,
        sizeLabel,
        measurements,
        optionKey: modelKey + "-size-" + (sizeIndex + 1),
      })),
    ];
  });
}

export { sellerModels, sellerOptions } from "./seller-catalog";
