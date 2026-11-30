# The AI Math · Instagram auto-poster

Posts one English carousel a day at **16:00 Morocco time**, from `post-001` to `post-136`.

- `post-NNN/` holds the slide JPEGs and `caption.txt`. Instagram downloads the slides from this repo, so it must stay **public**.
- `posted.json` records what was posted. The bot updates it after each post.
- The keys live only in GitHub Secrets, never in the files.

**Test without posting:** Actions → "Post to Instagram" → Run workflow → mode `test`.
**Post now:** the same, with mode `now`. Leave the post number empty.
**Renew the token (about every 60 days; GitHub opens an issue a week before):** Meta app dashboard → Instagram → API setup with Instagram login → Generate token → update the `IG_TOKEN` secret and the `IG_TOKEN_EXPIRES` variable.
