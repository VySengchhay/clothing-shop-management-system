/**
 * Where to send the user after login. Only paths on our own frontend are allowed
 * ("/checkout", "/admin/orders?x=1"), never another site ("//evil.com", "https://evil.com").
 */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || value.length > 300) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  // Control characters (e.g. a newline) could split headers: refuse them.
  // oxlint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(value)) return '/';
  return value;
}
