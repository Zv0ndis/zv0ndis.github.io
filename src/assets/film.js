import { initializeApp } from "./vendor/firebase/firebase-app.js";
import {
    getFirestore,
    collection,
    doc,
    addDoc,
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
const films = collection(db, "films");

const list = document.querySelector("[data-film-list]");
const status = document.querySelector("[data-film-status]");
const form = document.querySelector("[data-film-form]");

// ponytail: one vote per browser via localStorage, rules only cap each change at ±1; add Anonymous auth + a votes/{uid} doc if people cheat
let voted = localStorage.getItem("film-vote");
let ids = new Set();
const save = () =>
    voted ? localStorage.setItem("film-vote", voted) : localStorage.removeItem("film-vote");

const fail = () => {
    status.textContent = "Něco se nepovedlo. Zkuste to znovu.";
};

onSnapshot(
    films,
    (snap) => {
        const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => b.votes - a.votes || a.title.localeCompare(b.title, "cs"));
        ids = new Set(rows.map((f) => f.id));
        list.replaceChildren(
            ...rows.map((f) => {
                const li = document.createElement("li");
                const title = document.createElement("span");
                title.className = "row-title";
                title.textContent = f.title;
                const button = document.createElement("button");
                button.type = "button";
                const mine = voted === f.id;
                button.className = mine ? "button" : "button button-quiet";
                button.setAttribute("aria-pressed", mine);
                button.textContent = `${f.votes} ${mine ? "✓" : "+1"}`;
                button.addEventListener("click", () => vote(f.id));
                li.append(title, button);
                return li;
            }),
        );
        status.textContent = rows.length ? "" : "Zatím nic. Přidejte první film.";
    },
    fail,
);

function vote(id) {
    const before = voted;
    const batch = writeBatch(db);
    if (before && ids.has(before)) batch.update(doc(films, before), { votes: increment(-1) });
    if (before !== id) batch.update(doc(films, id), { votes: increment(1) });
    voted = before === id ? null : id;
    save();
    batch.commit().catch(() => {
        voted = before;
        save();
        fail();
    });
}

form.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    if (!title) return;
    addDoc(films, { title, votes: 0 })
        .then(() => form.reset())
        .catch(fail);
});
