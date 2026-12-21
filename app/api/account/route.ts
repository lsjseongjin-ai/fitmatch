import "server-only";
import { accountConfig, handleAccountRequest } from "../../../lib/database/account-pilot";
export async function POST(request:Request) {
  return handleAccountRequest(request,accountConfig(process.env));
}
