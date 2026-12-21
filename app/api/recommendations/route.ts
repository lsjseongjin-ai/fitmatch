import { readRecommendationRows } from "@/lib/database/recommendation-db-server";
import { handleRecommendationRequest } from "@/lib/database/recommendation-service";

export async function POST(request: Request) {
  return handleRecommendationRequest(request, readRecommendationRows);
}
