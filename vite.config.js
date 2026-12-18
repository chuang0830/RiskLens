import { testPush } from "./server/push.js";
import { onRequest as push } from "./functions/api/v1/push.js";
import { onRequest as history } from "./functions/api/v1/trade-plans/assets/[assetId]/daily-close.js";
import { onRequest as quote } from "./functions/api/v1/trade-plans/quote.js";
import { defineConfig, loadEnv } from "vite";
import { onRequest } from "./functions/api/auth.js";
import { onRequest as portfolio } from "./functions/api/v1/portfolio.js";
import { onRequest as catalog } from "./functions/api/v1/trade-plans/asset-catalog.js";
import { onRequest as rates } from "./functions/api/v1/trade-plans/exchange-rates.js";
import { getPlatformProxy } from "wrangler";
export default defineConfig(({ mode }) => {
  const version = process.env.GITHUB_RUN_NUMBER
    ? "2.0." + process.env.GITHUB_RUN_NUMBER
    : mode === "development"
      ? "2.0.dev"
      : "2.0." + Date.now();
  const vapid = loadEnv(mode, process.cwd(), "VAPID_");
  const { VAPID_PUBLIC_KEY } = vapid;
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
      "import.meta.env.APP_VERSION": JSON.stringify(version),
      "import.meta.env.GOOGLE_CLIENT_ID": JSON.stringify(GOOGLE_CLIENT_ID),
    },
    plugins: [
      {
        name: "risklens-version",
        apply: "build",
        generateBundle() {
          this.emitFile({
            type: "asset",
            fileName: "version.json",
            source: JSON.stringify({ version }),
          });
        },
      },
      {
        name: "local-google-auth",
        configureServer(server) {
          server.middlewares.use("/version.json", (_req, res) =>
            res
              .writeHead(200, {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
              })
              .end(JSON.stringify({ version })),
          );
          const routes = new Map([
            ["/api/auth", onRequest],
            ["/api/v1/push", push],
            ["/api/v1/portfolio", portfolio],
            ["/api/v1/trade-plans/asset-catalog", catalog],
            ["/api/v1/trade-plans/exchange-rates", rates],
            ["/api/v1/trade-plans/quote", quote],
          ]);
          let proxy;
          server.httpServer?.once("close", async () => {
            if (proxy) await (await proxy).dispose();
          });
          server.middlewares.use(async (req, res, next) => {
            const path = req.url?.split("?")[0];
            const id = path.match(
              /^\/api\/v1\/trade-plans\/assets\/([^/]+)\/daily-close$/,
            )?.[1];
            const handler = id ? history : routes.get(path);
            if (!handler) return next();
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
              const request = new Request(url + req.url, {
                method: req.method,
                headers: req.headers,
                ...(["POST", "PUT"].includes(req.method)
                  ? { body: req, duplex: "half" }
                  : {}),
              });

              const response = await handler({
                request,
                params: id ? { assetId: decodeURIComponent(id) } : {},
                env: {
                  GOOGLE_CLIENT_ID,
                  VAPID_PUBLIC_KEY,
                  MONITOR:
                    handler === push &&
                    vapid.VAPID_PRIVATE_KEY &&
                    vapid.VAPID_SUBJECT
                      ? {
                          fetch: async (request) =>
                            testPush(request, {
                              ...vapid,
                              DB: (await (proxy ??= getPlatformProxy())).env.DB,
                            }),
                        }
                      : undefined,
                  DB:
                    handler === onRequest ||
                    handler === portfolio ||
                    handler === history ||
                    handler === push
                      ? (await (proxy ??= getPlatformProxy())).env.DB
                      : undefined,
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
