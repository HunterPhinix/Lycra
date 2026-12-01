import { Hono } from "hono";
import {
  currentUser,
  googleCallback,
  isGoogleOAuthEnabled,
  googlePending,
  googleStart,
  login,
  logout,
  register,
  userResponse
} from "./auth";
import type { Env } from "./db";
import { validateLogin, validateRegistration } from "./validation";

type Bindings = Env & {
  ASSETS: { fetch(request: Request): Promise<Response> };
};

const app = new Hono<{ Bindings: Bindings }>();

app.use("*", async (context, next) => {
  await next();
  context.header("X-Content-Type-Options", "nosniff");
  context.header("Referrer-Policy", "strict-origin-when-cross-origin");
  context.header("X-Frame-Options", "DENY");
  context.header(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'"
  );
});

app.onError((error, context) => {
  console.error("Request failed", error);
  return context.json(
    { message: "সার্ভারে সমস্যা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।" },
    500
  );
});

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return origin === new URL(request.url).origin;
}

app.post("/api/auth/register", async (context) => {
  if (!sameOrigin(context.req.raw)) {
    return context.json({ message: "অনুরোধটি গ্রহণ করা যায়নি।" }, 403);
  }
  let body: unknown;
  try {
    body = await context.req.json();
  } catch {
    return context.json({ message: "তথ্যগুলো ঠিকভাবে পূরণ করুন।" }, 400);
  }
  const googleSignup = Boolean(
    isGoogleOAuthEnabled(context.env) &&
      await googlePending(context.env, context.req.raw)
  );
  const validation = validateRegistration(body, googleSignup);
  if (!validation.ok) {
    return context.json({ message: validation.message }, 400);
  }

  const result = await register(
    context.env,
    context.req.raw,
    validation.value
  );
  if (!result) {
    context.header(
      "Set-Cookie",
      "__Host-lycra_google_pending=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
    );
    return context.json(
      { message: "Google নিবন্ধনের সময় শেষ হয়েছে। আবার Google দিয়ে শুরু করুন।" },
      400
    );
  }

  return context.json({
    user: userResponse(result.user),
    message: "নিবন্ধন সফল হয়েছে।"
  }, 200, {
    "Set-Cookie": [
      `__Host-lycra_session=${result.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`,
      "__Host-lycra_google_pending=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
    ]
  });
});

app.post("/api/auth/login", async (context) => {
  if (!sameOrigin(context.req.raw)) {
    return context.json({ message: "অনুরোধটি গ্রহণ করা যায়নি।" }, 403);
  }
  let body: unknown;
  try {
    body = await context.req.json();
  } catch {
    return context.json({ message: "ইউজার আইডি ও পাসওয়ার্ড দিন।" }, 400);
  }
  const validation = validateLogin(body);
  if (!validation.ok) {
    return context.json({ message: validation.message }, 400);
  }
  const result = await login(
    context.env,
    validation.value.userId,
    validation.value.password
  );
  if (!result) {
    return context.json(
      { message: "ইউজার আইডি বা পাসওয়ার্ড সঠিক নয়।" },
      401
    );
  }
  return context.json({
    user: userResponse(result.user),
    message: "লগইন সফল হয়েছে।"
  }, 200, {
    "Set-Cookie": `__Host-lycra_session=${result.token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`
  });
});

app.get("/api/auth/me", async (context) => {
  const user = await currentUser(context.env, context.req.raw);
  if (!user) return context.json({ message: "লগইন করুন।" }, 401);
  return context.json({ user: userResponse(user) });
});

app.post("/api/auth/logout", async (context) => {
  if (!sameOrigin(context.req.raw)) {
    return context.json({ message: "অনুরোধটি গ্রহণ করা যায়নি।" }, 403);
  }
  await logout(context.env, context.req.raw);
  context.header(
    "Set-Cookie",
    "__Host-lycra_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
  );
  return context.json({ message: "লগআউট হয়েছে।" });
});

app.get("/api/auth/google/start", async (context) => {
  if (!isGoogleOAuthEnabled(context.env)) return context.notFound();
  try {
    const headers = new Headers();
    const redirect = await googleStart(
      context.env,
      headers,
      context.req.url
    );
    headers.set("Location", redirect);
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("Google sign-in could not start", error);
    return context.redirect("/?error=google");
  }
});

app.get("/api/auth/google/callback", async (context) => {
  if (!isGoogleOAuthEnabled(context.env)) return context.notFound();
  try {
    const result = await googleCallback(
        context.env,
        context.req.raw
      );
      const headers = new Headers({
        Location: new URL(result.redirect, context.req.url).toString()
      });
    result.cookies.forEach((cookie) => headers.append("Set-Cookie", cookie));
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("Google sign-in failed", error);
    context.header(
      "Set-Cookie",
      "__Host-lycra_google_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
    );
    return context.redirect("/?error=google");
  }
});

app.get("/api/auth/google/pending", async (context) => {
  if (!isGoogleOAuthEnabled(context.env)) return context.notFound();
  const pending = await googlePending(context.env, context.req.raw);
  if (!pending) {
    return context.json({ message: "Google নিবন্ধনের সময় শেষ হয়েছে।" }, 401);
  }
  return context.json({ pending });
});

app.get("/api/auth/google/enabled", (context) =>
  context.json({ enabled: isGoogleOAuthEnabled(context.env) })
);

app.get("*", (context) => context.env.ASSETS.fetch(context.req.raw));

export default app;
