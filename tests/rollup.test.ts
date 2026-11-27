import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeVault } from './setup/fake-vault';
import { dailyNoteConfig, findDailyNotes, periodDays } from '../src/daily-notes';
import { isReminderDue } from '../src/reminder';
import { collectRollup, LEDGER_KEEP_DAYS, RollupOptions, rollupPath, updateLedger, writeRollup } from '../src/rollup';
import { moment } from './setup/obsidian-stub';

/** A week, the default period. */
const WEEK = 7;
const THREE_DAYS = 3;
const TWO_DAYS = 2;

const OPTIONS: RollupOptions = {
	days: WEEK,
	collectTasks: true,
	questionMarks: true,
	questionTags: '#question',
	calloutTypes: 'question, faq, help',
	skipTemplateQuestions: true,
	targetFolder: 'Reviews',
	skipCarried: true,
};
/** No folder or format override, so Periodic Notes or Daily notes decides. */
const NO_OVERRIDES = { dailyFolder: '', dailyFormat: '' };
const END = '2026-11-27';

test('periodDays covers the end day and the days before it, oldest first', () => {
	assert.deepEqual(periodDays(END, THREE_DAYS), ['2026-11-25', '2026-11-26', '2026-11-27']);
	assert.deepEqual(periodDays('2026-03-01', TWO_DAYS), ['2026-02-28', '2026-03-01']);
	assert.deepEqual(periodDays(END, 0), [END], 'at least one day');
});

test('daily note settings come from overrides, then Periodic Notes, then core Daily notes', () => {
	const core = fakeVault({}, { dailyNotes: { folder: 'Daily', format: 'DD-MM-YYYY', template: 'Templates/Day' } });
	assert.deepEqual(dailyNoteConfig(core.app, NO_OVERRIDES), { folder: 'Daily', format: 'DD-MM-YYYY', template: 'Templates/Day', source: 'Daily notes' });

	const both = fakeVault({}, { dailyNotes: { folder: 'Daily' }, periodicDaily: { enabled: true, folder: 'Journal', format: 'YYYY/MM/YYYY-MM-DD' } });
	assert.equal(dailyNoteConfig(both.app, NO_OVERRIDES).source, 'Periodic Notes');
	assert.equal(dailyNoteConfig(both.app, NO_OVERRIDES).folder, 'Journal');

	const periodicOff = fakeVault({}, { dailyNotes: { folder: 'Daily' }, periodicDaily: { enabled: false, folder: 'Journal' } });
	assert.equal(dailyNoteConfig(periodicOff.app, NO_OVERRIDES).folder, 'Daily');

	const overridden = dailyNoteConfig(core.app, { dailyFolder: 'Log', dailyFormat: '' });
	assert.deepEqual({ folder: overridden.folder, format: overridden.format, source: overridden.source }, { folder: 'Log', format: 'DD-MM-YYYY', source: 'plugin settings' });

	const none = fakeVault({});
	assert.deepEqual(dailyNoteConfig(none.app, NO_OVERRIDES), { folder: '', format: 'YYYY-MM-DD', template: '', source: 'default' });
});

test('findDailyNotes uses the date format, including formats with folders', () => {
	const { app } = fakeVault({ 'Journal/2026/11/2026-11-26.md': '', 'Journal/2026/11/2026-11-27.md': '', 'Journal/2026/11/notes.md': '' });
	const config = { folder: 'Journal', format: 'YYYY/MM/YYYY-MM-DD', template: '', source: 'default' as const };
	assert.deepEqual(
		findDailyNotes(app, config, periodDays(END, WEEK)).map((note) => note.file.path),
		['Journal/2026/11/2026-11-26.md', 'Journal/2026/11/2026-11-27.md'],
	);
});

test('collects open items from the period only, links them to their note and line, and leaves the daily notes unchanged', async () => {
	const daily = {
		'Daily/2026-11-20.md': '- [ ] too old',
		'Daily/2026-11-25.md': '## Work\n- [ ] call the printer\n- [x] done\nShould I raise prices? ^prices',
		'Daily/2026-11-27.md': 'Ask Sam about Friday #question',
	};
	const { app, contents } = fakeVault(daily, { dailyNotes: { folder: 'Daily' } });
	const config = dailyNoteConfig(app, NO_OVERRIDES);
	const result = await collectRollup(app, config, OPTIONS, END, {});
	assert.equal(result.start, '2026-11-21');
	assert.deepEqual(result.notes.map((n) => n.day), ['2026-11-25', '2026-11-27']);

	const file = await writeRollup(app, result, OPTIONS);
	assert.equal(file.path, 'Reviews/Rollup 2026-11-27.md');
	const note = contents[file.path];
	assert.ok(note.startsWith('---\nrollup-start: 2026-11-21\nrollup-end: 2026-11-27\n---'));
	assert.ok(note.includes('## Unfinished tasks (1)\n\n- [ ] call the printer ([[Daily/2026-11-25#Work|2026-11-25, line 2]])'));
	assert.ok(note.includes('## Open questions (2)\n\n- Should I raise prices? ([[Daily/2026-11-25#^prices|2026-11-25, line 4]])'));
	assert.ok(note.includes('- Ask Sam about Friday #question ([[Daily/2026-11-27|2026-11-27, line 1]])'));
	assert.ok(!note.includes('too old'));
	Object.entries(daily).forEach(([path, text]) => assert.equal(contents[path], text, `${path} unchanged`));
});

test('the same text on several days is listed once, at its latest day', async () => {
	const { app, contents } = fakeVault(
		{ '2026-11-24.md': '- [ ] renew passport', '2026-11-25.md': '- [ ] Renew  passport', '2026-11-26.md': '- [ ] renew passport\n- [ ] other' },
		{ dailyNotes: {} },
	);
	const result = await collectRollup(app, dailyNoteConfig(app, NO_OVERRIDES), OPTIONS, END, {});
	assert.deepEqual(result.entries.map((e) => e.latest.text), ['renew passport', 'other']);
	const file = await writeRollup(app, result, OPTIONS);
	assert.ok(contents[file.path].includes('- [ ] renew passport ([[2026-11-26|2026-11-26, line 1]]; also in [[2026-11-24]], [[2026-11-25]])'));
});

test('questions from the daily note template are left out unless the setting is off', async () => {
	const vault = {
		'Templates/Daily.md': '## Reflect\n- What went well?\n- [ ] Review inbox',
		'2026-11-27.md': '## Reflect\n- What went well?\n- What is blocking the launch?\n- [ ] Review inbox',
	};
	const { app } = fakeVault(vault, { dailyNotes: { template: 'Templates/Daily' } });
	const config = dailyNoteConfig(app, NO_OVERRIDES);
	const skip = await collectRollup(app, config, OPTIONS, END, {});
	assert.deepEqual(skip.entries.map((e) => e.latest.text), ['What is blocking the launch?', 'Review inbox']);
	const keep = await collectRollup(app, config, { ...OPTIONS, skipTemplateQuestions: false }, END, {});
	assert.deepEqual(keep.entries.map((e) => e.latest.text), ['What went well?', 'What is blocking the launch?', 'Review inbox']);
});

test('items carried by an earlier rollup are skipped next time, and a second rollup never overwrites the first', async () => {
	const { app, contents } = fakeVault({ '2026-11-26.md': '- [ ] one\nwhy?', '2026-11-27.md': '- [ ] two' }, { dailyNotes: {} });
	const config = dailyNoteConfig(app, NO_OVERRIDES);
	const first = await collectRollup(app, config, OPTIONS, END, {});
	const firstFile = await writeRollup(app, first, OPTIONS);
	const ledger = updateLedger({}, first);
	assert.deepEqual(Object.values(ledger), [END, END, END]);

	contents['2026-11-27.md'] = '- [ ] two\n- [ ] three';
	const second = await collectRollup(app, config, OPTIONS, END, ledger);
	assert.deepEqual(second.entries.map((e) => e.latest.text), ['three']);
	assert.equal(second.skipped, first.entries.length);
	const secondFile = await writeRollup(app, second, OPTIONS);
	assert.equal(secondFile.path, 'Reviews/Rollup 2026-11-27 2.md');
	assert.ok(contents[secondFile.path].includes('3 items were left out because an earlier rollup already carried them.'));
	assert.ok(contents[firstFile.path].includes('- [ ] one'), 'first rollup untouched');

	const everything = await collectRollup(app, config, { ...OPTIONS, skipCarried: false }, END, ledger);
	assert.deepEqual(everything.entries.map((e) => e.latest.text), ['one', 'why?', 'two', 'three']);
});

test('the ledger drops entries older than the keep period', () => {
	const cutoff = moment(END, 'YYYY-MM-DD').subtract(LEDGER_KEEP_DAYS, 'days');
	const old = cutoff.clone().subtract(1, 'day').format('YYYY-MM-DD');
	const recent = cutoff.format('YYYY-MM-DD');
	const kept = updateLedger({ a: old, b: recent }, { start: END, end: END, notes: [], entries: [], skipped: 0 });
	assert.deepEqual(kept, { b: recent });
});

test('rollupPath works in the vault root and numbers taken names', () => {
	const { app } = fakeVault({ 'Rollup 2026-11-27.md': '', 'Rollup 2026-11-27 2.md': '' });
	assert.equal(rollupPath(app, '', END), 'Rollup 2026-11-27 3.md');
	assert.equal(rollupPath(app, 'Reviews/Weekly', END), 'Reviews/Weekly/Rollup 2026-11-27.md');
});

test('turned-off kinds are left out of the note', async () => {
	const { app, contents } = fakeVault({ '2026-11-27.md': '- [ ] task\nwhy?' }, { dailyNotes: {} });
	const options = { ...OPTIONS, questionMarks: false, questionTags: '', calloutTypes: '' };
	const result = await collectRollup(app, dailyNoteConfig(app, NO_OVERRIDES), options, END, {});
	const file = await writeRollup(app, result, options);
	assert.ok(!contents[file.path].includes('Open questions'));
	assert.ok(contents[file.path].includes('## Unfinished tasks (1)'));
});

test('the reminder is due once on its weekday', () => {
	const friday = moment('2026-11-27 09:00', 'YYYY-MM-DD HH:mm');
	assert.equal(isReminderDue(friday, '5', ''), true);
	assert.equal(isReminderDue(friday, '5', '2026-11-27'), false, 'already shown today');
	assert.equal(isReminderDue(friday, '5', '2026-11-20'), true, 'shown last week');
	assert.equal(isReminderDue(friday, '0', ''), false, 'other weekday');
	assert.equal(isReminderDue(friday, 'off', ''), false);
});
