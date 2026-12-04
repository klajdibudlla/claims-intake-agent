import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { BlobNotFoundError, BlobPreconditionFailedError, get, head, put } from "@vercel/blob";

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

function etagMatches(header: string | null | undefined, expected: string): boolean {
  if (!header) return false;
  return bareEtag(header) === bareEtag(expected);
}

/** Drop our copy only when the etag we sent was the one the store rejected. */
function noteRejectedEtag(sent: string | null) {
  if (!remembered) return;
  if (!sent || bareEtag(remembered.etag) === bareEtag(sent)) remembered = null;
}

/**
 * Same order the Blob SDK uses: OIDC when the store id is set, then the
 * read-write token. The value is only placed on the request header.
 */
function blobReadBearers(): string[] {
  const bearers: string[] = [];
  const oidc = process.env.VERCEL_OIDC_TOKEN?.trim();
  const store = process.env.BLOB_STORE_ID?.trim();
  const token = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (oidc && store) bearers.push(oidc);
  if (token && !bearers.includes(token)) bearers.push(token);
  return bearers;
}

function bustedBlobUrl(blobUrl: string, attempt: number): string {
  const url = new URL(blobUrl);
  url.searchParams.set("cache", "0");
  url.searchParams.set("_", `${Date.now()}-${attempt}`);
  return url.toString();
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
 * `fresh` skips that copy and checks head(). Blob reads then fetch a
 * cache-busted URL with cache: "no-store". The stable `?cache=0` URL can
 * itself be cached for a minute, so every retry must use a new URL.
 */
export async function readPersisted(options?: ClaimReadOptions): Promise<ClaimFileSnapshot> {
  if (!options?.fresh && remembered) {
    return { file: structuredClone(remembered.file), etag: remembered.etag, degraded: false };
  }
  if (testIo) return testIo.read(options);
  if (claimStoreMode() === "file") return { file: readLocal(), etag: null, degraded: false };
  return readBlobUncached();
}

function readBody(text: string, headerEtag: string | null | undefined, etag: string): PersistedClaims | null {
  if (!etagMatches(headerEtag, etag)) return null;
  const file = parsePersisted(text);
  if (!file) console.error("Claim blob JSON was not a claim file.");
  return file;
}

async function bodyFromFetch(url: string, etag: string, bearer: string): Promise<PersistedClaims | null> {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${bearer}`,
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
    });
  } catch (error) {
    console.error(`Claim blob read failed: ${safeError(error)}`);
    return null;
  }
  if (!response.ok) {
    console.error(`Claim blob read failed: HTTP ${response.status}`);
    return null;
  }
  return readBody(await response.text(), response.headers.get("etag"), etag);
}

async function bodyFromSdk(url: string, etag: string): Promise<PersistedClaims | null> {
  try {
    const result = await get(url, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const text = await new Response(result.stream).text();
    return readBody(text, result.blob.etag || result.headers.get("etag"), etag);
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    console.error(`Claim blob read failed: ${safeError(error)}`);
    return null;
  }
}

async function fetchUncachedBody(blobUrl: string, etag: string): Promise<PersistedClaims | null> {
  const bearers = blobReadBearers();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const url = bustedBlobUrl(blobUrl, attempt);
    for (const bearer of bearers) {
      const fetched = await bodyFromFetch(url, etag, bearer);
      if (fetched) return fetched;
    }
    const viaSdk = await bodyFromSdk(url, etag);
    if (viaSdk) return viaSdk;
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
      if (error instanceof ClaimConflict) noteRejectedEtag(etag);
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
      // The API rejects a max-age under 60 seconds. Reads bypass that CDN entry.
      cacheControlMaxAge: 60,
      ...(etag ? { ifMatch: etag } : {}),
    });
    writeLocal(file);
    rememberWrite(file, result.etag);
    return result.etag;
  } catch (error) {
    if (error instanceof BlobPreconditionFailedError) {
      noteRejectedEtag(etag);
      throw new ClaimConflict();
    }
    console.error(`Claim blob write failed: ${safeError(error)}`);
    writeLocal(file);
    return null;
  }
}
