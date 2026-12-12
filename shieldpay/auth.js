(() => {
    const signInButton = document.getElementById("google-sign-in");
    const signOutButton = document.getElementById("sign-out");
    const account = document.getElementById("auth-account");
    const status = document.getElementById("auth-status");

    function setStatus(message) {
        status.textContent = message;
    }

    function signInErrorMessage(error) {
        switch (error.code) {
            case "auth/popup-closed-by-user":
                return "Sign-in cancelled.";
            case "auth/popup-blocked":
                return "Allow pop-ups for this site and try again.";
            case "auth/unauthorized-domain":
                return "Add this site's domain to Firebase Authentication's authorized domains.";
            case "auth/operation-not-allowed":
                return "Enable the Google provider in Firebase Authentication.";
            case "auth/network-request-failed":
                return "Couldn't reach Firebase. Check your connection and try again.";
            default:
                return "Couldn't sign in with Google. Try again.";
        }
    }

    async function initializeGoogleSignIn() {
        if (location.protocol === "file:") {
            setStatus("Open ShieldPay through a local web server to sign in.");
            return;
        }

        const { firebaseSdkUrl, getFirebaseApp, isFirebaseConfigured } =
            await import("./firebase-client.js");
        if (!isFirebaseConfigured) {
            setStatus("Google sign-in needs Firebase configuration.");
            return;
        }

        const [app, authSdk] = await Promise.all([
            getFirebaseApp(),
            import(`${firebaseSdkUrl}/firebase-auth.js`),
        ]);
        const auth = authSdk.getAuth(app);
        const provider = new authSdk.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });

        let user = null;
        let busy = false;

        function renderAccount() {
            signInButton.hidden = Boolean(user);
            signOutButton.hidden = !user;
            signInButton.disabled = busy;
            signOutButton.disabled = busy;
            account.hidden = !user;
            account.textContent = user ? (user.email || user.displayName || "Google account") : "";
        }

        signInButton.addEventListener("click", async () => {
            busy = true;
            renderAccount();
            setStatus("Opening Google sign-in…");
            try {
                await authSdk.signInWithPopup(auth, provider);
                setStatus("");
            } catch (error) {
                setStatus(signInErrorMessage(error));
            } finally {
                busy = false;
                renderAccount();
            }
        });

        signOutButton.addEventListener("click", async () => {
            busy = true;
            renderAccount();
            setStatus("Signing out…");
            try {
                await authSdk.signOut(auth);
                setStatus("Signed out.");
            } catch {
                setStatus("Couldn't sign out. Try again.");
            } finally {
                busy = false;
                renderAccount();
            }
        });

        await auth.authStateReady();
        user = auth.currentUser;
        renderAccount();
        setStatus("");
        authSdk.onAuthStateChanged(auth, (currentUser) => {
            user = currentUser;
            renderAccount();
        });
    }

    initializeGoogleSignIn().catch(() => {
        setStatus("Couldn't load Google sign-in. Check your connection and reload.");
    });
})();
