export class Uuid {
  // https://stackoverflow.com/a/8809472
  static generate(): string {
    /**
     * Generates a UUID using the native Web Crypto API.
     * We use a try/catch block for progressive enhancement. While modern
     * environments support crypto natively, crypto.randomUUID is restricted
     * to "Secure Contexts". It will be unavailable if the application is
     * ever served over unencrypted HTTP (non-localhost).
     * Note: If this fails in automated CI/CD test containers, ensure the
     * test environment supports/mocks the global crypto object.
     */
    try {
      return crypto.randomUUID();
    } catch {
      let randomValue: () => number;
      try {
        randomValue = () => crypto.getRandomValues(new Uint8Array(1))[0];
      } catch {
        throw new Error(
          "Uuid.generate(): crypto module not available to generate UUID",
        );
      }

      /**
       * attribution: https://stackoverflow.com/a/2117523
       * license: https://creativecommons.org/licenses/by-sa/4.0/
       * modifications: to work with TypeScript
       */
      return ((1e7).toString() + -1e3 + -4e3 + -8e3 + -1e11).replace(
        /[018]/g,
        (c) =>
          (Number(c) ^ (randomValue() & (15 >> (Number(c) / 4)))).toString(16),
      );
    }
  }
}
