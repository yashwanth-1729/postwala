# Security

Please report a security problem privately, with **Report a vulnerability** on this repository's Security tab, not in a public issue.

What Postwala does:

- The logins for Instagram and YouTube are stored locked (AES-256-GCM) with a key made from `APP_SECRET`. Someone with only a copy of the database cannot use them.
- One password opens the app. Eight tries in 15 minutes from one address, then no more. The cookie is signed, and changing the password ends every session.
- The database is closed to everyone but the server. Videos are private, with links that expire.
- The way back from Instagram and Google is trusted only with a sealed cookie from the button you pressed, for ten minutes.

What you have to do: keep `SUPABASE_SERVICE_ROLE_KEY`, `APP_SECRET` and the four network keys out of git and out of chats. If one leaks, make a new one and connect again.
