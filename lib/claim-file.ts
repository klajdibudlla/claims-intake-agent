import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { BlobNotFoundError, BlobPreconditionFailedError, get, put } from "@vercel/blob";

const PATHNAME = "fnol/claims.json";
const LOCAL_FILE = process.env.CLAIMS_STORE_PATH || "/tmp/fnol-claims.json";

export type PersistedClaims = { claims: unknown[]; seq: number };

export type ClaimFileSnapshot = { file: PersistedClaims | null; etag: string | null; degraded: boolean };

/** Eval-only stand-in for the private blob. Production never sets this. */
export type ClaimFileIo = {
  read: () => Promise<ClaimFileSnapshot>;
  write: (file: PersistedClaims, etag: string | null, degraded: boolean) => Promise<string | null>;
};

let testIo: ClaimFileIo | null = null;

export function setClaimFileIoForTests(next: ClaimFileIo | null) {
  testIo = next;
}

export class ClaimConflict extends Error {
  constructor() {
    super("claim store conflict");
    this.name = "ClaimConflict";
  }
}

/** Blob when the project token is set. Evals and an explicit file mode stay on this instance. */
export function claimStoreMode(): "blob" | "file" {
  if (process.env.EVAL_FORCE_DETERMINISTIC === "true") return "file";
  const forced = process.env.CLAIMS_STORE?.trim();
  if (forced === "file" || forced === "memory") return "file";
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim()) return "blob";
  return "file";
}

function parsePersisted(text: string): PersistedClaims | null {
  try {
    const parsed = JSON.parse(text) as { claims?: unknown; seq?: unknown };
    if (!parsed || !Array.isArray(parsed.claims) || typeof parsed.seq !== "number") return null;
    return { claims: parsed.claims, seq: parsed.seq };
  } catch {
    return null;
  }
}

function readLocal(): PersistedClaims | null {
  try {
    return parsePersisted(readFileSync(LOCAL_FILE, "utf8"));
  } catch {
    return null;
  }
}

function writeLocal(file: PersistedClaims) {
  try {
    mkdirSync("/tmp", { recursive: true });
    writeFileSync(LOCAL_FILE, JSON.stringify(file));
  } catch {
    // The in-memory copy on this instance still serves the desk.
  }
}

function safeError(error: unknown): string {
  if (!(error instanceof Error)) return "error";
  if (error.message.length > 160 || /token|bearer|authorization/i.test(error.message)) return error.name || "error";
  return error.message;
}

export async function readPersisted(): Promise<ClaimFileSnapshot> {
  if (testIo) return testIo.read();
  if (claimStoreMode() === "file") return { file: readLocal(), etag: null, degraded: false };
  try {
    const result = await get(PATHNAME, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return { file: null, etag: null, degraded: false };
    const text = await new Response(result.stream).text();
    const file = parsePersisted(text);
    if (!file) {
      console.error("Claim blob JSON was not a claim file.");
      return { file: readLocal(), etag: result.blob.etag, degraded: true };
    }
    return { file, etag: result.blob.etag, degraded: false };
  } catch (error) {
    if (error instanceof BlobNotFoundError) return { file: null, etag: null, degraded: false };
    console.error(`Claim blob read failed: ${safeError(error)}`);
    return { file: readLocal(), etag: null, degraded: true };
  }
}

/** Returns the new etag. A degraded read never overwrites the shared blob. */
export async function writePersisted(file: PersistedClaims, etag: string | null, degraded: boolean): Promise<string | null> {
  if (testIo) return testIo.write(file, etag, degraded);
  if (claimStoreMode() === "file" || degraded) {
    writeLocal(file);
    return null;
  }
  try {
    const result = await put(PATHNAME, JSON.stringify(file), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 60,
      ...(etag ? { ifMatch: etag } : {}),
    });
    writeLocal(file);
    return result.etag;
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) throw new ClaimConflict();
    console.error(`Claim blob write failed: ${safeError(error)}`);
    writeLocal(file);
    return null;
  }
}
