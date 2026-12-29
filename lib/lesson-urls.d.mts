export function isLocalHost(hostname: string): boolean;
export function isLocalUrl(u: string): boolean;
export function unknownUrls(lesson: string, allowedUrls: Set<string>, docText?: string): string[];
export function stripUrls(lesson: string, urls: string[]): string;
