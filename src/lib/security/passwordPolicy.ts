export interface PasswordPolicyStatus {
  hasMinLength: boolean;
  hasLowercase: boolean;
  hasUppercase: boolean;
  hasNumber: boolean;
  hasSymbol: boolean;
  isValid: boolean;
  firstError: string | null;
}

const SYMBOL_REGEX = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/;

/**
 * Matches live Supabase Auth complexity rules configured on the project:
 * - Minimum 8 characters
 * - Lowercase letter (a-z)
 * - Uppercase letter (A-Z)
 * - Number (0-9)
 * - Special character (!@#$%^&*...)
 */
export function evaluatePasswordPolicy(password: string): PasswordPolicyStatus {
  const hasMinLength = password.length >= 8;
  const hasLowercase = /[a-z]/.test(password);
  const hasUppercase = /[A-Z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSymbol = SYMBOL_REGEX.test(password);

  let firstError: string | null = null;
  if (!hasMinLength) {
    firstError = "Password must be at least 8 characters long.";
  } else if (!hasLowercase || !hasUppercase) {
    firstError = "Password must include both uppercase and lowercase letters.";
  } else if (!hasNumber) {
    firstError = "Password must include at least one number.";
  } else if (!hasSymbol) {
    firstError = "Password must include at least one special symbol (e.g. !@#$%).";
  }

  return {
    hasMinLength,
    hasLowercase,
    hasUppercase,
    hasNumber,
    hasSymbol,
    isValid:
      hasMinLength && hasLowercase && hasUppercase && hasNumber && hasSymbol,
    firstError,
  };
}
