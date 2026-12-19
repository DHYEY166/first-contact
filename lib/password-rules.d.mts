export type PasswordRuleResult = { id: string; label: string; passed: boolean };
export const PASSWORD_RULES: { id: string; label: string; test: (p: string) => boolean }[];
export function checkPassword(password: string): PasswordRuleResult[];
export function passwordProblems(password: string): string[];
export function isStrongPassword(password: string): boolean;
