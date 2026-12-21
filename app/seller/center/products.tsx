import type { DraftProduct } from "../../../lib/database/seller-draft";
import { productMeasurementKeys } from "../../../lib/product-storage";
import { measurementLabels } from "./manual";
export default function Products({products}:{products:readonly DraftProduct[]}){
  return <ul className="divide-y divide-gray-200">{products.map(p=><li key={p.product_id} className="space-y-2 py-3">
    <p className="font-semibold break-words">{p.brand} · {p.name}</p>
    <p className="text-xs text-gray-600 break-all">{p.product_id}{p.product_url?" · "+p.product_url:""}</p>
    <div className="max-w-full overflow-x-auto"><table className="w-full whitespace-nowrap text-right text-xs">
      <caption className="sr-only">{p.name} 사이즈별 가격과 실측</caption>
      <thead><tr className="border-b"><th className="p-2 text-left">사이즈</th><th className="p-2">가격 (원)</th>{productMeasurementKeys.map(k=><th key={k} className="p-2">{measurementLabels[k]} (cm)</th>)}</tr></thead>
      <tbody>{p.sizes.map(s=><tr className="border-b border-gray-100" key={s.size_label}><th scope="row" className="p-2 text-left">{s.size_label}</th><td className="p-2">{s.price_krw.toLocaleString("ko-KR")}</td>{productMeasurementKeys.map(k=><td key={k} className="p-2">{s.measurements[k]}</td>)}</tr>)}</tbody>
    </table></div>
  </li>)}</ul>;
}
