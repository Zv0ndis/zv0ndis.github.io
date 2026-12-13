import { initializeApp } from "./vendor/firebase/firebase-app.js";
import {
    getFirestore,
    collection,
    doc,
    addDoc,
    updateDoc,
    onSnapshot,
    increment,
} from "./vendor/firebase/firebase-firestore.js";

const app = initializeApp({
    apiKey: "AIzaSyCWv9Md-whrotc61qSR8ccgQZFAPFBJkR8",
    authDomain: "semester-a8421.firebaseapp.com",
    projectId: "semester-a8421",
});
const films = collection(getFirestore(app), "films");

const list = document.querySelector("[data-film-list]");
const status = document.querySelector("[data-film-status]");
const form = document.querySelector("[data-film-form]");

// ponytail: one vote per browser via localStorage, rules only cap each change at ±1; add Anonymous auth + a votes/{uid} doc if people cheat
const voted = new Set(JSON.parse(localStorage.getItem("film-votes") || "[]"));
const save = () => localStorage.setItem("film-votes", JSON.stringify([...voted]));

const fail = () => {
    status.textContent = "Něco se nepovedlo. Zkuste to znovu.";
};

onSnapshot(
    films,
    (snap) => {
        const rows = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => b.votes - a.votes || a.title.localeCompare(b.title, "cs"));
        list.replaceChildren(
            ...rows.map((f) => {
                const li = document.createElement("li");
                const title = document.createElement("span");
                title.className = "row-title";
                title.textContent = f.title;
                const button = document.createElement("button");
                button.type = "button";
                button.className = voted.has(f.id) ? "button" : "button button-quiet";
                button.setAttribute("aria-pressed", voted.has(f.id));
                button.textContent = `${f.votes} ${voted.has(f.id) ? "✓" : "+1"}`;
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
    const on = !voted.has(id);
    on ? voted.add(id) : voted.delete(id);
    save();
    updateDoc(doc(films, id), { votes: increment(on ? 1 : -1) }).catch(() => {
        on ? voted.delete(id) : voted.add(id);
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
