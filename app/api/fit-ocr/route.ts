import { execFile } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

export const runtime = "nodejs";
const execute = promisify(execFile);
const maxBytes = 5 * 1024 * 1024;
let running = false;
const fail = (message: string, status: number) => Response.json({ error: message }, { status });

export async function POST(request: Request) {
  // Native OCR is deliberately a local development feature, not an internet-facing API.
  const host = request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  if (process.env.NODE_ENV !== "development" || process.env.FITMATCH_LOCAL_OCR !== "1" || process.platform !== "darwin" || !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) || origin !== `http://${host}`) return fail("로컬 macOS OCR 개발 모드에서만 사용할 수 있습니다.", 403);
  if (running) return fail("이미지를 분석 중입니다. 잠시 후 다시 시도해 주세요.", 429);
  const mime = request.headers.get("content-type");
  if (mime !== "image/png" && mime !== "image/jpeg") return fail("PNG 또는 JPG 이미지만 지원합니다.", 415);
  const declared = Number(request.headers.get("content-length"));
  if (declared > maxBytes) return fail("이미지는 5MB 이하여야 합니다.", 413);
  running = true;
  let directory: string | undefined;
  try {
    const reader = request.body?.getReader();
    if (!reader) return fail("이미지를 선택해 주세요.", 400);
    const chunks: Uint8Array[] = []; let bytes = 0;
    while (true) { const {value,done} = await reader.read(); if(done)break; bytes += value.byteLength; if(bytes>maxBytes){await reader.cancel();return fail("이미지는 5MB 이하여야 합니다.",413);} chunks.push(value); }
    const buffer = Buffer.concat(chunks);
    const png = buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    const jpg = buffer[0]===255 && buffer[1]===216 && buffer[2]===255;
    if ((mime === "image/png" && !png) || (mime === "image/jpeg" && !jpg)) return fail("이미지 형식이 올바르지 않습니다.", 400);
    directory = await mkdtemp(join(tmpdir(), "fitmatch-ocr-"));
    const file = join(directory, png ? "input.png" : "input.jpg");
    await writeFile(file, buffer, { flag: "wx" });
    const { stdout } = await execute(join(process.cwd(), "node_modules/.cache/fitmatch/fit-ocr"), [file], { timeout: 25000, maxBuffer: 500000 });
    return Response.json({ tokens: JSON.parse(stdout) });
  } catch {
    return fail("이미지를 분석하지 못했습니다. OCR 설치 상태나 선명한 이미지를 확인해 주세요.", 422);
  } finally { try { if(directory)await rm(directory,{recursive:true,force:true}); } finally { running=false; } }
}
