import {
  query,
  queryOne,
  transaction,
  type Env,
  type SqlStatement
} from "./db";

const SESSION_COOKIE = "__Host-lycra_session";
const GOOGLE_STATE_COOKIE = "__Host-lycra_google_state";
const GOOGLE_PENDING_COOKIE = "__Host-lycra_google_pending";
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const GOOGLE_PENDING_SECONDS = 60 * 10;
const PBKDF2_ITERATIONS = 310_000;

export function isGoogleOAuthEnabled(
  env: Pick<Env, "GOOGLE_OAUTH_ENABLED">
): boolean {
  return env.GOOGLE_OAUTH_ENABLED === "true";
}

type UserRecord = {
  id: string;
  user_id: string;
  shop_id: string;
  email: string | null;
  google_subject: string | null;
  password_hash: string | null;
  shop_name: string;
  owner_name: string;
};

type GoogleClaims = {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  aud: string;
  iss: string;
  exp: number;
  nonce: string;
};

function randomToken(bytes = 32): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return base64Url(data);
}

function base64Url(data: Uint8Array): string {
  let binary = "";
  data.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function toArrayBuffer(value: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(value.byteLength);
  copy.set(value);
  return copy.buffer;
}

async function digest(value: string): Promise<string> {
  return base64Url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
    )
  );
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${base64Url(salt)}$${base64Url(
    new Uint8Array(bits)
  )}`;
}

async function verifyPassword(
  password: string,
  stored: string | null
): Promise<boolean> {
  if (!stored) return false;
  const [algorithm, iterationsText, saltText, expectedText] = stored.split("$");
  const iterations = Number(iterationsText);
  if (
    algorithm !== "pbkdf2_sha256" ||
    !Number.isInteger(iterations) ||
    iterations < 100_000 ||
    iterations > 1_000_000 ||
    !saltText ||
    !expectedText
  ) {
    return false;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: toArrayBuffer(fromBase64Url(saltText)),
      iterations
    },
    key,
    256
  );
  const actual = fromBase64Url(base64Url(new Uint8Array(bits)));
  const expected = fromBase64Url(expectedText);
  if (actual.length !== expected.length) return false;
  let difference = 0;
  actual.forEach((byte, index) => (difference |= byte ^ expected[index]));
  return difference === 0;
}

function cookieValue(request: Request, name: string): string | undefined {
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const [key, ...valueParts] = part.trim().split("=");
    if (key === name) return valueParts.join("=");
  }
  return undefined;
}

function setCookie(
  headers: Headers,
  name: string,
  value: string,
  maxAge: number
): void {
  headers.append(
    "Set-Cookie",
    `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
  );
}

function publicUser(user: UserRecord) {
  return {
    userId: user.user_id,
    shopName: user.shop_name,
    ownerName: user.owner_name
  };
}

function makeUserId(): string {
  return `LYC-${crypto.randomUUID().toUpperCase()}`;
}

async function findUserByEmail(
  env: Env,
  email: string
): Promise<UserRecord | undefined> {
  return (await queryOne(env, {
    sql: `SELECT u.id, u.user_id, u.shop_id, u.email, u.google_subject,
                 u.password_hash, s.name AS shop_name, s.owner_name
          FROM users u JOIN shops s ON s.id = u.shop_id
          WHERE u.email = ?`,
    args: [email]
  })) as UserRecord | undefined;
}

async function startSession(
  env: Env,
  userPk: string
): Promise<{ token: string; tokenHash: string; expiresAt: number }> {
  const token = randomToken();
  const tokenHash = await digest(token);
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + SESSION_SECONDS;
  await query(env, {
    sql: "INSERT INTO auth_sessions (token_hash, user_pk, expires_at, created_at) VALUES (?, ?, ?, ?)",
    args: [tokenHash, userPk, expiresAt, now]
  });
  return { token, tokenHash, expiresAt };
}

export async function currentUser(
  env: Env,
  request: Request
): Promise<UserRecord | undefined> {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return undefined;
  const tokenHash = await digest(token);
  return (await queryOne(env, {
    sql: `SELECT u.id, u.user_id, u.shop_id, u.email, u.google_subject,
                 u.password_hash, s.name AS shop_name, s.owner_name
          FROM auth_sessions a
          JOIN users u ON u.id = a.user_pk
          JOIN shops s ON s.id = u.shop_id
          WHERE a.token_hash = ? AND a.expires_at > ?`,
    args: [tokenHash, Math.floor(Date.now() / 1000)]
  })) as UserRecord | undefined;
}

export async function login(
  env: Env,
  userId: string,
  password: string
): Promise<{ user: UserRecord; token: string } | undefined> {
  const user = (await queryOne(env, {
    sql: `SELECT u.id, u.user_id, u.shop_id, u.email, u.google_subject,
                 u.password_hash, s.name AS shop_name, s.owner_name
          FROM users u JOIN shops s ON s.id = u.shop_id
          WHERE u.user_id = ?`,
    args: [userId]
  })) as UserRecord | undefined;

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return undefined;
  }
  const session = await startSession(env, user.id);
  return { user, token: session.token };
}

export async function register(
  env: Env,
  request: Request,
  input: { shopName: string; ownerName: string; phone: string; password?: string }
): Promise<{ user: UserRecord; token: string } | undefined> {
  const pendingToken = isGoogleOAuthEnabled(env)
    ? cookieValue(request, GOOGLE_PENDING_COOKIE)
    : undefined;
  let pending:
    | { email: string; google_subject: string; owner_name: string }
    | undefined;

  if (pendingToken) {
    pending = (await queryOne(env, {
      sql: `SELECT email, google_subject, owner_name
            FROM google_pending_signups
            WHERE token_hash = ? AND expires_at > ?`,
      args: [await digest(pendingToken), Math.floor(Date.now() / 1000)]
    })) as typeof pending;
    if (!pending) return undefined;
  } else if (!input.password) {
    return undefined;
  }

  const userPk = crypto.randomUUID();
  const shopId = crypto.randomUUID();
  const userId = makeUserId();
  const now = Math.floor(Date.now() / 1000);
  const passwordHash = input.password
    ? await hashPassword(input.password)
    : null;
  const sessionToken = randomToken();
  const sessionHash = await digest(sessionToken);

  const statements: SqlStatement[] = [
    {
      sql: "INSERT INTO shops (id, name, owner_name, whatsapp_phone, created_at) VALUES (?, ?, ?, ?, ?)",
      args: [shopId, input.shopName, input.ownerName, input.phone, now]
    },
    {
      sql: `INSERT INTO users
            (id, user_id, shop_id, email, google_subject, password_hash, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)`,
      args: [
        userPk,
        userId,
        shopId,
        pending?.email ?? null,
        pending?.google_subject ?? null,
        passwordHash,
        now
      ]
    },
    {
      sql: "INSERT INTO auth_sessions (token_hash, user_pk, expires_at, created_at) VALUES (?, ?, ?, ?)",
      args: [sessionHash, userPk, now + SESSION_SECONDS, now]
    }
  ];

  if (pendingToken) {
    statements.push({
      sql: "DELETE FROM google_pending_signups WHERE token_hash = ?",
      args: [await digest(pendingToken)]
    });
  }

  await transaction(env, statements);
  const user: UserRecord = {
    id: userPk,
    user_id: userId,
    shop_id: shopId,
    email: pending?.email ?? null,
    google_subject: pending?.google_subject ?? null,
    password_hash: passwordHash,
    shop_name: input.shopName,
    owner_name: input.ownerName
  };
  return { user, token: sessionToken };
}

export async function logout(
  env: Env,
  request: Request
): Promise<void> {
  const token = cookieValue(request, SESSION_COOKIE);
  if (token) {
    await query(env, {
      sql: "DELETE FROM auth_sessions WHERE token_hash = ?",
      args: [await digest(token)]
    });
  }
}

export function userResponse(user: UserRecord) {
  return publicUser(user);
}

function googleRedirectUri(env: Env, requestUrl: string): string {
  return (
    env.GOOGLE_REDIRECT_URI ??
    new URL("/api/auth/google/callback", requestUrl).toString()
  );
}

export async function googleStart(
  env: Env,
  headers: Headers,
  requestUrl: string
): Promise<string> {
  if (!isGoogleOAuthEnabled(env) || !env.GOOGLE_CLIENT_ID) {
    throw new Error("Google sign-in is not configured");
  }
  const redirectUri = googleRedirectUri(env, requestUrl);
  const state = randomToken(24);
  const nonce = randomToken(24);
  setCookie(headers, GOOGLE_STATE_COOKIE, `${state}.${nonce}`, 600);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    prompt: "select_account"
  }).toString();
  return url.toString();
}

function parseJwt(token: string): {
  header: { kid?: string; alg?: string };
  claims: GoogleClaims;
  signedData: string;
  signature: Uint8Array;
} {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid Google identity token");
  const header = JSON.parse(
    new TextDecoder().decode(fromBase64Url(parts[0]))
  ) as { kid?: string; alg?: string };
  const claims = JSON.parse(
    new TextDecoder().decode(fromBase64Url(parts[1]))
  ) as GoogleClaims;
  return {
    header,
    claims,
    signedData: `${parts[0]}.${parts[1]}`,
    signature: fromBase64Url(parts[2])
  };
}

async function verifyGoogleToken(
  token: string,
  expectedNonce: string,
  env: Env
): Promise<GoogleClaims> {
  const parsed = parseJwt(token);
  if (parsed.header.alg !== "RS256" || !parsed.header.kid) {
    throw new Error("Invalid Google identity token");
  }

  const keysResponse = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!keysResponse.ok) throw new Error("Google signing keys unavailable");
  const keys = (await keysResponse.json()) as {
    keys: Array<JsonWebKey & { kid?: string }>;
  };
  const jwk = keys.keys.find((key) => key.kid === parsed.header.kid);
  if (!jwk) throw new Error("Google signing key not found");
  const publicKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  const signatureValid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    toArrayBuffer(parsed.signature),
    new TextEncoder().encode(parsed.signedData)
  );
  const claims = parsed.claims;
  if (
    !signatureValid ||
    claims.aud !== env.GOOGLE_CLIENT_ID ||
    (claims.iss !== "accounts.google.com" &&
      claims.iss !== "https://accounts.google.com") ||
    claims.exp <= Math.floor(Date.now() / 1000) ||
    claims.nonce !== expectedNonce ||
    claims.email_verified !== true ||
    !claims.email ||
    !claims.sub
  ) {
    throw new Error("Google identity verification failed");
  }
  return claims;
}

export async function googleCallback(
  env: Env,
  request: Request
): Promise<{ redirect: string; cookies: string[] }> {
  const requestUrl = new URL(request.url);
  const state = requestUrl.searchParams.get("state");
  const code = requestUrl.searchParams.get("code");
  const stateCookie = cookieValue(request, GOOGLE_STATE_COOKIE);
  const cookies = [
    `${GOOGLE_STATE_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
  ];
  if (!isGoogleOAuthEnabled(env)) {
    throw new Error("Google sign-in is disabled");
  }
  if (!state || !code || !stateCookie) throw new Error("Google sign-in expired");
  const [expectedState, nonce] = stateCookie.split(".");
  if (!expectedState || !nonce || expectedState !== state) {
    throw new Error("Google sign-in state mismatch");
  }
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new Error("Google sign-in is not configured");
  }
  const redirectUri = googleRedirectUri(env, request.url);

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: "authorization_code"
    })
  });
  if (!tokenResponse.ok) throw new Error("Google sign-in token exchange failed");
  const tokenBody = (await tokenResponse.json()) as { id_token?: string };
  if (!tokenBody.id_token) throw new Error("Google identity token missing");
  const claims = await verifyGoogleToken(tokenBody.id_token, nonce, env);
  const existingUser = await findUserByEmail(env, claims.email.toLowerCase());
  if (existingUser) {
    const session = await startSession(env, existingUser.id);
    cookies.push(
      `${SESSION_COOKIE}=${session.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`
    );
    return { redirect: "/?google=success", cookies };
  }

  const pendingToken = randomToken();
  const now = Math.floor(Date.now() / 1000);
  await query(env, {
    sql: `INSERT INTO google_pending_signups
          (token_hash, email, google_subject, owner_name, expires_at)
          VALUES (?, ?, ?, ?, ?)`,
    args: [
      await digest(pendingToken),
      claims.email.toLowerCase(),
      claims.sub,
      claims.name?.slice(0, 100) ?? "",
      now + GOOGLE_PENDING_SECONDS
    ]
  });
  cookies.push(
    `${GOOGLE_PENDING_COOKIE}=${pendingToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${GOOGLE_PENDING_SECONDS}`
  );
  return { redirect: "/?googleSignup=1", cookies };
}

export async function googlePending(
  env: Env,
  request: Request
): Promise<{ email: string; ownerName: string } | undefined> {
  if (!isGoogleOAuthEnabled(env)) return undefined;
  const token = cookieValue(request, GOOGLE_PENDING_COOKIE);
  if (!token) return undefined;
  const pending = await queryOne(env, {
    sql: `SELECT email, owner_name
          FROM google_pending_signups
          WHERE token_hash = ? AND expires_at > ?`,
    args: [await digest(token), Math.floor(Date.now() / 1000)]
  });
  if (!pending) return undefined;
  return {
    email: String(pending.email),
    ownerName: String(pending.owner_name ?? "")
  };
}

