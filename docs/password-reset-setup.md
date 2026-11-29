# "Forgot password" — one-time setup (Supabase + Gmail)

The code is ready. Supabase's own email sender only delivers to the project's
team (2 emails an hour), so users would never get the reset email. These steps
connect a real sender.

## 1. Run the migration
SQL Editor → run `supabase/migrations/20261202100000_login_methods_password.sql`.
(Without it: a Google user who added a password and then types a wrong one is
told "this account uses Google".)

## 2. The sender — Brevo (what was set up, 29.11)
Gmail app passwords got the accounts locked, so the site sends through Brevo
(free, 300 emails a day). Brevo replaces a @gmail.com sender with its own
address; the email still arrives with the name "מתכונים משפחתיים".
- brevo.com → Senders: the Gmail address, Verified.
- SMTP & API → SMTP → Generate a new SMTP key (Standard). Copy the key and the Login (…@smtp-brevo.com).
- Supabase SMTP Settings: Host `smtp-relay.brevo.com`, Port `587`,
  Username = the Login, Password = the key, Sender email = the verified Gmail.
- **The key expires after a year, or after 90 days with no email sent.** If
  "forgot password" stops sending: make a new key in Brevo and paste it into
  Supabase → SMTP Settings → Password.

## 2b. (Alternative) A Gmail account that sends the emails
Recommended: a new Gmail just for the site (e.g. `family.recipes.site@gmail.com`),
so users don't see a private address.
1. In that Google account: **Security** → turn on **2-Step Verification**.
2. Open `myaccount.google.com/apppasswords`, type a name (e.g. `Supabase`) →
   **Create** → copy the 16-letter password (shown once).

## 3. Supabase → Authentication → Emails → SMTP Settings
Turn on **Enable custom SMTP** and fill in:
| Field | Value |
|---|---|
| Sender email | the Gmail address |
| Sender name | `מתכונים משפחתיים` |
| Host | `smtp.gmail.com` |
| Port | `465` |
| Username | the Gmail address |
| Password | the 16-letter app password (no spaces) |
Keep **Minimum interval per user** at 60 seconds → **Save changes**.

## 4. Supabase → Authentication → Emails → Templates → Reset Password
Lets the link work even when the email is opened on another device/browser.
Subject: `בחירת סיסמה — מתכונים משפחתיים`
Body:
```html
<div dir="rtl" style="font-family:Arial,sans-serif">
  <h2>בחירת סיסמה</h2>
  <p>ביקשת לבחור סיסמה לחשבון שלך באתר מתכונים משפחתיים.</p>
  <p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next={{ .RedirectTo }}">לבחירת סיסמה</a></p>
  <p>הקישור תקף לשעה. אם לא ביקשת, אפשר פשוט להתעלם מהמייל.</p>
</div>
```
→ **Save**. (If this step is skipped, the default email still works — but only
when opened in the same browser that asked for it.)

## 5. Supabase → Authentication → URL Configuration
- **Site URL**: `https://family-recipes-sata.vercel.app`
- **Redirect URLs** include: `https://family-recipes-sata.vercel.app/**`
  (and `http://localhost:3000/**` for local work).

## 6. Test
Log in screen → "שכחתי סיסמה" → an email of another account → open the email
on the phone → choose a password → log out → log in with email + password.
