// Strong-password rules used on sign-up only. Sign-in never applies them.
export const PASSWORD_RULES = [
  { id: "length", label: "At least 8 characters", test: (p) => p.length >= 8 },
  { id: "upper", label: "One uppercase letter", test: (p) => /[A-Z]/.test(p) },
  { id: "lower", label: "One lowercase letter", test: (p) => /[a-z]/.test(p) },
  { id: "number", label: "One number", test: (p) => /[0-9]/.test(p) },
  { id: "symbol", label: "One special character", test: (p) => /[^A-Za-z0-9\s]/.test(p) },
];

/** Returns each rule with a `passed` flag. */
export function checkPassword(password) {
  const p = typeof password === "string" ? password : "";
  return PASSWORD_RULES.map(({ id, label, test }) => ({ id, label, passed: test(p) }));
}

/** Returns the ids of rules the password fails. Empty means valid. */
export function passwordProblems(password) {
  return checkPassword(password).filter((r) => !r.passed).map((r) => r.id);
}

export function isStrongPassword(password) {
  return passwordProblems(password).length === 0;
}
