import { localNews, readCurrents } from "./server/currents.js";
import monitor from "./wrangler.monitor.json";
import { manualNews } from "./server/news.js";
import { version } from "./package.json";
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

function allowedDevHost({ headers, socket }) {
  const local = socket.localAddress?.replace(/^::ffff:/, "");
  const remote = socket.remoteAddress?.replace(/^::ffff:/, "");
  const port = socket.localPort;
  const loopback = ["::1", "127.0.0.1"];
  if (loopback.includes(local) && loopback.includes(remote))
    return ["localhost", "127.0.0.1", "[::1]"].some(
      (host) => headers.host === host + ":" + port,
    );
  // Only accept LAN requests addressed to the actual local interface.
  const privateIPv4 = /^(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./;
  return (
    privateIPv4.test(local) &&
    privateIPv4.test(remote) &&
    headers.host === local + ":" + port
  );
}

export default defineConfig(({ mode }) => {
  const news = loadEnv(mode, process.cwd(), "NEWS_");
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
          const log = (msg) =>
            server.config.logger.info("[RiskLens API] " + msg);
          const print = server.printUrls.bind(server);
          server.printUrls = () => {
            print();
            const base = server.resolvedUrls?.local[0];
            if (base) log(base + "api/ (same port as frontend)");
          };
          server.httpServer?.once("listening", () => {
            log(
              "Backend listening on port " +
                server.httpServer.address().port +
                " (shared with Vite)",
            );
          });
          server.middlewares.use("/version.json", (_req, res) =>
            res
              .writeHead(200, {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
              })
              .end(JSON.stringify({ version })),
          );
          const key = loadEnv(
            mode,
            process.cwd(),
            "CURRENTS_API_KEY",
          ).CURRENTS_API_KEY?.trim();
          const currents = key ? localNews(key) : undefined;
          const routes = new Map([
            ["/api/auth", onRequest],
            ["/api/v1/push", push],
            ["/api/v1/portfolio", portfolio],
            ["/api/v1/trade-plans/asset-catalog", catalog],
            ["/api/v1/trade-plans/exchange-rates", rates],
            ["/api/v1/trade-plans/quote", quote],
          ]);
          let proxy, aiProxy;
          const localAI =
            news.NEWS_LOCAL_AI === "true"
              ? {
                  run: async (...args) => {
                    const service = await (aiProxy ??= getPlatformProxy({
                      configPath: "wrangler.ai-local.json",
                      persist: false,
                      remoteBindings: true,
                    }).catch((error) => {
                      aiProxy = undefined;
                      throw error;
                    }));
                    return service.env.AI.run(...args);
                  },
                }
              : undefined;
          server.httpServer?.once("close", async () => {
            if (aiProxy)
              await aiProxy.then(
                (p) => p.dispose(),
                () => {},
              );
            if (proxy) await (await proxy).dispose();
          });
          server.middlewares.use(async (req, res, next) => {
            const path = req.url?.split("?")[0];
            const id = path.match(
              /^\/api\/v1\/trade-plans\/assets\/([^/]+)\/daily-close$/,
            )?.[1];
            const handler = id ? history : routes.get(path);
            if (!handler) return next();
            const label =
              req.method +
              " " +
              (id ? "/api/v1/trade-plans/assets/:id/daily-close" : path) +
              (handler === push && req.url.endsWith("?news") ? "?news" : "");
            const started = Date.now();
            log(label + " started");
            res.once("close", () =>
              log(
                label +
                  " " +
                  (res.writableFinished ? res.statusCode : "disconnected") +
                  " in " +
                  (Date.now() - started) +
                  "ms",
              ),
            );
            try {
              const url = "http://" + req.headers.host;
              if (!allowedDevHost(req)) {
                res.writeHead(403).end();
                return;
              }
              const request = new Request(url + req.url, {
                method: req.method,
                headers: req.headers,
                ...(["POST", "PUT", "PATCH"].includes(req.method)
                  ? { body: req, duplex: "half" }
                  : {}),
              });

              const response = await handler({
                request,
                params: id ? { assetId: decodeURIComponent(id) } : {},
                env: {
                  currents,
                  GOOGLE_CLIENT_ID,
                  VAPID_PUBLIC_KEY,
                  MONITOR:
                    handler === push
                      ? {
                          fetch: async (request) => {
                            const bindings = {
                              NEWS_SEC_CONTACT: news.NEWS_SEC_CONTACT,
                              NEWS_FEED_LIMIT: news.NEWS_FEED_LIMIT,
                              NEWS_OFFICIAL_ONLY:
                                monitor.vars.NEWS_OFFICIAL_ONLY,
                              ...vapid,
                              AI: localAI,
                              NEWS_AI_LIMIT: "30",
                              localNewsTesting: true,
                              currents,
                              CURRENTS_API_KEY: key,
                              DB: (await (proxy ??= getPlatformProxy())).env.DB,
                            };
                            if (
                              request.url ===
                              "https://monitor.internal/currents"
                            )
                              return readCurrents(request, bindings);
                            if (
                              request.url === "https://monitor.internal/news"
                            ) {
                              log("Fetching news from providers");
                              const response = await manualNews(
                                request,
                                bindings,
                              );
                              if (response.ok) {
                                const result = await response.clone().json();
                                log(
                                  "News " +
                                    result.status +
                                    " saved=" +
                                    result.saved +
                                    " failedMarkets=" +
                                    result.failed.length +
                                    (result.networkError
                                      ? " Unzoi connection failed"
                                      : ""),
                                );
                              }
                              return response;
                            }
                            if (
                              !vapid.VAPID_PRIVATE_KEY ||
                              !vapid.VAPID_SUBJECT
                            )
                              return new Response(null, { status: 503 });
                            return testPush(request, bindings);
                          },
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
      host: true,
      headers: { "Referrer-Policy": "no-referrer-when-downgrade" },
      port: 5186,
      strictPort: true,
    },
  };
});
