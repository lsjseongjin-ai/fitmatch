import { registerHooks } from "node:module";
import { extname } from "node:path";

const libraryDirectory = new URL("../lib/", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const isRelative = specifier.startsWith("./") || specifier.startsWith("../");
    if (!context.parentURL?.startsWith(libraryDirectory) || !isRelative || extname(specifier)) {
      return nextResolve(specifier, context);
    }

    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
      return nextResolve(`${specifier}.ts`, context);
    }
  },
});
