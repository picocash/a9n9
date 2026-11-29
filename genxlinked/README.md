# GenXLinked

Global publication connecting Gen X (born 1965-1980) across countries. Editor: Arun. Every piece is labelled "AI-assisted, edited by Arun".
Plan: https://claude.ai/artifact/WavZ1zRDXKWHQACMfJ56Kf
Home: Ghost on genxlinked.com (VM "genxlinked" on the R640). Substack: one curated post a week, pasted by Arun.

`drafts/` = pilot pieces as Markdown with front matter; they are loaded into Ghost as drafts (never published by Claude or agents).

## IndexNow

`scripts/indexnow.mjs` runs hourly from the .101 host crontab: it reads the public sitemap and submits every new or changed URL to IndexNow (Bing and the engines fed by it; not Google). The ownership key is the 32-hex `.txt` file in the theme root, which Ghost serves at `/<key>.txt`; it is public by design and must stay in the theme. State and log: `~/a9n9/state/gxl-indexnow/`.
