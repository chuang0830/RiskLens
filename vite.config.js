import { defineConfig, loadEnv } from "vite";
import { onRequest } from "./functions/api/auth.js";
export default defineConfig(({ mode }) => {
  const { GOOGLE_CLIENT_ID } = loadEnv(mode, process.cwd(), "GOOGLE_CLIENT_ID");
  if (
    !/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(
      GOOGLE_CLIENT_ID || "",
    )
  ) {
    throw new Error(
      "Set GOOGLE_CLIENT_ID in .env.local or GitHub Actions Variables",
    );
  }
  return {
    define: {
      "import.meta.env.GOOGLE_CLIENT_ID": JSON.stringify(GOOGLE_CLIENT_ID),
    },
    plugins: [
      {
        name: "local-google-auth",
        configureServer(server) {
          server.middlewares.use("/api/auth", async (req, res, next) => {
            try {
              const url = "http://" + req.headers.host;
              if (
                !["http://localhost:5186", "http://127.0.0.1:5186"].includes(
                  url,
                )
              ) {
                res.writeHead(403).end();
                return;
              }
              const request = new Request(url + "/api/auth", {
                method: req.method,
                headers: req.headers,
                ...(req.method === "POST" ? { body: req, duplex: "half" } : {}),
              });
              const response = await onRequest({
                request,
                env: {
                  GOOGLE_CLIENT_ID,
                },
              });
              res
                .writeHead(
                  response.status,
                  Object.fromEntries(response.headers),
                )
                .end(await response.text());
            } catch (e) {
              next(e);
            }
          });
        },
      },
    ],
    server: {
      headers: { "Referrer-Policy": "no-referrer-when-downgrade" },
      port: 5186,
      strictPort: true,
    },
  };
});
