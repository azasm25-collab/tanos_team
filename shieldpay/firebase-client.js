import { firebaseConfig } from "./firebase-config.js";

export const firebaseSdkUrl = "https://www.gstatic.com/firebasejs/13.4.0";

export const isFirebaseConfigured = ["apiKey", "authDomain", "projectId", "appId"]
    .every((key) => typeof firebaseConfig[key] === "string" && firebaseConfig[key].trim());

let appPromise;

// Reuse this app for Authentication and the database SDK when it is connected.
export async function getFirebaseApp() {
    if (!isFirebaseConfigured) {
        throw new Error("Configure the Firebase web app in firebase-config.js first.");
    }

    appPromise ??= import(`${firebaseSdkUrl}/firebase-app.js`)
        .then(({ initializeApp }) => initializeApp(firebaseConfig));
    return appPromise;
}
