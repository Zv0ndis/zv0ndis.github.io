import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { customToken } from "../src/index.js";

const env = {
    DISCORD_CLIENT_ID: "123",
    DISCORD_CLIENT_SECRET: "x",
    FIREBASE_SA_EMAIL: "",
    FIREBASE_SA_KEY: "",
};

test("login sets a state cookie and sends the user to Discord", async () => {
    const res = await worker.fetch(
        new Request("https://zvondis.dev/api/discord/login?n=" + "c".repeat(32)),
        env,
    );
    const to = new URL(res.headers.get("Location"));
    assert.equal(res.status, 302);
    assert.equal(to.host, "discord.com");
    assert.equal(to.searchParams.get("redirect_uri"), "https://zvondis.dev/api/discord/callback");
    assert.match(
        res.headers.get("Set-Cookie"),
        new RegExp(`__Host-discord_state=${to.searchParams.get("state")}\.${"c".repeat(32)};`),
    );
});

test("login without the page's nonce is refused", async () => {
    const res = await worker.fetch(new Request("https://zvondis.dev/api/discord/login"), env);
    assert.equal(res.headers.get("Location"), "https://zvondis.dev/film#login-error=state");
});

test("callback with a state that does not match the cookie is refused", async () => {
    const res = await worker.fetch(
        new Request("https://zvondis.dev/api/discord/callback?code=c&state=" + "a".repeat(64), {
            headers: { Cookie: "__Host-discord_state=" + "b".repeat(64) + "." + "c".repeat(32) },
        }),
        env,
    );
    assert.equal(res.headers.get("Location"), "https://zvondis.dev/film#login-error=state");
});

// Needs the real key: FIREBASE_SA_KEY_FILE=/path/to/key.json npm test
test("Firebase accepts the custom token", { skip: !process.env.FIREBASE_SA_KEY_FILE }, async () => {
    const sa = JSON.parse(readFileSync(process.env.FIREBASE_SA_KEY_FILE, "utf8"));
    const token = await customToken(
        { FIREBASE_SA_EMAIL: sa.client_email, FIREBASE_SA_KEY: sa.private_key },
        "discord:0",
        { name: "test" },
    );
    const key = "AIzaSyCWv9Md-whrotc61qSR8ccgQZFAPFBJkR8";
    const h = { "Content-Type": "application/json", Referer: "https://zvondis.dev/" };
    const r = await (
        await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${key}`,
            {
                method: "POST",
                headers: h,
                body: JSON.stringify({ token, returnSecureToken: true }),
            },
        )
    ).json();
    assert.ok(r.idToken, r.error?.message);
    const claims = JSON.parse(Buffer.from(r.idToken.split(".")[1], "base64url"));
    assert.equal(claims.user_id, "discord:0");
    assert.equal(claims.name, "test");
    await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:delete?key=${key}`, {
        method: "POST",
        headers: h,
        body: JSON.stringify({ idToken: r.idToken }),
    });
});

test("callback refuses a Discord user who is not on the server", async () => {
    const real = globalThis.fetch;
    const seen = [];
    globalThis.fetch = async (url) => {
        seen.push(String(url));
        if (String(url).endsWith("/oauth2/token")) return Response.json({ access_token: "t" });
        return new Response("{}", { status: 404 });
    };
    try {
        const s = "a".repeat(64);
        const res = await worker.fetch(
            new Request(`https://zvondis.dev/api/discord/callback?code=c&state=${s}`, {
                headers: { Cookie: `__Host-discord_state=${s}.${"c".repeat(32)}` },
            }),
            { ...env, DISCORD_GUILD_ID: "42" },
        );
        assert.equal(res.headers.get("Location"), "https://zvondis.dev/film#login-error=member");
        assert.equal(seen[1], "https://discord.com/api/users/@me/guilds/42/member");
    } finally {
        globalThis.fetch = real;
    }
});
