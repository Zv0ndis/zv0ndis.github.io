import { initializeApp } from "./vendor/firebase/firebase-app.js";
import {
    getAuth,
    signInWithCustomToken,
    signOut,
    onAuthStateChanged,
} from "./vendor/firebase/firebase-auth.js";
import {
    getFirestore,
    collection,
    doc,
    getDoc,
    getDocs,
    addDoc,
    setDoc,
    deleteDoc,
    writeBatch,
    onSnapshot,
    increment,
} from "./vendor/firebase/firebase-firestore.js";

const app = initializeApp({
    apiKey: "AIzaSyCWv9Md-whrotc61qSR8ccgQZFAPFBJkR8",
    authDomain: "semester-a8421.firebaseapp.com",
    projectId: "semester-a8421",
});
const db = getFirestore(app);
const auth = getAuth(app);
const films = collection(db, "films");

const list = document.querySelector("[data-film-list]");
const status = document.querySelector("[data-film-status]");
const form = document.querySelector("[data-film-form]");
const who = document.querySelector("[data-film-who]");
const login = document.querySelector("[data-film-login]");
const logout = document.querySelector("[data-film-logout]");
const addHint = document.querySelector("[data-film-add-hint]");
const admin = document.querySelector("[data-film-admin]");
const stateText = document.querySelector("[data-film-state]");
const toggle = document.querySelector("[data-film-toggle]");
const reset = document.querySelector("[data-film-reset]");
const managersBox = document.querySelector("[data-film-managers]");
const managerList = document.querySelector("[data-film-manager-list]");
const managerForm = document.querySelector("[data-film-manager-form]");
// the rules hold the same ID: this account always manages the vote and names other managers
const SUPERUSER = "discord:229319556215078913";

// One vote per Discord account: /api/discord/login (workers/discord-login) sends the user back
// with a Firebase custom token for uid "discord:<id>", votes/{uid} holds their film, and the
// rules only let a count move together with that doc.
localStorage.removeItem("film-vote"); // the old per-browser marker, no longer used
let uid = null;
let voted = null;
let rows = [];
let ids = new Set();
let open = false;
let isManager = false;
let stopManagers = null;

const LOGIN_ERRORS = {
    cancelled: "Přihlášení přes Discord bylo zrušené.",
    state: "Přihlášení vypršelo. Zkuste to znovu.",
    discord: "Discord přihlášení nepotvrdil. Zkuste to znovu.",
    server: "Přihlášení se nepovedlo. Zkuste to znovu.",
    member: "Hlasovat mohou jen členové našeho Discord serveru.",
};
let notice = "";
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.has("discord-token") || hash.has("login-error")) {
    history.replaceState(null, "", location.pathname + location.search); // keep the token out of history
    const nonce = sessionStorage.getItem("discord-nonce");
    sessionStorage.removeItem("discord-nonce");
    // only a login this tab started: a crafted link with someone else's token is ignored
    if (hash.has("discord-token") && nonce && hash.get("n") === nonce)
        signInWithCustomToken(auth, hash.get("discord-token")).catch(fail);
    else notice = LOGIN_ERRORS[hash.get("login-error")] || LOGIN_ERRORS.state;
}

login.addEventListener("click", (e) => {
    e.preventDefault();
    const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    sessionStorage.setItem("discord-nonce", nonce);
    location.assign(`/api/discord/login?n=${nonce}`);
});

logout.addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
    uid = null;
    voted = null;
    isManager = false;
    stopManagers?.();
    stopManagers = null;
    // only Discord users can vote; an anonymous user left from the earlier version is signed out
    if (user && !user.uid.startsWith("discord:")) return signOut(auth);
    const claims = user && (await user.getIdTokenResult()).claims;
    // a session from before the server check carries no guild claim and the rules refuse it
    if (user && !claims.guild) {
        notice = "Přihlaste se prosím znovu.";
        return signOut(auth);
    }
    const name = claims?.name;
    who.textContent = user ? `Přihlášen přes Discord${name ? ` jako ${name}` : ""}.` : notice;
    login.hidden = !!user;
    logout.hidden = !user;
    addHint.hidden = !!user;
    render();
    if (!user) return;
    isManager =
        user.uid === SUPERUSER ||
        (await getDoc(doc(db, "filmManagers", user.uid)).then(
            (s) => s.exists(),
            () => false, // a non-manager may not read the list, so the read is refused
        ));
    if (user.uid === SUPERUSER)
        stopManagers = onSnapshot(
            collection(db, "filmManagers"),
            (snap) => {
                managerList.replaceChildren(
                    ...snap.docs.map((d) => {
                        const li = document.createElement("li");
                        const title = document.createElement("span");
                        title.className = "row-title";
                        title.textContent = `${d.data().name || "?"} (${d.id.slice(8)})`;
                        const remove = document.createElement("button");
                        remove.type = "button";
                        remove.className = "button button-quiet";
                        remove.textContent = "Odebrat";
                        remove.addEventListener("click", () => deleteDoc(d.ref).catch(fail));
                        li.append(title, remove);
                        return li;
                    }),
                );
            },
            fail,
        );
    managersBox.hidden = user.uid !== SUPERUSER;
    render();
    getDoc(doc(db, "votes", user.uid))
        .then((snap) => {
            voted = snap.exists() ? snap.data().film : null;
            uid = user.uid; // buttons turn on only once the user's own vote is known
            render();
        })
        .catch(fail);
});

const fail = () => {
    status.textContent = "Něco se nepovedlo. Zkuste to znovu.";
};

onSnapshot(
    doc(db, "filmState", "main"),
    (snap) => {
        open = snap.exists() && snap.data().open === true;
        render();
    },
    fail,
);

onSnapshot(
    films,
    (snap) => {
        rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => b.votes - a.votes || a.title.localeCompare(b.title, "cs"));
        ids = new Set(rows.map((f) => f.id));
        render();
    },
    fail,
);

function render() {
    list.replaceChildren(
        ...rows.map((f) => {
            const li = document.createElement("li");
            const title = document.createElement("span");
            title.className = "row-title";
            title.textContent = f.title;
            const button = document.createElement("button");
            button.type = "button";
            button.disabled = !uid || !open;
            const mine = voted === f.id;
            button.className = mine ? "button" : "button button-quiet";
            button.setAttribute("aria-pressed", mine);
            button.textContent = `${f.votes} ${mine ? "✓" : "+1"}`;
            button.addEventListener("click", () => vote(f.id));
            li.append(title, button);
            if (isManager) {
                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "button button-quiet";
                remove.textContent = "Smazat";
                remove.setAttribute("aria-label", `Smazat ${f.title}`);
                remove.addEventListener("click", () => removeFilm(f));
                li.append(remove);
            }
            return li;
        }),
    );
    status.textContent = !open
        ? "Hlasování je ukončené."
        : rows.length
          ? ""
          : "Zatím nic. Přidejte první film.";
    form.hidden = !uid || !open;
    admin.hidden = !isManager;
    stateText.textContent = open ? "Hlasování je otevřené." : "Hlasování je ukončené.";
    toggle.textContent = open ? "Ukončit hlasování" : "Zapnout hlasování";
    reset.disabled = open; // resetting while people vote would leave counts and votes out of step
    reset.title = open ? "Nejdřív ukončete hlasování." : "";
}

toggle.addEventListener("click", () =>
    setDoc(doc(db, "filmState", "main"), { open: !open }).catch(fail),
);

// Zero every count and delete every vote record; only while voting is closed.
reset.addEventListener("click", async () => {
    if (open || !confirm("Vynulovat všechny hlasy? Nejde to vrátit.")) return;
    try {
        const votes = await getDocs(collection(db, "votes"));
        const writes = [
            ...rows
                .filter((f) => f.votes !== 0)
                .map((f) => (b) => b.update(doc(films, f.id), { votes: 0 })),
            ...votes.docs.map((d) => (b) => b.delete(d.ref)),
        ];
        for (let i = 0; i < writes.length; i += 450) {
            const batch = writeBatch(db);
            writes.slice(i, i + 450).forEach((w) => w(batch));
            await batch.commit();
        }
        voted = null;
        render();
        status.textContent = "Hlasy jsou vynulované.";
    } catch {
        fail();
    }
});

function removeFilm(f) {
    if (!confirm(`Smazat „${f.title}“ i s jeho hlasy?`)) return;
    deleteDoc(doc(films, f.id)).catch(fail);
}

managerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = managerForm.elements.id.value.trim();
    if (!/^[0-9]{17,20}$/.test(id)) return;
    setDoc(doc(db, "filmManagers", `discord:${id}`), {
        name: managerForm.elements.name.value.trim().slice(0, 64),
    })
        .then(() => managerForm.reset())
        .catch(fail);
});

function vote(id) {
    if (!uid) return;
    const before = voted;
    const mine = doc(db, "votes", uid);
    const batch = writeBatch(db);
    if (before && ids.has(before)) batch.update(doc(films, before), { votes: increment(-1) });
    if (before === id) batch.delete(mine);
    else {
        batch.update(doc(films, id), { votes: increment(1) });
        batch.set(mine, { film: id });
    }
    voted = before === id ? null : id;
    render();
    batch.commit().catch(() => {
        voted = before;
        render();
        fail();
    });
}

form.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title || !uid) return;
    addDoc(films, { title, votes: 0 })
        .then(() => form.reset())
        .catch(fail);
});
