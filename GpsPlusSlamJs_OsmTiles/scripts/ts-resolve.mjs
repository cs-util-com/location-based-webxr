/**
 * Lets Node run this package's TypeScript as it is: the sources import each
 * other without a file extension (the Worker's bundler resolves that), and
 * Node alone does not.
 *
 * @see ts-resolve.mjs.md
 */

import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    const bare = /^\.\.?\//.test(specifier) && !/\.[a-z]+$/.test(specifier);
    const fromTypeScript = context.parentURL?.endsWith(".ts") ?? false;
    return nextResolve(
      bare && fromTypeScript ? `${specifier}.ts` : specifier,
      context,
    );
  },
});
