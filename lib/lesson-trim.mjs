/**
 * Trims a lesson to at most maxChars by cutting at the last full line that fits.
 * A lesson with no line break inside the limit is cut hard at maxChars.
 * @param {string} lesson
 * @param {number} maxChars
 * @returns {string}
 */
export function trimLesson(lesson, maxChars) {
  const text = lesson.trim();
  if (text.length <= maxChars) return text;
  // A newline at index <= maxChars means the line before it is at most maxChars long.
  const cut = text.lastIndexOf("\n", maxChars);
  return (cut > 0 ? text.slice(0, cut) : text.slice(0, maxChars)).trimEnd();
}
