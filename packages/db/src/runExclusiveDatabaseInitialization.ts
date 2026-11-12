interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode: "exclusive" },
    callback: () => Promise<T> | T,
  ): Promise<T>;
}

interface NavigatorWithLocks {
  locks?: LockManagerLike;
}

function getLocks(): LockManagerLike | undefined {
  if (typeof globalThis.navigator !== "object") {
    return undefined;
  }

  return (globalThis.navigator as NavigatorWithLocks).locks;
}

export function runExclusiveDatabaseInitialization<T>(
  databaseName: string,
  callback: (lockHeld: boolean) => Promise<T>,
): Promise<T> {
  const locks = getLocks();

  if (!locks) {
    return callback(false);
  }

  return locks.request(
    `m2c2kit:${databaseName}:initialization`,
    { mode: "exclusive" },
    () => callback(true),
  );
}
