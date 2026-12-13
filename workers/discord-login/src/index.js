// GET /api/discord/login?n=<nonce> -> Discord authorize page
// GET /api/discord/callback  -> back to /film#discord-token=<Firebase custom token>
// The token goes in the URL fragment, so it never reaches a server log. The page signs in with it
// only when the fragment carries back the nonce it stored before login, so a crafted link cannot
// sign someone in to another person's account.
const SITE = "https://zvondis.dev";
const BACK = `${SITE}/film`;
const CALLBACK = `${SITE}/api/discord/callback`;
const STATE = "__Host-discord_state";

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (request.method !== "GET") return new Response(null, { status: 405 });
        if (url.pathname === "/api/discord/login") return login(url, env);
        if (url.pathname === "/api/discord/callback") {
            try {
                return await callback(url, request, env);
            } catch (e) {
                console.error(e);
                return back("login-error=server");
            }
        }
        return new Response("Not found", { status: 404 });
    },
};

function login(url, env) {
    const nonce = url.searchParams.get("n") || "";
    if (!/^[0-9a-f]{32}$/.test(nonce)) return back("login-error=state");
    const state = hex(crypto.getRandomValues(new Uint8Array(32)));
    const to = new URL("https://discord.com/oauth2/authorize");
    to.search = new URLSearchParams({
        response_type: "code",
        client_id: env.DISCORD_CLIENT_ID,
        scope: "identify guilds.members.read",
        redirect_uri: CALLBACK,
        state,
        prompt: "none",
    });
    return redirect(
        to,
        `${STATE}=${state}.${nonce}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
    );
}

async function callback(url, request, env) {
    const cookie = (request.headers.get("Cookie") || "").match(
        new RegExp(`${STATE}=([0-9a-f]{64})\\.([0-9a-f]{32})`),
    );
    const state = url.searchParams.get("state");
    if (url.searchParams.get("error")) return back("login-error=cancelled");
    if (!cookie || !state || cookie[1] !== state) return back("login-error=state");
    const code = url.searchParams.get("code");
    if (!code) return back("login-error=state");

    const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: CALLBACK,
            client_id: env.DISCORD_CLIENT_ID,
            client_secret: env.DISCORD_CLIENT_SECRET,
        }),
    });
    if (!tokenRes.ok) return back("login-error=discord");
    const { access_token } = await tokenRes.json();
    // Only members of the owner's server may vote; Discord answers 404 for anyone else.
    if (!/^\d+$/.test(env.DISCORD_GUILD_ID || "")) throw new Error("DISCORD_GUILD_ID is not set");
    const memberRes = await fetch(
        `https://discord.com/api/users/@me/guilds/${env.DISCORD_GUILD_ID}/member`,
        { headers: { Authorization: `Bearer ${access_token}` } },
    );
    if (memberRes.status === 404 || memberRes.status === 403) return back("login-error=member");
    if (!memberRes.ok) return back("login-error=discord");
    const member = await memberRes.json();
    const me = member.user || {};
    if (!/^\d+$/.test(me.id || "")) return back("login-error=discord");

    const token = await customToken(env, `discord:${me.id}`, {
        name: String(member.nick || me.global_name || me.username || "").slice(0, 64),
        guild: env.DISCORD_GUILD_ID,
    });
    return back(
        `discord-token=${token}&n=${cookie[2]}`,
        `${STATE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
    );
}

// Firebase custom token: RS256 JWT signed by the service account, valid 5 minutes.
export async function customToken(env, uid, claims) {
    const now = Math.floor(Date.now() / 1000);
    const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const body = b64url(
        JSON.stringify({
            iss: env.FIREBASE_SA_EMAIL,
            sub: env.FIREBASE_SA_EMAIL,
            aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
            iat: now,
            exp: now + 300,
            uid,
            claims,
        }),
    );
    const pem = env.FIREBASE_SA_KEY.replace(/-----[^-]+-----|\s|\\n/g, "");
    const key = await crypto.subtle.importKey(
        "pkcs8",
        Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["sign"],
    );
    const sig = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        key,
        new TextEncoder().encode(`${head}.${body}`),
    );
    return `${head}.${body}.${b64url(sig)}`;
}

function back(fragment, cookie) {
    return redirect(`${BACK}#${fragment}`, cookie);
}

function redirect(location, cookie) {
    const headers = new Headers({ Location: String(location), "Cache-Control": "no-store" });
    if (cookie) headers.append("Set-Cookie", cookie);
    return new Response(null, { status: 302, headers });
}

function hex(bytes) {
    return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function b64url(data) {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
    return btoa(String.fromCharCode(...bytes))
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
}
