# Meeting attendance: Google Meet and Microsoft Teams

An online class can show who was in its Google Meet or Teams meeting and when (first joined, last left, minutes,
rejoins, who never joined). It is a **report only**: PolyCheck attendance marks still come from the class's QR
checkpoints, and nothing here changes them.

There are two ways to get the data. Both appear in the **Meeting attendance** panel on an online class (website and
app). The class must be online, or recorded as held online.

| | Upload the file | Connect the account |
|---|---|---|
| What the professor does | Downloads the attendance file from Meet or Teams, uploads it | Connects their Google or Microsoft account once (Profile → Meeting accounts, website), then presses **Get from …** |
| Setup on the server | None | The keys below, in Coolify |
| Cost | Free | Free |
| Personal accounts | Personal Meet and Teams do not produce an attendance file | Google: should work (to be confirmed by testing). Microsoft: needs a work or school account |

Without any keys the upload works and the connect buttons say "Not set up on this server yet".

**Try it without a meeting:** the panel's **Try with a sample file** makes a Teams-style file from the class list
(one student rejoins, one leaves early, one never joins, a guest drops in) and reads it.

---

## Upload the file

- **Teams:** open the meeting's chat → **Attendance** tab → **Download**. It saves a CSV (UTF-16; PolyCheck reads it
  as it is). Only the organiser or a co-organiser can download it, and the school's IT may have it turned off in the
  Teams admin center.
- **Google Meet:** the attendance sheet appears in the organiser's Google Drive after the meeting. It exists only on
  Google Workspace for Education Plus or the Teaching and Learning Upgrade (not on the free Education Fundamentals, and
  not on personal Gmail), with attendance tracking turned on. Open it → **File → Download → CSV**.

PolyCheck also reads the older Teams log (Full Name / User Action / Timestamp) and most other attendance CSVs that
have a name column and a join time column.

Matching to the class list: by school email first, then by an exact full name in any order ("Ana Reyes" =
"Reyes, Ana M."). Anyone else is listed under **Others in the meeting** (guests, the professor, students who joined
under another name). Nobody is guessed from a partial name.

---

## Connect the account: Google Meet

You need a Google account (a personal Gmail is fine for testing).

1. Go to <https://console.cloud.google.com/> and create a project, for example *PolyCheck meetings*.
2. **APIs & Services → Library**: search **Google Meet REST API** and press **Enable**.
3. **Google Auth Platform** (or **OAuth consent screen**):
   - App name *PolyCheck*, your email as support and developer contact.
   - Audience: **External**, publishing status **Testing**. Under **Test users** add every Gmail you will test with.
   - **Data access → Add scopes**: `https://www.googleapis.com/auth/meetings.space.readonly`, plus `openid` and
     `email`.
4. **Clients** (or **Credentials → Create credentials → OAuth client ID**): type **Web application**. Under
   **Authorized redirect URIs** add:
   - `https://api.polycheck.live/api/meeting-attendance/oauth/google/callback`
   - for a local stack also `http://localhost:4000/api/meeting-attendance/oauth/google/callback`
5. Copy the **Client ID** and **Client secret** into Coolify (backend environment) as `GOOGLE_MEET_CLIENT_ID` and
   `GOOGLE_MEET_CLIENT_SECRET`, then redeploy.

Notes:
- In **Testing** mode Google lets a refresh token live 7 days. After that the professor connects again (PolyCheck
  says so). Publishing the app for real use needs Google's verification of the sensitive scope.
- The Meet API gives each person's name, not their email, so students are matched by name.

**Test:** sign in to the website as a professor → Profile → Meeting accounts → **Connect** Google Meet. Create a
meeting at <https://meet.google.com> with the same Google account, put its link in an online class (Class details),
join it from another account or a private window, end it, wait a few minutes, then press **Get from Google Meet** on
the class.

## Connect the account: Microsoft Teams

Microsoft only offers meeting attendance through Graph for **work or school** accounts. A personal Outlook or Teams
account cannot be used. For testing, a free **Microsoft 365 Business Basic** trial gives you a work account and its
own tenant, where you are the administrator.

1. Go to <https://entra.microsoft.com/> → **Applications → App registrations → New registration**.
   - Name *PolyCheck*.
   - Supported account types: **Accounts in any organizational directory** (multitenant). For one school only, choose
     single tenant and set `MICROSOFT_TEAMS_TENANT` to the tenant ID.
   - Redirect URI: platform **Web**, `https://api.polycheck.live/api/meeting-attendance/oauth/microsoft/callback`
     (add `http://localhost:4000/api/meeting-attendance/oauth/microsoft/callback` for a local stack).
2. **Certificates & secrets → New client secret**. Copy the secret's **Value** at once (it is shown one time).
3. **API permissions → Add a permission → Microsoft Graph → Delegated**: `OnlineMeetings.Read`,
   `OnlineMeetingArtifact.Read.All`, `User.Read`, `offline_access`, `openid`, `email`. Then **Grant admin consent**
   (`OnlineMeetingArtifact.Read.All` needs it; in a trial tenant you are the admin).
4. Put the **Application (client) ID** and the secret into Coolify as `MICROSOFT_TEAMS_CLIENT_ID` and
   `MICROSOFT_TEAMS_CLIENT_SECRET` (and `MICROSOFT_TEAMS_TENANT` if single tenant), then redeploy.

**Test:** connect Microsoft Teams in Profile → Meeting accounts with the work account. In Teams, schedule a meeting
from the **Calendar** (so it has an attendance report), copy its join link into an online class, have someone join,
end it, wait about five minutes, then press **Get from Microsoft Teams**. Only the meeting's organiser can read it.

---

## What is stored

- Each report: the people in the meeting (name as shown, email when the platform gives it, join and leave times) and
  who on the class list matched. It is erased with the subject's other evidence 90 days after the subject is
  archived. The professor can remove a report at any time.
- Each connection: the account's email and a refresh token sealed with `MEETING_TOKEN_SECRET`, else
  `AI_KEY_ENCRYPTION_SECRET`, else `BETTER_AUTH_SECRET`. Changing that secret means everyone connects again.
- Audit log: `meeting.attendance.imported`, `meeting.attendance.fetched`, `meeting.account.connected`,
  `meeting.account.disconnected`.

Settings (Coolify, backend): `GOOGLE_MEET_CLIENT_ID`, `GOOGLE_MEET_CLIENT_SECRET`, `MICROSOFT_TEAMS_CLIENT_ID`,
`MICROSOFT_TEAMS_CLIENT_SECRET`, `MICROSOFT_TEAMS_TENANT` (default `organizations`), and optionally
`MEETING_OAUTH_REDIRECT_BASE` when the API's public address is not `BETTER_AUTH_URL`.
