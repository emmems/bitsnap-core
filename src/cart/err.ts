export type ErrTypes = "internal" | "badInput" | "notFound";

export type Err = {
  ERR: true;
  error: unknown;
  type?: ErrTypes;
  data?: unknown;
};

export function isErr(x: unknown): x is Err {
  return typeof x === "object" && x != null && "ERR" in x;
}

export function Err(message: string, type?: ErrTypes, data?: unknown): Err {
  return { ERR: true, error: message, type, data };
}

export async function tryFail<T>(
  f: (() => Promise<T>) | (() => T),
): Promise<T | Err> {
  try {
    return await f();
  } catch (e) {
    return { ERR: true, error: e };
  }
}

export function assertOk<T>(x: T | Err): asserts x is T {
  if (isErr(x)) {
    throw new Error(String(x.error));
  }
}
