import { firebaseSdkUrl, getFirebaseApp, isFirebaseConfigured } from "./firebase-client.js";
import { applyPayment, createRecord, publicDetails, token } from "./payments.mjs";

export { isFirebaseConfigured };

const organizerKey = "shieldpay-organizer-v1";
let firestorePromise;

function firestore() {
    firestorePromise ??= Promise.all([getFirebaseApp(), import(`${firebaseSdkUrl}/firebase-firestore.js`)])
        .then(([app, sdk]) => ({ sdk, db: sdk.getFirestore(app) }));
    return firestorePromise;
}

async function local(path, owner, body) {
    const headers = {};
    if (owner) headers.Authorization = `Bearer ${owner}`;
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch(`/api/${path}`, {
        headers, method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined, cache: "no-store",
    });
    if (!response.headers.get("Content-Type")?.startsWith("application/json")) {
        throw new Error("Start the ShieldPay server with node shieldpay/server.mjs.");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
}

export async function getPublicDetails(id) {
    if (!isFirebaseConfigured) return local(`public/${id}`);
    const { db, sdk } = await firestore();
    const snapshot = await sdk.getDocFromServer(sdk.doc(db, "shieldpayPublic", id));
    if (!snapshot.exists()) throw new Error("Payment link not found.");
    return snapshot.data();
}

export async function watchOrganizer(callback) {
    if (!isFirebaseConfigured) {
        let owner = localStorage.getItem(organizerKey);
        if (!owner) {
            owner = token();
            localStorage.setItem(organizerKey, owner);
        }
        callback({
            list: () => local("records", owner),
            create: (input, id) => local("records", owner, { ...input, id }),
            pay: (id, action) => local(`records/${id}`, owner, action),
        });
        return;
    }
    const [app, authSdk] = await Promise.all([getFirebaseApp(), import(`${firebaseSdkUrl}/firebase-auth.js`)]);
    authSdk.onAuthStateChanged(authSdk.getAuth(app), (user) => {
        callback(user ? cloudOrganizer(user.uid) : null);
    });
}

function cloudOrganizer(uid) {
    const collectionPath = ["shieldpayOrganizers", uid, "requests"];
    return {
        async list() {
            const { db, sdk } = await firestore();
            const snapshot = await sdk.getDocsFromServer(sdk.collection(db, ...collectionPath));
            return snapshot.docs.map((doc) => doc.data());
        },
        async create(input, id) {
            const { db, sdk } = await firestore();
            const ref = sdk.doc(db, ...collectionPath, id);
            const record = createRecord(input, id);
            return sdk.runTransaction(db, async (transaction) => {
                const previous = await transaction.get(ref);
                if (previous.exists()) return previous.data();
                transaction.set(ref, record);
                for (const share of record.shares) {
                    transaction.set(sdk.doc(db, "shieldpayLinkOwners", share.id), { uid });
                    transaction.set(sdk.doc(db, "shieldpayPublic", share.id), publicDetails(record, share));
                }
                return record;
            });
        },
        async pay(id, action) {
            const { db, sdk } = await firestore();
            const ref = sdk.doc(db, ...collectionPath, id);
            return sdk.runTransaction(db, async (transaction) => {
                const snapshot = await transaction.get(ref);
                if (!snapshot.exists()) throw new Error("Request not found.");
                const current = snapshot.data();
                const record = applyPayment(current, action);
                if (current === record) return current;
                transaction.set(ref, record);
                if (record.kind === "goal") {
                    const [share] = record.shares;
                    transaction.set(sdk.doc(db, "shieldpayPublic", share.id), publicDetails(record, share));
                }
                return record;
            });
        },
    };
}
