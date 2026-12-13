import { readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, sep } from "node:path";
import { pathToFileURL } from "node:url";

const { rewrites } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const routes = new Map(rewrites.filter(({ source, destination }) =>
  !/[:*()]/.test(source) && destination.startsWith("/")
).map(({ source, destination }) => [source, destination]));
const types = {
  ".html": "text/html; charset=utf-8", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml",
};

export function serve(dir, port) {
  const root = realpathSync(dir);
  return createServer((request, response) => {
    try {
      // Check the raw path before URL normalization can discard traversal segments.
      const path = decodeURIComponent(request.url.split("?")[0]);
      if (!path.startsWith("/") || path.split("/").includes("..")) throw new Error();
      const file = realpathSync(join(root, routes.get(path) ?? path));
      if (!file.startsWith(root + sep) || !statSync(file).isFile()) throw new Error();
      const bytes = readFileSync(file);
      response.writeHead(200, { "Content-Type": types[extname(file).toLowerCase()] ?? "application/octet-stream" });
      response.end(bytes);
    } catch {
      response.writeHead(404).end("Not found");
    }
  }).listen(port, "127.0.0.1");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = serve(process.argv[2], Number(process.env.PORT || 3011));
  server.on("listening", () => console.log("http://127.0.0.1:" + server.address().port + "/history"));
}
