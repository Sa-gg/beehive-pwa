/**
 * Wraps a local service call so errors look like axios errors for UI code that
 * reads `err.response?.data?.error` or `err.response?.data?.message`.
 */
export async function callLocal<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err: any) {
    const message = err instanceof Error ? err.message : String(err ?? 'Unknown error');
    const e: any = err instanceof Error ? err : new Error(message);
    if (!e.response) {
      e.response = { data: { error: message, message } };
    }
    throw e;
  }
}
