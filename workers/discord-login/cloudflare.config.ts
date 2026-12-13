import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.js" with { type: "cf-worker" };

// Discord login for zvondis.dev/film: turns a Discord account into a Firebase custom token.
export default defineConfig({
    accountId: "8c82581bbf66e233604e20e655e680c9",
    worker: {
        name: "discord-login",
        entrypoint,
        compatibilityDate: "2026-12-01",
        workersDev: false,
        triggers: [triggers.fetch({ pattern: "zvondis.dev/api/discord/*", zone: "zvondis.dev" })],
        env: {
            DISCORD_CLIENT_ID: bindings.text("1581760315622690849"),
            // the server whose members may vote
            DISCORD_GUILD_ID: bindings.text("REPLACE_WITH_DISCORD_SERVER_ID"),
            // discord-login@semester-a8421: a service account with no roles, it only signs these tokens
            FIREBASE_SA_EMAIL: bindings.text(
                "discord-login@semester-a8421.iam.gserviceaccount.com",
            ),
            DISCORD_CLIENT_SECRET: bindings.secret(),
            FIREBASE_SA_KEY: bindings.secret(),
        },
    },
});
