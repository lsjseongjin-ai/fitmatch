import "server-only";
import { Pool } from "pg";
import { validateRecommendationDatabaseUrl } from "./recommendation-db-config";
import { recommendationSql, type RecommendationReader } from "./recommendation-service";

let pool: Pool | undefined;
function getPool(): Pool {
  if (pool) return pool;
  // Disabled by default. Never read NEXT_PUBLIC_* or a user-provided URL.
  const connectionString = validateRecommendationDatabaseUrl(process.env.FITMATCH_RECOMMENDATION_DATABASE_URL);
  if (!connectionString) throw new Error("Recommendation database not configured");
  pool = new Pool({
    connectionString, max: 4, connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 10000, statement_timeout: 4000, query_timeout: 5000,
    application_name: "fitmatch-recommendations",
  });
  // Avoid leaking connection strings or SQL diagnostics into public output.
  pool.on("error", () => {});
  return pool;
}

async function approvedQuery(sql:string,variantId:string|null) {
  const client = await getPool().connect();
  let discard = false;
  try {
    await client.query("begin read only");
    await client.query("set local role fitmatch_recommendation_reader");
    const { rows } = await client.query(sql, [variantId]);
    await client.query("commit");
    return rows;
  } catch {
    // Destroy a connection with a failed/unknown transaction state.
    discard = true;
    throw new Error("Recommendation database unavailable");
  } finally {
    client.release(discard);
  }
}

export const readRecommendationRows:RecommendationReader=variantId=>approvedQuery(recommendationSql,variantId);
export async function readProductImage(variantId:string):Promise<unknown>{
  const rows=await approvedQuery("select * from fitmatch.read_product_image($1::uuid)",variantId);
  return rows.length===1?rows[0].png_bytes:null;
}
