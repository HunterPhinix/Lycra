export type RegistrationInput = {
  shopName: string;
  ownerName: string;
  phone: string;
  password?: string;
};

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, min: number, max: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized.length >= min && normalized.length <= max ? normalized : null;
}

export function isBangladeshPhone(value: string): boolean {
  return /^01[3-9]\d{8}$/.test(value);
}

export function validateRegistration(
  input: unknown,
  googleSignup: boolean
): ValidationResult<RegistrationInput> {
  if (!isRecord(input)) {
    return { ok: false, message: "তথ্যগুলো ঠিকভাবে পূরণ করুন।" };
  }

  const shopName = text(input.shopName, 2, 100);
  const ownerName = text(input.ownerName, 2, 100);
  const phone = text(input.phone, 11, 11);

  if (!shopName || !ownerName || !phone || !isBangladeshPhone(phone)) {
    return { ok: false, message: "দোকান, মালিকের নাম ও সঠিক WhatsApp নম্বর দিন।" };
  }

  if (googleSignup) {
    return { ok: true, value: { shopName, ownerName, phone } };
  }

  const password = input.password;
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 128
  ) {
    return {
      ok: false,
      message: "পাসওয়ার্ড কমপক্ষে ১২ অক্ষরের হতে হবে।"
    };
  }

  return { ok: true, value: { shopName, ownerName, phone, password } };
}

export function validateLogin(input: unknown): ValidationResult<{
  userId: string;
  password: string;
}> {
  if (!isRecord(input)) {
    return { ok: false, message: "ইউজার আইডি ও পাসওয়ার্ড দিন।" };
  }

  const userId = text(input.userId, 8, 64);
  if (!userId || typeof input.password !== "string" || input.password.length > 128) {
    return { ok: false, message: "ইউজার আইডি ও পাসওয়ার্ড দিন।" };
  }

  return { ok: true, value: { userId, password: input.password } };
}
