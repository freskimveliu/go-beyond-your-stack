import { loadConfig } from "./config.ts";
import { buildApp } from "./http/app.ts";

const config = loadConfig();
const app = await buildApp({ logLevel: config.LOG_LEVEL });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, "shutting down");
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ port: config.PORT, host: config.HOST });
