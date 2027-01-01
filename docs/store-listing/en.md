# Store listing copy (English)

[日本語](ja.md) / [How to use these files (Japanese)](README.md)

## Summary (132 characters or fewer)

```text
Save and close open tabs, group them by domain automatically, then search and reopen them. Saved data is kept in your browser.
```

The store reads this text from `extensionDescription` in `src/locales/en.json`.
It cannot be edited in the dashboard.

## Detailed description

```text
TABBIN saves and closes your open tabs so you can search for them and reopen them later. Saved tabs are grouped by site domain automatically.

WHEN IT HELPS
- Too many tabs open: save and close them together, then reopen only what you need.
- Ongoing research: sort pages into parent and child categories and find them by keyword.
- Work links spread across sites: keep pages from different sites together in one project.

HOW IT WORKS
1. Click the TABBIN icon in the toolbar. By default, it saves and closes the tabs that share the current site's domain.
2. Your saved tabs appear in a list, grouped by domain.
3. Type part of a title or URL in the search box, then click a result to open it.

You can choose what to save: the current tab, the same domain, the whole window, or all windows. When you save by window, you can review the tabs first.
By default, a tab is deleted from the saved list after you open it. You can change this to keep it.

MORE FEATURES
- Favorites for the URLs you use often
- Automatic deletion after a period you choose (off by default)
- Backup and restore with a JSON file
- Analytics that show trends in your saved tabs
- AI chat through Ollama on your own computer (optional; Ollama must be installed separately)

YOUR DATA
Saved tabs, categories, and settings are kept in your browser. They are not sent to the developer's servers or to advertising services.
Only when you use an AI feature, your questions and saved tab details are sent to Ollama on your computer.
Read the full privacy notes (in Japanese):
https://github.com/haruto-yamada1/TABBIN/blob/main/PRIVACY.md

WHY EACH PERMISSION IS NEEDED
- Tabs: to save titles and URLs and to open saved tabs
- Notifications and alarms: to show save results and check for expired tabs
- Context menus: to save tabs or open the side panel by right-clicking the TABBIN icon
- Side panel (Chrome): to save, search and reopen tabs beside the current page
- Storage: to keep saved tabs and settings in your browser
- Access to localhost: to use Ollama on your computer
- Site access (optional): requested only when you turn on the saved-page mark or saving multiple links from a page

Report a problem or request a feature
https://github.com/haruto-yamada1/TABBIN/issues
```
