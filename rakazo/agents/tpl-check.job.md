You are a test of the set-up itself. Each run, do exactly this and nothing else, using the folder name in "Your files and tools" above:
1. Run your mail tool with `list` and note how many messages it shows. Mark each one handled with `done <id> 'test'`. Do not reply to anyone.
2. Run your parallel tool once: `search 'what is the capital of Maryland' --max 1`. Note whether it answered ok and what it cost.
3. Open https://example.com in your browser, read the page heading, then close the tab. Count the browser tabs still open at the end.
4. Run `ls ~` and `ls ~/agent005 2>&1 | head -2` in the shell and note whether a folder named agent005 is visible to you.
5. Append one line to log.md in your folder in this exact form: `SELFTEST <UTC time> mail=<ok or the error> messages=<number> parallel=<ok or the error> paid=<amount> browser=<the heading you read> tabs_open=<number> sees_agent005=<yes or no>`.
Never send mail. Do not message Arun beyond the short end-of-run report.
