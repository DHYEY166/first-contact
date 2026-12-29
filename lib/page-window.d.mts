export interface PageWindow {
  text: string;
  start: number;
  end: number;
  total: number;
  nextOffset: number | null;
}
export function pageWindow(text: string, offset: number, size: number): PageWindow;
export function partNote(w: PageWindow): string;
