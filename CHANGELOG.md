# Changelog

## 0.41.1 — 2026-12-18

- The back-and-forth exchanges in comments are easier to see: the left edge is a stronger purple, and "⇄ name" is darker and bold. On comments already read they had been close to invisible.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.41.0 — 2026-12-18

- In a story's comments, when someone answers a reply to their own comment, the line shows "⇄ name" with the person they are going back and forth with. Every comment in such an exchange has a pale lavender left edge, so a long exchange shows as a chain stepping inward. The poster's blue edge and the orange new edge take precedence.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.40.0 — 2026-12-18

- In a story's comments, the poster's comments have a blue left edge and a small blue OP tag after the name. If the comment is also new, the orange edge shows and the tag still marks it as the OP.
- Your own comments (by the HN username set on the Replies page) have a small green "you" tag.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.39.4 — 2026-12-18

- On a story page, the Reply on HN button is spaced from Save by the same gap as Save from Done. It had been pulled against Save.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.39.3 — 2026-12-18

- On a story page, the Reply on HN button is the same height and color as Done and Save, and sits level with them.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.39.2 — 2026-12-17

- Saved no longer shows a Read later button on its rows.
- Every tag on a Saved row is the same orange, whether you added it or it was suggested.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.39.1 — 2026-12-17

- With "Only new comments" on, pressing [+] on a collapsed comment opens that comment alone: its replies appear collapsed, each with its own [+]. It used to open the whole branch under it.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.39.0 — 2026-12-17

- With "Only new comments" on, every comment that has nothing new in it or under it starts collapsed to its name line, the same as pressing [–]. Press [+] to open one with everything under it. They used to be grouped into "+ N older comments" lines.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.38.0 — 2026-12-17

- Saved has a To review list. Everything you save waits there with the categories suggested for it, and its tag button is amber. Press the check to accept the categories as they are, or open the tag button to remove or add some and press Accept (or Enter); the next item opens by itself. On the keyboard, e accepts.
- Accepted categories are yours: they are listed in the side column of Saved and can be edited any time. The separate Topics list there is gone, and Uncategorized is replaced by To review.
- Items you had already tagged yourself start out reviewed.
- Data change: adds a `reviewed` table. 0.37 still runs on the same data.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build` and `pm2 restart hn-reader`).

## 0.37.1 — 2026-12-17

- In a narrow window and in the two-pane list, the count of new comments sits on the same line as the comment count, for example "847 comments (8 new)".

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.37.0 — 2026-12-17

- In the story lists, each sparkline sits in front of its number and ends in a dot, so the line leads into the current points or comment count. The numbers are a shade darker than the words.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.36.0 — 2026-12-17

- Top opens in about 16 ms instead of 95, Saved in 16 instead of 87 and Read later in 35 instead of 111, and lists no longer fail with "Out of Memory" when several load at once. They stay fast with several times today's comments, a year of history or a very large Saved list.
- A save no longer waits seconds when it lands while the database is folding in new HN data.
- A tab that stops reading live updates (a sleeping phone) is disconnected instead of filling the server's memory. It reconnects by itself.
- Saves, opened stories and "Mark all as seen" are stored per person, ready for accounts.
- Data change: the first start rebuilds the `saved` and `opened` tables and fills in each comment's story id (about 10 s, once). 0.35.0 and older cannot record opened stories against the new tables; going back means restoring a copy of `data/` from before the update.

Deploy target: local pm2 app `hn-reader` on port 9001 (`pm2 restart hn-reader`, no build).

## 0.35.0 — 2026-12-17

- Keyboard shortcuts: j/k to move through stories or comments, o to open, s to save, l for Read later, e for Done, r to reply on HN, c to collapse, g then a letter to change lists, / to search Saved. Press ? or the ? in the bottom right corner for the full list.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.34.1 — 2026-12-17

- The tag panel and other small actions no longer wait in line while a list loads. Database reads ran one at a time; they now run on four connections.
- `bun run bench` times the main lists and the tag panel, alone and during a page load.

Deploy target: local pm2 app `hn-reader` on port 9001 (`pm2 restart hn-reader`).

## 0.34.0 — 2026-12-17

- The server logs every request that takes over 300 ms, with how long it waited for the database, how long its queries ran and how loaded the machine was. `bun run slow` prints the summary.

Deploy target: local pm2 app `hn-reader` on port 9001 (`pm2 restart hn-reader`).

## 0.33.0 — 2026-12-17

- The karma number beside a name is colored by level: grey under 31 (can't flag yet), green 31 to 500 (can flag), blue 501 to 5k (can downvote), purple 5k to 25k, magenta above 25k. The card on a name says which level it is.
- Reply and save on a comment are icons, shown only on the comment under the mouse. A saved comment keeps its bookmark showing. On a touch screen they always show.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.32.1 — 2026-12-17

- Reply and save on a comment are small text in its name line, instead of two buttons under every comment.
- The summary button says "Summarize".

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.32.0 — 2026-12-17

- Saving a story or comment only saves it. The tag panel no longer opens by itself, and the tag button is gone from the feeds and Read later.
- Organizing happens in Saved: a new "Uncategorized" entry at the top of the side column lists what you saved and haven't tagged, and the tag button beside each row opens the panel. The story page keeps its Tags button.
- Clicking Saved under a comment removes it from Saved.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build` and `pm2 restart hn-reader`).

## 0.31.1 — 2026-12-17

- Removed the "Done and save" button from Read later and the story page. To keep a story, Save it and then press Done.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.31.0 — 2026-12-17

- Saved is now a library. A column beside the list shows a search box, your own tags and the automatic topics, each with a count; click one to narrow the list. Search finds words in titles, sites, authors, comment text, tags, notes and summaries.
- Saving a story opens a small panel: add your own tags (with completion and suggestions from tags you used on similar items), click an automatic topic to keep it as your own tag or × to hide it, and write a note. The tag button beside a saved item opens it again. Your tags show in orange ahead of the grey topics on every list.
- Comments can be saved (Save under a comment). They appear in Saved with their text and the story they belong to.
- Anything you save gets its topics within seconds while "Tag new stories" is on, inside the same daily spending limit.
- Read later has "Done and save" beside Done.
- A saved item keeps a copy of its title, link, author and text, so it still shows if Hacker News removes it.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build` and `pm2 restart hn-reader`). The restart adds three tables and some columns to the saved table in `data/hn.duckdb`.

## 0.30.0 — 2026-12-17

- New Replies page (speech bubble in the header). Enter your Hacker News username once, no password, and it lists replies to your posts and comments, newest first, with a badge for new ones.
- A "Reply on HN" button under every comment, next to Save on a story, and on each reply in the Replies page. It opens the right place on Hacker News in a new tab.

Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build` and `pm2 restart hn-reader`).

## 0.29.2 — 2026-12-17
- The age colors are halfway between their first and their softened version.
  Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.29.1 — 2026-12-17
- The age colors are softer.
  Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.29.0 — 2026-12-17
- The age of a story or comment is tinted: green under 3 hours, amber under 12 hours, blue under 2 days, gray after that.
  Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.28.1 — 2026-12-17
- Read story titles and read comments are a little darker, so they are easier to read.
  Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.28.0 — 2026-12-17
- The line between the list and the story in Read later drags. The width is remembered; double-click resets it.
  Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.27.4 — 2026-12-17
- A link to a Hacker News story, comment, member or list opens in the reader, also with cmd-click.
  The link text is unchanged.
  Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.27.3 — 2026-12-17
- The browser tab shows an orange HN icon.
  Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.27.2 — 2026-12-17
- A story page has its buttons in one row under the title: Save, and Done while the story is on Read later.
  The Read later button is gone from the story page.
- "Mark seen" appears once, at the end of the list, instead of after every page.
  Deploy target: local pm2 app `hn-reader` on port 9001 (`bun run build`, no restart).

## 0.27.1 — 2026-12-16
- A summary you ask for is no longer blocked by the daily cap. The cap applies only to the automatic
  Read later summaries, and is raised from 50 to 1,000 a day.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.27.0 — 2026-12-16
- YouTube videos are summarized from their transcript (Firecrawl, 1 credit a video). A video that is
  private or has no transcript falls back to a search on the title, and the line under the summary says why.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.26.1 — 2026-12-16
- When Diffbot or Firecrawl is rate limited, the line under the summary says so.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.26.0 — 2026-12-16
- An article that does not open from this Mac is now asked of Diffbot and Firecrawl like any other,
  including pages your content filter blocks and sites that do not answer here. Before this they
  were skipped.
- Tweets are summarized from the post itself, and Reddit posts from a public archive of the post or
  from the article it links to.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.25.0 — 2026-12-16
- The header no longer changes as you scroll. It stays on one line, and the Sort and Show bar stays
  stuck under it, tighter to the header with more space before the stories.
- Read later and Saved are grouped apart from the HN lists, with their clock and bookmark icons. In a
  narrower window the HN lists fold into a menu, then Saved becomes an icon.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build`; no restart).

## 0.24.1 — 2026-12-16
- Medium posts are summarized from Diffbot straight away (Medium refuses Claude). When Diffbot gets
  only the top of a post, Firecrawl is asked for the rest, except for member-only posts.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.24.0 — 2026-12-16
- Under each summary you see where it came from: the article read by Claude, the article text from
  Diffbot or Firecrawl, or only a web search on the title, with what was tried along the way (for
  example, that your filter blocks the page). Existing summaries are filled in.
- Regenerate runs the same order as a new summary: Claude opens the page, then Diffbot, then
  Firecrawl. (Since 0.21.1 it had started with Diffbot.) If it comes back with less than the summary
  you already have, the existing summary is kept.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`;
  the source of older summaries was filled in once, during this release).

## 0.23.0 — 2026-12-16
- The karma shown for a story is now its discussion karma: the karma of the person behind each
  comment, averaged over the comments, so someone who writes five comments counts five times. Hover
  it for the average per person and the combined karma that was shown before.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.22.1 — 2026-12-16
- Fixed: the "(3 new)" comment count no longer breaks across two lines, and Read later keeps its place
  when you switch to another list and back.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build`).

## 0.22.0 — 2026-12-16
- Read later opens in two panes: your list on the left, and the story you click on the right with its
  summary and comments. Done takes it off the list and moves on to the next one. On a narrow window
  it stays a single list.
- On every list, points and comments sit in a column of their own, so the numbers and sparklines line
  up down the page.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build`).

## 0.21.1 — 2026-12-16
- "Regenerate" on a summary that says the article couldn't be read asks Diffbot first (then Firecrawl,
  then Claude's own fetch).
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.21.0 — 2026-12-16
- When Claude can't open an article, the reader gets the text from Diffbot, or from Firecrawl if
  Diffbot can't read it either, and summarizes that. The line under the summary says which one was
  used. A link is only sent to them after it has opened from this Mac without hitting the content
  filter, and Firecrawl is never asked for articles from sites that sell them (FT, WSJ, NYT and
  others; the list is in `server/backup-read.js`).
- Diffbot needs its token in `~/.config/hn-reader/diffbot-token`. Firecrawl works without a key.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.20.0 — 2026-12-16
- Clicking anywhere on a story's row opens its discussion (Cmd-click for a new tab). The title still
  opens the article.
- "Mark seen" is a small button that stays in the same place in the header while you scroll, and there
  is another after every page of 30 stories. That one takes you back to the top.
- The up and down arrows in the header are removed.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build`).

## 0.19.2 — 2026-12-14
- Fixed: the summarizer could not open any article whose link starts with "www.".
- When an article still cannot be read, its summary now says so on its first line: either "from a
  search on the title, this looks like the story", or that the search didn't find it. It no longer
  fills the gap with related topics.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.19.1 — 2026-12-14
- Fixed: with several reader tabs open (six in Chrome), further pages and clicks hung. All tabs now
  share one live-update connection.
- "Browsers connected" in the status panel now counts each browser once, however many tabs it has.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build`; close reader tabs
  that were open before).

## 0.19.0 — 2026-12-14
- Save and Read later: a bookmark and a clock on every story (and on its page). Each has its own list
  in the header.
- Read later: a story you add gets its article summarized by Claude, shown under its title. It stays
  until you press Done; "Clear all" empties the list, and removals can be undone.
- Following is removed for now: the Following list and the Follow buttons are gone. Who was followed
  is still stored.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.18.0 — 2026-12-14
- Scrolling a list moves Sort and Show into the header. The list links, Sort and Show each shrink to
  the current choice; hover or click one for the others.
- Muting is removed for now: the Muted page and the Mute buttons are gone, and muted sites and members
  show in the lists again. What was muted is still stored.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.17.0 — 2026-12-09
- Topic tags are round chips. Clicking one narrows the current list (Top, New, Best, Following and so
  on) to stories with that topic, keeps the sort order, and shows a "Topic" bar with a clear button.
  On a story page a chip opens the Top list for that topic. The address carries the topic (?tag=linux).
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.16.1 — 2026-12-09
- The reply backfill stops for good once the database file reaches 3 GB (set another limit with the
  environment variable HN_FILL_MAX_GB). The status circle shows when it stopped for that reason.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.16.0 — 2026-12-09
- Replies that HN lists under stored comments but the reader never stored (about 2.35 million) are fetched
  in the background, newest threads first, at the lowest priority. They appear on story pages as they
  arrive and add nothing to the change feed or the "new" counts. Progress is in the status circle.
- A member's full profile (join date, submissions) is fetched when their name is shown and none is
  stored, and again after a month. Before, only the karma number was fetched for most names.
- Stories in Top get topic tags (1 to 3 of 162 topics) and up to 4 names, made every ten minutes by
  Claude Haiku through the `claude` command, about $0.07 per 1,000 stories (API-equivalent; it runs on
  this computer's Claude login). Tags show under titles and on the story page ("Topic tags" in the gear
  menu). "Tag new stories" in the same menu is the off switch; a $1 daily cap and a $0.03 per-call alarm
  switch it off by themselves. Progress and cost: the status circle and /api/tagging.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.15.0 — 2026-12-09
- Every stored link now records where it points: `domain` (github.com) and `site`, the name Hacker
  News shows beside the title (github.com/username). Existing items are filled in on the first start,
  which takes a few seconds longer. Nothing on screen changes; the followed-sites list uses the column.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.14.0 — 2026-12-08
- Replies that were stored but never appeared on the story page now show. The reader re-reads the item
  above a reply when it does not list it, and repairs the existing ones on start.
- Items imported from the older copy are read from Hacker News once more, in the background (a couple
  of hours; it carries on after a restart). Comments no longer carry their story's title and link.
- Karma numbers moved into the users table; the separate karma table is gone. The upgrade runs by itself.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.13.1 — 2026-12-08
- The number beside a story is its rank in the list you are in (Top, New, Best and so on), also when
  the list is sorted by points, comments or age, or narrowed by "Show" or mutes.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build`).

## 0.13.0 — 2026-12-08
- "Seen" is more accurate: in Top, Best, Ask and Show a story is dimmed by "Mark all as seen" only if
  it was in that list then. Opening a story's page marks it seen, and its new comments are counted
  from your last visit. The arrows also stop at stories with new comments.
- Story lists have a "Show" choice: All, New stories, Anything new. The Min points box is gone.
- Member names carry their karma, like "antirez (32k)", with more on hover ("Karma by names" in the
  gear menu switches it off).
- "on HN" and "reply on HN" links; HN links inside comments stay in the reader and other links open
  in a new tab.
- Fixes: the header no longer covers the page number at mid widths, switches show a focus outline,
  comment buttons are labelled and shortened comments open from the keyboard, "1 point" wording,
  tab titles name the page.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.12.2 — 2026-12-08
- The reader answers only this computer: other devices on the network can no longer open it
  (set `HN_HOST` to change), and web pages that disguise themselves as it are turned away.
- Summaries: Claude may fetch from the article's own website only, links to this computer or the home
  network are refused, and there is a spending cap per summary, per queue and per day.
- Replies under flagged comments show again, under a "[flagged]" line, and are counted.
- Edits and deletions made while the reader was off or offline are picked up when it returns.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.12.1 — 2026-12-07
- Restarting the reader while it is still catching up no longer skips new stories and comments. A new
  item that keeps failing to download is retried every minute instead of being dropped.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.12.0 — 2026-12-07
- Story lists show the commenters' combined karma after the comment count. People not yet known are
  looked up in the background; a "+" marks a total still filling in. "Comment karma" in the gear menu
  switches it off.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.11.1 — 2026-12-07
- Comment karma uses the user records the reader already holds, so fewer people are looked up on
  Hacker News again.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.11.0 — 2026-12-07
- Story pages show "comment karma": the combined karma of everyone who commented, each person counted
  once, with the number of people. A "+" means some are still being looked up.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.10.0 — 2026-12-07
- Story lists show a small line next to the points (orange) and the comment count (teal): growth from
  posting until now (left out when too little of that time was recorded). Switch them off with "Sparklines" in the gear menu.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.9.0 — 2026-12-07
- Up and down arrows in the header jump to the previous or next new story or comment on the page.
- Story pages have an "Only new comments" switch: older threads fold into one line, and older comments
  leading to a new one are shortened (click to read). The choice is remembered.
- Header controls are white and bold on the orange.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build`).

## 0.8.1 — 2026-12-07
- Article summaries no longer load the machine owner's personal Claude Code setup (instructions,
  hooks, skills, plugins): the summarizer now runs `claude` with `--safe-mode`.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `pm2 restart hn-reader`).

## 0.8.0 — 2026-12-07
- "Mark all as seen" button in the header, with a 10-second Undo. Stories and comments posted before
  the mark are dimmed; newer comments get an orange bar. Older stories show how many comments are new,
  for example "318 comments (15 new)". The mark is stored on the server.
- The status indicator is a green or red circle. A ring around it fills until the next Hacker News
  update is due (about every 31 seconds). Hover it for the state and details.
- Live updates, Size by points and Trend colors moved into a gear menu.
- Page markers in the endless scroll are a plain large number.
- "mute user" / "mute site" links are gone from story rows. Mute a user from their page, or a user or
  site from a story page.
- Narrow screens: the list links sit on their own row.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.7.1 — 2026-12-02
- History chart: points and comments now share one panel, with points on the left axis and comments on
  the right (axis labels in the line's color). The comments axis is stretched so the two lines do not
  sit on top of each other.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build`).

## 0.7.0 — 2026-12-01
- Endless scroll replaces the Previous/More buttons on every story list. Each page is a block with a
  "Page N" label to the left of the numbers that stays at the top of the screen until the next page
  reaches it. Opening a story and pressing Back returns to the same place with the same pages loaded.
  Sorting, min points, mutes and live updates apply to everything loaded; an old `?page=3` address
  now opens at the top.
- History chart: a Comments panel (comment count over time) and, for stories with more than about
  12 hours of history, a fixed 12-hour window you can drag sideways (or swipe, or use the Earlier / Later /
  Latest buttons) to look back. A bar under the chart shows where the window sits. No zoom.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.6.0 — 2026-12-01
- Min points: a number box in the "Sort:" row hides stories below that many points on every list except
  Jobs. It is remembered in the browser; the page count and position numbers follow the filtered list
  (hover a position number for the story's real rank).
- Mute list: hide a user's or a site's stories from every list. Mute from the "mute user" / "mute site"
  links that appear when hovering a story, from the Mute buttons on user and story pages, or on the new
  Muted page (header link). Muting wins over following. Comments and user pages are not affected.
- Comments show how long after their parent (or the story, for top-level comments) they were posted,
  for example "3 hours ago · 1m 45s after". Hover for the wording.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.5.0 — 2026-12-01
- Following: follow HN users and websites. A "Following" tab lists every stored story from them, newest
  first, with the reason ("via following pg" or "via site github.com") and updates live as new stories
  arrive. Follow or unfollow from the Following tab (type a username, a domain or a URL), from a user
  page, or from a story page (author and site). Following a user also loads their recent submissions.
  A followed domain includes its subdomains. Changing follows works only from the computer running the reader.
- Sorting: every story list (Top, New, Best, Ask, Show, Jobs, Following) can be sorted by points,
  comments, newest or oldest from a "Sort:" row, kept in the page address (`?sort=points`) so it can be
  bookmarked and survives paging. Feed lists sort their whole 500 stories, not just the visible page; the
  tooltip on the position number shows the story's real rank. While a points or comments sort is open and
  Live updates is on, the list re-sorts as numbers change. User pages sort their recent stories the same
  way and show comment counts; removed stories no longer appear there.
- Rank history is no longer stored for New and Jobs, where position only reflects age. Their old
  snapshots were deleted.
  Deploy target: local pm2 app `hn-reader` on port 9001 (needs `bun run build` and `pm2 restart hn-reader`).

## 0.4.0 — 2026-11-30
- "Live updates" switch in the header, on by default and remembered per browser: stories move to their
  new rank with a flash. Off: the page stays put and shows an "Updates available" button.
- "Summarize with Claude" on story pages: the server runs the `claude` command with web access only,
  stores the summary in `hn.duckdb` (table `summaries`) and shows it with time and cost. Started only
  from this computer. Deploy target: local pm2 app `hn-reader` on port 9001.

## 0.3.0 — 2026-11-30
- Storage moved from SQLite to DuckDB (`data/hn.duckdb`, `data/history.duckdb`). Same pages and API.
  Deploy target: local pm2 app `hn-reader` on port 9001.
- Item history and ranking history are queried in SQL; rank history uses integer lists.
- Only one process can open the DuckDB files, so ad-hoc `duckdb` CLI sessions need the server stopped.
- The old SQLite files (`data/hn.sqlite`, `data/history.sqlite`) and the old code (`.backup-sqlite/`) are
  kept as a rollback and are not read any more. `scripts/migrate-sqlite-to-duckdb.js` copies them over.

## 0.2.0 — 2026-11-30
- Always-on server (pm2, port 9001): live sync from Hacker News into SQLite, change history, ranking
  snapshots, instant pages, live indicator, score and ranking updates in the browser.
- One-off import of the old hn-sync DuckDB sample (691k items, 43k users).

## 0.1.0 — 2026-11-23
- First reader: Vue pages reading straight from the Hacker News API.
