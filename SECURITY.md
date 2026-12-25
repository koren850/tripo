# Reporting a security problem

**Please don't open a public issue for it.** On GitHub, open the **Security** tab of this repository and choose **Report
a vulnerability**. Only the maintainer sees it. Is that button missing? Then open an issue that says nothing about the problem
and only asks for a private contact.

Useful to include: what someone could do with it, the steps, and the version (`version` in `package.json`). Please try
it on your own copy (`npm run demo`) and with invented data, never on someone else's site or trip.

This is a hobby project of one person. Expect a first answer within about a week. There is no reward, but you are named
in the release notes if you like.

Only the newest release gets fixes: `npm run update` brings your copy there. How the app is protected, and what it can't
protect from: [docs/SECURITY.md](docs/SECURITY.md).
