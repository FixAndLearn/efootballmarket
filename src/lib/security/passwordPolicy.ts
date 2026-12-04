export interface PasswordPolicyStatus {
  hasMinLength: boolean;
  hasLowercase: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  notCommonOrLeaked: boolean;
  isValid: boolean;
  firstError: string | null;
}

const SYMBOL_REGEX = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/;

// High-frequency breached / weak patterns even when users add "1!" suffixes
const COMMON_WEAK_PASSWORDS = new Set([
  "password1!",
  "password123!",
  "password@1",
  "p@ssword1",
  "p@ssw0rd",
  "admin123!",
  "admin@123",
  "welcome1!",
  "welcome@1",
  "qwerty123!",
  "qwerty@123",
  "efootball1!",
  "efootball123!",
  "kenya123!",
  "nairobi123!",
  "12345678a!",
  "abcd1234!",
  "letmein1!",
  "changeme1!",
  "iloveyou1!",
]);

function isCommonOrPredictablePassword(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(lower)) return true;
  if (/(.)\1{3,}/.test(password)) return true;
  const alnumOnly = lower.replace(/[^a-z0-9]/g, "");
  if (
    alnumOnly === "password1" ||
    alnumOnly === "password123" ||
    alnumOnly === "qwerty123" ||
    alnumOnly === "admin123" ||
    alnumOnly === "12345678" ||
    alnumOnly === "123456789"
  ) {
    return true;
  }
  return false;
}

/**
 * Matches live Supabase Auth complexity rules configured on the project:
 * - Minimum 8 characters
 * - Lowercase letter (a-z)
 * - Uppercase letter (A-Z)
 * - Number (0-9)
 * - Special character (!@#$%^&*...)
 * - Rejects known high-frequency weak/breached patterns and repeated runs
 */
export function evaluatePasswordPolicy(password: string): PasswordPolicyStatus {
  const hasMinLength = password.length >= 8;
  const hasLowercase = /[a-z]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = SYMBOL_REGEX.test(password);
  const notCommonOrLeaked = !isCommonOrPredictablePassword(password);

  let firstError: string | null = null;
  if (!hasMinLength) {
    firstError = "Password must be at least 8 characters long.";
  } else if (!hasLowercase || !hasUppercase) {
    firstError = "Password must include both uppercase and lowercase letters.";
  } else if (!hasNumber) {
    firstError = "Password must include at least one number.";
  } else if (!hasSymbol) {
    firstError = "Password must include at least one special symbol (e.g. !@#$%).";
  } else if (!notCommonOrLeaked) {
    firstError =
      "This password uses a common or frequently leaked pattern. Choose a stronger, unique password.";
  }

  return {
    hasMinLength,
    hasLowercase,
    hasUppercase,
    hasNumber,
    hasSymbol,
    notCommonOrLeaked,
    isValid:
      hasMinLength &&
      hasLowercase &&
      hasUppercase &&
      hasNumber &&
      hasSymbol &&
      notCommonOrLeaked,
    firstError,
  };
}
