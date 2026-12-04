import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { BlobNotFoundError, BlobPreconditionFailedError, head, put } from "@vercel/blob";

const PATHNAME = "fnol/claims.json";
const LOCAL_FILE = process.env.CLAIMS_STORE_PATH || "/tmp/fnol-claims.json";

export type PersistedClaims = { claims: unknown[]; seq: number };

export type ClaimFileSnapshot = { file: PersistedClaims | null; etag: string | null; degraded: boolean };

export type ClaimReadOptions = { fresh?: boolean };

/** Eval-only stand-in for the private blob. Production never sets this. */
export type ClaimFileIo = {
  read: (options?: ClaimReadOptions) => Promise<ClaimFileSnapshot>;
  write: (file: PersistedClaims, etag: string | null, degraded: boolean) => Promise<string | null>;
};

let testIo: ClaimFileIo | null = null;

/** Last etag this instance wrote. The blob CDN can serve an older body and etag after put(). */
let remembered: { file: PersistedClaims; etag: string } | null = null;

export function setClaimFileIoForTests(next: ClaimFileIo | null) {
  testIo = next;
  remembered = null;
}

function rememberWrite(file: PersistedClaims, etag: string | null) {
  if (!etag) return;
  remembered = { file: structuredClone(file), etag };
}

function bareEtag(value: string): string {
  return value.trim().replace(/^W\//i, "").replaceAll('"', "");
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

/**
 * A normal read prefers the body and etag from this instance's last put().
 * `fresh` skips that copy. Blob reads use head() for the current etag, then a
 * cache-busted fetch, because the CDN can return the previous version.
 */
export async function readPersisted(options?: ClaimReadOptions): Promise<ClaimFileSnapshot> {
  if (!options?.fresh && remembered) {
    return { file: structuredClone(remembered.file), etag: remembered.etag, degraded: false };
  }
  if (testIo) return testIo.read(options);
  if (claimStoreMode() === "file") return { file: readLocal(), etag: null, degraded: false };
  return readBlobUncached();
}

async function fetchUncachedBody(blobUrl: string, etag: string): Promise<PersistedClaims | null> {
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (!token) return null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const url = new URL(blobUrl);
    url.searchParams.set("cache", "0");
    url.searchParams.set("_", `${Date.now()}-${attempt}`);
    let response: Response;
    try {
      response = await fetch(url, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (error) {
      console.error(`Claim blob read failed: ${safeError(error)}`);
      return null;
    }
    if (response.status === 404) return null;
    if (!response.ok) {
      console.error(`Claim blob read failed: HTTP ${response.status}`);
      return null;
    }
    const headerEtag = response.headers.get("etag") ?? "";
    const text = await response.text();
    if (headerEtag && bareEtag(headerEtag) !== bareEtag(etag)) continue;
    const file = parsePersisted(text);
    if (!file) {
      console.error("Claim blob JSON was not a claim file.");
      return null;
    }
    return file;
  }
  return null;
}

async function readBlobUncached(): Promise<ClaimFileSnapshot> {
  try {
    const meta = await head(PATHNAME);
    if (remembered && bareEtag(remembered.etag) === bareEtag(meta.etag)) {
      return { file: structuredClone(remembered.file), etag: meta.etag, degraded: false };
    }
    const file = await fetchUncachedBody(meta.url, meta.etag);
    if (!file) {
      console.error("Claim blob read stayed stale after cache-busting.");
      throw new ClaimConflict();
    }
    remembered = { file: structuredClone(file), etag: meta.etag };
    return { file, etag: meta.etag, degraded: false };
  } catch (error) {
    if (error instanceof ClaimConflict) throw error;
    if (error instanceof BlobNotFoundError) {
      remembered = null;
      return { file: null, etag: null, degraded: false };
    }
    console.error(`Claim blob read failed: ${safeError(error)}`);
    if (remembered) return { file: structuredClone(remembered.file), etag: remembered.etag, degraded: false };
    return { file: readLocal(), etag: null, degraded: true };
  }
}

/** Returns the new etag. A degraded read never overwrites the shared blob. */
export async function writePersisted(file: PersistedClaims, etag: string | null, degraded: boolean): Promise<string | null> {
  if (testIo) {
    try {
      const next = await testIo.write(file, etag, degraded);
      rememberWrite(file, next);
      return next;
    } catch (error) {
      if (error instanceof ClaimConflict) remembered = null;
      throw error;
    }
  }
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
    rememberWrite(file, result.etag);
    return result.etag;
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) {
      remembered = null;
      throw new ClaimConflict();
    }
    console.error(`Claim blob write failed: ${safeError(error)}`);
    writeLocal(file);
    return null;
  }
}
