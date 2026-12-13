# ShieldPay Firebase prototype

The current platform runs from [web](web) and [backend](backend). See [README.md](README.md) for its start commands and database migrations.

The commands here run the original standalone prototype and use its own browser, JSON or Firestore data. The legacy entry points keep their original paths so existing prototype records remain accessible.

## Local development

From the repository root, run with Node.js 22 or later.

```powershell
node shieldpay/server.mjs
```

Open [http://localhost:8080/](http://localhost:8080/). The organizer uses a browser-specific access token. For a recipient check, copy a payment link and open it in another browser or an incognito window. The local server stores payments in `shieldpay/.data/payments.json`. Keep the organizer's site data to retain access to those records. Previous requests and activity from the original browser-only prototype remain available in that browser. Previous settled records have no payment date, so they do not add to the monthly total.

For a second phone on the same trusted Wi-Fi network, start the server with `$env:SHIELDPAY_HOST = '0.0.0.0'` and then run the same command. On the organizer device, open `http://<computer-LAN-IP>:8080/` before creating and sharing a link. Allow inbound TCP 8080 on that computer's private network if required. The release configuration should use Firebase over HTTPS.

## Firebase setup

1. In the Firebase console, open **Project settings → General → Your apps**. Register a web app if needed and copy its public Firebase web configuration into `shieldpay/firebase-config.js`.
2. In **Authentication → Sign-in method**, enable Google. Under **Authentication → Settings → Authorized domains**, add the app's host. Add `localhost` for local sign-in.
3. In **Firestore Database**, create the default database in Standard edition. Under **Firestore Database → Rules**, publish the contents of `shieldpay/firestore.rules`. If the database already serves other apps, add the ShieldPay matches and helpers to the existing rules and check that other matches do not grant broad access to the ShieldPay collections.
4. Serve ShieldPay from the configured host. Restart the local server or reload the deployed page after updating the configuration. Sign in with Google to create and manage requests. A recipient can open a link without signing in.

The Firestore organizer records and the public views are stored separately. A public document contains the recipient's reference and amount, plus the aggregate amount received for a fundraiser. The private owner association controls public writes. When Firebase is configured, new requests go to that Firebase project. The local server data stays in its original storage.
