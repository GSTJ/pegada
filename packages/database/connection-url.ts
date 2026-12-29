/**
 * How long a new connection may take before Prisma gives up on it. The
 * database sleeps when nobody uses it, and Prisma's own 5 seconds sometimes ran
 * out while it was still waking up.
 */
export const CONNECT_TIMEOUT_SECONDS = 15;

/**
 * How long a query waits for a connection from the pool. It has to be longer
 * than the connect timeout: at Prisma's default of 10 the query gives up first,
 * on a connection that was about to open.
 */
export const POOL_TIMEOUT_SECONDS = 20;

const withDefault = (url: string, name: string, value: number) => {
  if (new RegExp(`[?&]${name}=`).test(url)) return url;

  return `${url}${url.includes("?") ? "&" : "?"}${name}=${value}`;
};

/**
 * Adds both timeouts to the connection string, and leaves alone any the
 * environment already sets. Appends text instead of going through `URL`, which
 * throws on passwords Prisma accepts and would take the whole API down at boot.
 */
export const withConnectionTimeouts = (url: string | undefined) => {
  if (!url) return undefined;

  return withDefault(
    withDefault(url, "connect_timeout", CONNECT_TIMEOUT_SECONDS),
    "pool_timeout",
    POOL_TIMEOUT_SECONDS,
  );
};
