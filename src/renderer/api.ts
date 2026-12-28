export function call<T = unknown>(method: string, args?: unknown) { return window.eucaly.call<T>(method, args); }
export const memory = (bytes = 0) => bytes > 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`;
export const shortPath = (root: string) => root.replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~');
