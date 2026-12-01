export type SqlArg = string | number | null;
export type SqlStatement = { sql: string; args?: SqlArg[] };
export type Env = {
  MASTER_DB_URL: string;
  MASTER_DB_TOKEN: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REDIRECT_URI?: string;
  GOOGLE_OAUTH_ENABLED?: string;
};

type TursoValue = { type: string; value?: string | number | null };
type TursoResult = {
  type: string;
  error?: { message?: string };
  response?: {
    result?: {
      cols?: Array<{ name: string }>;
      rows?: TursoValue[][];
      affected_row_count?: number;
    };
  };
};
type TursoPayload = { results?: TursoResult[] };
export type Row = Record<string, string | number | null>;

function encodeValue(value: SqlArg): TursoValue {
  if (value === null) return { type: "null" };
  if (typeof value === "number") {
    return Number.isSafeInteger(value)
      ? { type: "integer", value: String(value) }
      : { type: "float", value: String(value) };
  }
  return { type: "text", value };
}

function decodeValue(value: TursoValue): string | number | null {
  if (value.type === "null") return null;
  if (value.type === "integer") return Number(value.value);
  if (value.type === "float") return Number(value.value);
  return value.value === undefined ? null : value.value;
}

function decodeRows(result: TursoResult | undefined): Row[] {
  const rows = result?.response?.result?.rows;
  const columns = result?.response?.result?.cols;
  if (!rows || !columns) return [];
  return rows.map((row) =>
    Object.fromEntries(
      columns.map((column, index) => [column.name, decodeValue(row[index])])
    )
  );
}

async function pipeline(
  env: Env,
  requests: Array<{ type: string; stmt?: { sql: string; args?: TursoValue[] } }>
): Promise<TursoResult[]> {
  const databaseUrl = env.MASTER_DB_URL.replace(/^libsql:\/\//i, "https://");
  const url = `${databaseUrl.replace(/\/+$/, "")}/v2/pipeline`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.MASTER_DB_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      requests: [
        { type: "execute", stmt: { sql: "PRAGMA foreign_keys = ON" } },
        ...requests,
        { type: "close" }
      ]
    })
  });

  if (!response.ok) throw new Error("Master database request failed");
  const payload = (await response.json()) as TursoPayload;
  const results = payload.results ?? [];
  const failure = results.find((result) => result.type === "error");
  if (failure) {
    throw new Error(failure.error?.message ?? "Master database query failed");
  }
  return results;
}

export async function query(
  env: Env,
  statement: SqlStatement
): Promise<Row[]> {
  const results = await pipeline(env, [
    {
      type: "execute",
      stmt: {
        sql: statement.sql,
        args: (statement.args ?? []).map(encodeValue)
      }
    }
  ]);
  return decodeRows(results[1]);
}

export async function queryOne(
  env: Env,
  statement: SqlStatement
): Promise<Row | undefined> {
  return (await query(env, statement))[0];
}

export async function transaction(
  env: Env,
  statements: SqlStatement[]
): Promise<void> {
  const requests = [
    { type: "execute", stmt: { sql: "BEGIN" } },
    ...statements.map((statement) => ({
      type: "execute",
      stmt: {
        sql: statement.sql,
        args: (statement.args ?? []).map(encodeValue)
      }
    })),
    { type: "execute", stmt: { sql: "COMMIT" } }
  ];
  await pipeline(env, requests);
}
