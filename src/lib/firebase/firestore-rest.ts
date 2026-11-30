/**
 * Minimal Firestore client over the REST API, shaped like the subset of the
 * firebase-admin Firestore API this app uses (doc/collection refs, get, set
 * with merge, update with dotted paths, delete, add, equality-style where +
 * limit queries, batches, transactions). firebase-admin's Firestore needs
 * gRPC, which Cloudflare Workers can't run and whose bundle alone exceeds
 * the free plan's size limit.
 */
import "server-only";
import { getServiceAccount, getServiceAccountToken } from "./service-account";

type Data = Record<string, unknown>;
/** Same as firebase-admin's DocumentData, so callers can cast snapshots to app types. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DocumentData = { [field: string]: any };
type FsValue = Record<string, unknown>;
type FsDocument = { name: string; fields?: Record<string, FsValue> };
type Write = Record<string, unknown>;
type SetOptions = { merge?: boolean };
type WhereOp = "==" | "!=" | "<" | "<=" | ">" | ">=" | "array-contains" | "array-contains-any" | "in" | "not-in";

const OPS: Record<WhereOp, string> = {
  "==": "EQUAL",
  "!=": "NOT_EQUAL",
  "<": "LESS_THAN",
  "<=": "LESS_THAN_OR_EQUAL",
  ">": "GREATER_THAN",
  ">=": "GREATER_THAN_OR_EQUAL",
  "array-contains": "ARRAY_CONTAINS",
  "array-contains-any": "ARRAY_CONTAINS_ANY",
  in: "IN",
  "not-in": "NOT_IN",
};

export class FirestoreError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

/** Mirrors firebase-admin's Timestamp for values written by the client SDK. */
export class Timestamp {
  constructor(readonly seconds: number, readonly nanoseconds: number) {}
  static fromIso(iso: string): Timestamp {
    const ms = Date.parse(iso);
    const frac = iso.match(/\.(\d+)Z$/)?.[1] ?? "0";
    return new Timestamp(Math.floor(ms / 1000), Number(frac.padEnd(9, "0").slice(0, 9)));
  }
  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }
  toDate(): Date {
    return new Date(this.toMillis());
  }
}

function isPlainObject(v: unknown): v is Data {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof Timestamp);
}

function encodeValue(v: unknown): FsValue {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") {
    return Number.isSafeInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === "string") return { stringValue: v };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (v instanceof Timestamp) return { timestampValue: v.toDate().toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (isPlainObject(v)) return { mapValue: { fields: encodeFields(v) } };
  throw new Error(`Unsupported Firestore value: ${String(v)}`);
}

/** Undefined properties are dropped (firebase-admin would throw instead). */
function encodeFields(data: Data): Record<string, FsValue> {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(data)) if (v !== undefined) fields[k] = encodeValue(v);
  return fields;
}

function decodeValue(v: FsValue): unknown {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return Timestamp.fromIso(v.timestampValue as string);
  if ("arrayValue" in v) return ((v.arrayValue as { values?: FsValue[] }).values ?? []).map(decodeValue);
  if ("mapValue" in v) return decodeFields((v.mapValue as { fields?: Record<string, FsValue> }).fields);
  if ("referenceValue" in v) return v.referenceValue;
  if ("geoPointValue" in v) return v.geoPointValue;
  if ("bytesValue" in v) return v.bytesValue;
  return null;
}

function decodeFields(fields: Record<string, FsValue> | undefined): Data {
  const out: Data = {};
  for (const [k, v] of Object.entries(fields ?? {})) out[k] = decodeValue(v);
  return out;
}

function encodeSegment(s: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s) ? s : "`" + s.replace(/\\/g, "\\\\").replace(/`/g, "\\`") + "`";
}

function fieldPath(segments: string[]): string {
  return segments.map(encodeSegment).join(".");
}

/** Leaf paths of a merge-set payload: nested plain objects merge, not replace. */
function leafPaths(data: Data, prefix: string[] = []): string[] {
  const paths: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    const path = [...prefix, k];
    if (isPlainObject(v) && Object.keys(v).length > 0) paths.push(...leafPaths(v, path));
    else paths.push(fieldPath(path));
  }
  return paths;
}

/** update() takes dotted keys ("a.b") that address nested fields. */
function expandDotted(data: Data): { fields: Record<string, FsValue>; mask: string[] } {
  const nested: Data = {};
  const mask: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    const segments = key.split(".");
    mask.push(fieldPath(segments));
    let node = nested;
    for (const seg of segments.slice(0, -1)) {
      if (!isPlainObject(node[seg])) node[seg] = {};
      node = node[seg] as Data;
    }
    node[segments[segments.length - 1]] = value;
  }
  return { fields: encodeFields(nested), mask };
}

function autoId(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export class Firestore {
  private readonly root: string;
  private readonly base: string;

  constructor(projectId: string) {
    this.root = `projects/${projectId}/databases/(default)/documents`;
    this.base = `https://firestore.googleapis.com/v1/${this.root}`;
  }

  /** @internal */
  async request<T>(method: string, url: string, body?: unknown): Promise<T | null> {
    const res = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${await getServiceAccountToken()}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 404 && method === "GET") return null;
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
    if (!res.ok) {
      throw new FirestoreError(`Firestore ${method} failed: ${json.error?.message ?? res.status}`, res.status, json.error?.status);
    }
    return json as T;
  }

  /** @internal */
  docName(path: string): string {
    return `${this.root}/${path}`;
  }

  /** @internal */
  url(suffix = ""): string {
    return `${this.base}${suffix}`;
  }

  doc(path: string): DocumentReference {
    return new DocumentReference(this, path);
  }

  collection(path: string): CollectionReference {
    return new CollectionReference(this, path);
  }

  batch(): WriteBatch {
    return new WriteBatch(this);
  }

  /** @internal */
  async commit(writes: Write[], transaction?: string): Promise<void> {
    if (writes.length === 0 && !transaction) return;
    await this.request("POST", this.url(":commit"), { writes, ...(transaction ? { transaction } : {}) });
  }

  /** @internal */
  async getDoc(ref: DocumentReference, transaction?: string): Promise<DocumentSnapshot> {
    if (!transaction) {
      const doc = await this.request<FsDocument>("GET", this.url(`/${ref.path}`));
      return new DocumentSnapshot(ref, doc ? decodeFields(doc.fields) : undefined);
    }
    // Transactional reads go through batchGet (as the official SDKs do) -
    // a plain GET with ?transaction= hangs on the emulator.
    const rows = await this.request<Array<{ found?: FsDocument }>>("POST", this.url(":batchGet"), {
      documents: [this.docName(ref.path)],
      transaction,
    });
    const found = rows?.find((r) => r.found)?.found;
    return new DocumentSnapshot(ref, found ? decodeFields(found.fields) : undefined);
  }

  async runTransaction<T>(fn: (tx: Transaction) => Promise<T>, maxAttempts = 5): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const begun = await this.request<{ transaction: string }>("POST", this.url(":beginTransaction"), {});
      const tx = new Transaction(this, begun!.transaction);
      try {
        const result = await fn(tx);
        await this.commit(tx.writes, tx.id);
        return result;
      } catch (err) {
        await this.request("POST", this.url(":rollback"), { transaction: tx.id }).catch(() => {});
        const aborted = err instanceof FirestoreError && (err.status === 409 || err.code === "ABORTED");
        if (!aborted || attempt >= maxAttempts) throw err;
      }
    }
  }
}

function setWrite(db: Firestore, ref: DocumentReference, data: Data, options?: SetOptions): Write {
  const write: Write = { update: { name: db.docName(ref.path), fields: encodeFields(data) } };
  if (options?.merge) write.updateMask = { fieldPaths: leafPaths(data) };
  return write;
}

function updateWrite(db: Firestore, ref: DocumentReference, data: Data): Write {
  const { fields, mask } = expandDotted(data);
  return {
    update: { name: db.docName(ref.path), fields },
    updateMask: { fieldPaths: mask },
    currentDocument: { exists: true },
  };
}

export class DocumentReference {
  readonly id: string;
  constructor(private readonly db: Firestore, readonly path: string) {
    this.id = path.split("/").pop()!;
  }
  get(): Promise<DocumentSnapshot> {
    return this.db.getDoc(this);
  }
  async set(data: Data, options?: SetOptions): Promise<void> {
    await this.db.commit([setWrite(this.db, this, data, options)]);
  }
  async update(data: Data): Promise<void> {
    await this.db.commit([updateWrite(this.db, this, data)]);
  }
  async delete(): Promise<void> {
    await this.db.commit([{ delete: this.db.docName(this.path) }]);
  }
}

export class DocumentSnapshot {
  readonly id: string;
  readonly exists: boolean;
  constructor(readonly ref: DocumentReference, private readonly fields: Data | undefined) {
    this.id = ref.id;
    this.exists = fields !== undefined;
  }
  data(): DocumentData | undefined {
    return this.fields;
  }
}

export class QuerySnapshot {
  constructor(readonly docs: DocumentSnapshot[]) {}
  get size(): number {
    return this.docs.length;
  }
  get empty(): boolean {
    return this.docs.length === 0;
  }
}

export class Query {
  constructor(
    protected readonly db: Firestore,
    readonly path: string,
    private readonly filters: Array<{ field: string; op: WhereOp; value: unknown }> = [],
    private readonly max?: number
  ) {}

  where(field: string, op: WhereOp, value: unknown): Query {
    return new Query(this.db, this.path, [...this.filters, { field, op, value }], this.max);
  }

  limit(n: number): Query {
    return new Query(this.db, this.path, this.filters, n);
  }

  async get(): Promise<QuerySnapshot> {
    const segments = this.path.split("/");
    const collectionId = segments.pop()!;
    const parent = segments.join("/");
    const fieldFilters = this.filters.map((f) => ({
      fieldFilter: { field: { fieldPath: fieldPath(f.field.split(".")) }, op: OPS[f.op], value: encodeValue(f.value) },
    }));
    const structuredQuery: Record<string, unknown> = { from: [{ collectionId }] };
    if (fieldFilters.length === 1) structuredQuery.where = fieldFilters[0];
    if (fieldFilters.length > 1) structuredQuery.where = { compositeFilter: { op: "AND", filters: fieldFilters } };
    if (this.max !== undefined) structuredQuery.limit = this.max;

    const rows = await this.db.request<Array<{ document?: FsDocument }>>(
      "POST",
      this.db.url(`${parent ? `/${parent}` : ""}:runQuery`),
      { structuredQuery }
    );
    const docs = (rows ?? [])
      .filter((r) => r.document)
      .map((r) => {
        const docPath = r.document!.name.slice(this.db.docName("").length);
        return new DocumentSnapshot(new DocumentReference(this.db, docPath), decodeFields(r.document!.fields));
      });
    return new QuerySnapshot(docs);
  }
}

export class CollectionReference extends Query {
  get id(): string {
    return this.path.split("/").pop()!;
  }
  doc(id: string = autoId()): DocumentReference {
    return new DocumentReference(this.db, `${this.path}/${id}`);
  }
  async add(data: Data): Promise<DocumentReference> {
    const ref = this.doc();
    await this.db.commit([{ ...setWrite(this.db, ref, data), currentDocument: { exists: false } }]);
    return ref;
  }
}

export class WriteBatch {
  private readonly writes: Write[] = [];
  constructor(private readonly db: Firestore) {}
  set(ref: DocumentReference, data: Data, options?: SetOptions): this {
    this.writes.push(setWrite(this.db, ref, data, options));
    return this;
  }
  update(ref: DocumentReference, data: Data): this {
    this.writes.push(updateWrite(this.db, ref, data));
    return this;
  }
  delete(ref: DocumentReference): this {
    this.writes.push({ delete: this.db.docName(ref.path) });
    return this;
  }
  /** Firestore caps a commit at 500 writes; split larger batches. */
  async commit(): Promise<void> {
    for (let i = 0; i < this.writes.length; i += 500) {
      await this.db.commit(this.writes.slice(i, i + 500));
    }
  }
}

export class Transaction {
  readonly writes: Write[] = [];
  constructor(private readonly db: Firestore, readonly id: string) {}
  get(ref: DocumentReference): Promise<DocumentSnapshot> {
    return this.db.getDoc(ref, this.id);
  }
  set(ref: DocumentReference, data: Data, options?: SetOptions): this {
    this.writes.push(setWrite(this.db, ref, data, options));
    return this;
  }
  update(ref: DocumentReference, data: Data): this {
    this.writes.push(updateWrite(this.db, ref, data));
    return this;
  }
  delete(ref: DocumentReference): this {
    this.writes.push({ delete: this.db.docName(ref.path) });
    return this;
  }
}

let instance: Firestore | undefined;
export function createFirestore(): Firestore {
  instance ??= new Firestore(getServiceAccount().projectId);
  return instance;
}
