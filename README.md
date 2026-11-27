# Daily Note Rollup

Daily notes are where things get captured, and also where they get lost: a task you meant to do tomorrow, a question you wrote down and never came back to. Once the day ends, they sink under the next day's note. This plugin reads your recent daily notes and gathers every unchecked task and open question into one review note, each linked back to the note and line it came from. Your daily notes are never changed.

It pairs well with plugins that put things into daily notes, such as Smart Daily Capture and Quick Timestamp: they fill the day, and the rollup helps you deal with what piles up.

## Features

- **Unfinished tasks:** every `- [ ]` task, in any list style and inside quotes or callouts. Done (`[x]`), cancelled (`[-]`) and moved (`[>]`) tasks are left out.
- **Open questions:** lines that end in a question mark, lines with a question tag (`#question` by default, nested tags like `#question/work` too), and question callouts (`> [!question]`, `> [!faq]`, `> [!help]`), whose title and text become one question. Headings are never collected.
- **Template prompts left out:** questions your daily note template adds every day, such as "What went well?", are skipped.
- **Links back to the source:** each item links to its daily note, at the line's block ID if it already has one, or else at the nearest heading, with the line number in the link text. Links follow your "Use [[Wikilinks]]" setting.
- **Repeats shown once:** a task copied forward from day to day is listed once, at its latest day, with links to the earlier days it appeared on.
- **Skips what an earlier rollup carried:** run a rollup mid-week and again on Sunday, and the second one leaves out what the first already listed. You can turn this off, or forget the carried items, in the settings.
- **Weekly reminder (optional):** on the day you pick, a notice offers to create the rollup.
- **Uses your daily notes settings:** the folder, date format and template come from Periodic Notes or the core Daily notes plugin, whichever is on. Date formats with folders, such as `YYYY/MM/YYYY-MM-DD`, work. You can override the folder and format in the settings.

Skipped: frontmatter, code blocks and `%% comments %%`.

## Usage

Run **Daily Note Rollup: Create rollup of recent daily notes** from the command palette, or click the checklist icon in the ribbon. The review note is written to the `Reviews` folder as `Rollup 2026-11-27` (the last day of the period) and opened.

A rollup looks like this:

```markdown
## Unfinished tasks (2)

- [ ] Call the printer ([[2026-11-25#Work|2026-11-25, line 12]])
- [ ] Renew passport ([[2026-11-26|2026-11-26, line 3]]; also in [[2026-11-24]], [[2026-11-25]])

## Open questions (1)

- Should I raise prices? ([[2026-11-25#^prices|2026-11-25, line 14]])
```

Ticking a task in the review note does not tick it in the daily note. Follow the link to finish it there.

## Settings

- **Daily notes folder** and **Date format:** leave blank to use Periodic Notes or the core Daily notes plugin. The settings show which folder and format are in use now.
- **Days to include:** the rollup covers today and the days before it, this many in all. Default 7.
- **Unchecked tasks**, **Lines ending in a question mark**, **Question tags** and **Question callouts:** what to collect.
- **Skip questions from the template:** leave out question lines that are in your daily note template.
- **Folder:** where review notes go. An existing review note is never overwritten; a second rollup on the same day is numbered, such as `Rollup 2026-11-27 2`.
- **Open the note after creating it.**
- **Skip items already carried:** leave out items an earlier rollup included. An item counts as the same when its daily note and text match. The plugin remembers carried items for 180 days; **Forget carried items** clears the list.
- **Weekly reminder:** off, or the weekday the reminder shows on. It shows once that day, when Obsidian is open.

## Privacy

Everything runs locally. The plugin makes no network requests.

## Installation

### Manual

Copy `main.js`, `manifest.json` and `styles.css` into `<your vault>/.obsidian/plugins/daily-note-rollup/`, then enable the plugin in Settings → Community plugins.

### Development

```bash
npm install
npm test        # unit tests for parsing, finding daily notes, the review note, repeats, carried items and the reminder
npm run lint    # ESLint with eslint-plugin-obsidianmd
npm run build   # type-check and build main.js
```

## Releases

Publishing a GitHub release tagged with the version in `manifest.json` (for example `1.0.0`) runs the Release workflow. It lints, tests and builds the plugin, attests build provenance for `main.js`, and attaches `main.js`, `manifest.json` and `styles.css` to the release. A draft release gets no files until it is published.

## Support

If this plugin saves you time, you can [sponsor me on GitHub](https://github.com/sponsors/bzucker4).

## License

0BSD
