// This accepts only an operator-controlled PostgreSQL URL. Production connections
// require full certificate/hostname verification; cleartext is loopback-only.
export function validateRecommendationDatabaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname ||
        !url.username || !url.password || url.pathname.length < 2 || url.hash ||
        [...url.searchParams.keys()].some(key => key !== "sslmode") ||
        url.searchParams.getAll("sslmode").length > 1) return null;
    const sslmode = url.searchParams.get("sslmode");
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (sslmode !== "verify-full" && !(local && sslmode === "disable")) return null;
    return raw;
  } catch {
    return null;
  }
}
