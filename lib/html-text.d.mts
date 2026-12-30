export function decodeEntityBody(body: string): string | null;
export const ENTITY_RE: RegExp;
export function decodeEntities(text: string): string;
export function removeLineNumberElements(html: string): string;
export function dropUnfinishedScript(html: string): string;
export function stripHtml(raw: string, opts?: { truncated?: boolean }): string;
