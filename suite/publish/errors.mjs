// Histeon Publish 1.55.2, packages/core/src/errors.ts, GPL-3.0-or-later.
// Adattato per Histeon SEO in JavaScript il 30 dicembre 2026. Vedi PROVENIENZA.md.
export class HistosPublishError extends Error {
  constructor(message, code, exitCode = 1) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
    this.name = "HistosPublishError";
  }
  code;
  exitCode;
}
export function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw new HistosPublishError("Operazione annullata.", "cancelled", 6);
  }
}
