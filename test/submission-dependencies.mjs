// Intercept only external services, before loading the production modules.
import { register } from "node:module";

register("data:text/javascript," + encodeURIComponent(`
  const stubs = {
    "botid/server": ["checkBotId"],
    "@vercel/blob": ["put", "list", "get", "del"],
  };
  export function resolve(specifier, context, next) {
    if (!Object.hasOwn(stubs, specifier)) return next(specifier, context);
    const code = stubs[specifier].map(name =>
      "export const " + name + " = (...args) => globalThis.submissionStubs." + name + "(...args);"
    ).join("\\n");
    return { url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true };
  }
`), import.meta.url);

export const stubs = globalThis.submissionStubs = {};
