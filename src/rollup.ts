import { App, moment, normalizePath, TFile } from 'obsidian';
import { DailyNote, DailyNoteConfig, DEFAULT_FORMAT, findDailyNotes, periodDays, templateFile } from './daily-notes';
import { FoundItem, ItemKind, normalizeText, parseNote, ParseOptions, splitList } from './parse';

export interface RollupOptions {
	/** How many days the rollup covers, ending on its end day. */
	days: number;
	collectTasks: boolean;
	questionMarks: boolean;
	/** Comma-separated tags that mark a question. */
	questionTags: string;
	/** Comma-separated callout types whose contents are a question. */
	calloutTypes: string;
	/** Leave out question lines that are in the daily note template, such as journaling prompts. */
	skipTemplateQuestions: boolean;
	/** Folder the review note is written to. */
	targetFolder: string;
	/** Leave out items an earlier rollup already carried. */
	skipCarried: boolean;
}

/** Items earlier rollups carried: key from {@link carriedKey} to the end day of the rollup that carried it. */
export type CarriedLedger = Record<string, string>;

/** Ledger entries older than this many days are dropped. */
export const LEDGER_KEEP_DAYS = 180;

export interface Occurrence extends FoundItem {
	file: TFile;
	day: string;
	key: string;
}

/** One item in the review note. The same text in several daily notes is one entry, shown at its latest note. */
export interface RollupEntry {
	kind: ItemKind;
	latest: Occurrence;
	/** Older occurrences of the same text, oldest first. */
	earlier: Occurrence[];
}

export interface RollupResult {
	start: string;
	end: string;
	notes: DailyNote[];
	entries: RollupEntry[];
	/** Occurrences left out because an earlier rollup carried them. */
	skipped: number;
}

/** The ledger key for an item: its note, kind and text. Line numbers are left out because they shift as a note is edited. */
export function carriedKey(path: string, kind: ItemKind, text: string): string {
	return `${path}\n${kind}\n${normalizeText(text)}`;
}

function parseOptions(options: RollupOptions, ignoreQuestions: Set<string>): ParseOptions {
	return {
		collectTasks: options.collectTasks,
		questionMarks: options.questionMarks,
		questionTags: splitList(options.questionTags),
		calloutTypes: splitList(options.calloutTypes),
		ignoreQuestions,
	};
}

/** The questions written in the daily note template, normalized, so prompts that appear every day are not collected. */
async function templateQuestions(app: App, config: DailyNoteConfig, options: RollupOptions): Promise<Set<string>> {
	const template = templateFile(app, config);
	if (!options.skipTemplateQuestions || template === null) return new Set();
	const items = parseNote(await app.vault.cachedRead(template), parseOptions(options, new Set()));
	return new Set(items.filter((item) => item.kind === 'question').map((item) => normalizeText(item.text)));
}

/** Merge occurrences of the same text, keeping the latest as the one shown. Input is oldest first. */
export function mergeRepeats(occurrences: Occurrence[]): RollupEntry[] {
	const byText = occurrences.reduce((entries, occurrence) => {
		const id = `${occurrence.kind}\n${normalizeText(occurrence.text)}`;
		const existing = entries.get(id);
		if (existing) {
			existing.earlier.push(existing.latest);
			existing.latest = occurrence;
		} else {
			entries.set(id, { kind: occurrence.kind, latest: occurrence, earlier: [] });
		}
		return entries;
	}, new Map<string, RollupEntry>());
	return [...byText.values()].sort((a, b) => a.latest.day.localeCompare(b.latest.day) || a.latest.line - b.latest.line);
}

/** Read the daily notes in the period ending on `end` (YYYY-MM-DD) and collect their open items. Nothing is written. */
export async function collectRollup(app: App, config: DailyNoteConfig, options: RollupOptions, end: string, ledger: CarriedLedger): Promise<RollupResult> {
	const days = periodDays(end, options.days);
	const notes = findDailyNotes(app, config, days);
	const parse = parseOptions(options, await templateQuestions(app, config, options));

	const perNote = await Promise.all(
		notes.map(async (note) =>
			parseNote(await app.vault.cachedRead(note.file), parse).map(
				(item): Occurrence => ({ ...item, file: note.file, day: note.day, key: carriedKey(note.file.path, item.kind, item.text) }),
			),
		),
	);
	const occurrences = perNote.flat();
	const fresh = options.skipCarried ? occurrences.filter((occurrence) => !(occurrence.key in ledger)) : occurrences;

	return { start: days[0], end, notes, entries: mergeRepeats(fresh), skipped: occurrences.length - fresh.length };
}

// Characters a heading link can't carry: matches "#", "|", "^", ":", "%", "[" and "]", rejects letters.
// https://regex101.com/?regex=%5B%23%7C%5E%3A%25%5C%5B%5C%5D%5D&testString=Plan%3A%20%5Bwork%5D%20%23a%7Cb
const HEADING_UNSAFE = /[#|^:%[\]]/g;
// Runs of spaces, to tidy a cleaned heading: matches "  ", rejects " ".
// https://regex101.com/?regex=%20%7B2%2C%7D&testString=a%20%20b%20c
const DOUBLE_SPACES = / {2,}/g;

/** The link subpath for an occurrence: its block ID if it has one, else its heading. */
function subpathOf(occurrence: Occurrence): string | undefined {
	if (occurrence.blockId !== null) return `#^${occurrence.blockId}`;
	if (occurrence.heading === null) return undefined;
	const cleaned = occurrence.heading.replace(HEADING_UNSAFE, ' ').replace(DOUBLE_SPACES, ' ').trim();
	return cleaned === '' ? undefined : `#${cleaned}`;
}

function entryLine(app: App, entry: RollupEntry, rollupPath: string): string {
	const { latest } = entry;
	const link = app.fileManager.generateMarkdownLink(latest.file, rollupPath, subpathOf(latest), `${latest.file.basename}, line ${latest.line}`);
	const earlierFiles = [...new Map(entry.earlier.filter((o) => o.file.path !== latest.file.path).map((o) => [o.file.path, o.file])).values()];
	const also = earlierFiles.length === 0 ? '' : `; also in ${earlierFiles.map((file) => app.fileManager.generateMarkdownLink(file, rollupPath)).join(', ')}`;
	const marker = entry.kind === 'task' ? '- [ ] ' : '- ';
	return `${marker}${latest.text} (${link}${also})`;
}

function section(app: App, title: string, entries: RollupEntry[], rollupPath: string): string[] {
	const lines = entries.length === 0 ? ['Nothing open.'] : entries.map((entry) => entryLine(app, entry, rollupPath));
	return [`## ${title} (${entries.length})`, '', ...lines, ''];
}

/** The review note's text. Links follow the vault's link settings. */
export function renderRollup(app: App, result: RollupResult, options: RollupOptions, rollupPath: string): string {
	const tasks = result.entries.filter((entry) => entry.kind === 'task');
	const questions = result.entries.filter((entry) => entry.kind === 'question');
	const wantsQuestions = options.questionMarks || splitList(options.questionTags).length > 0 || splitList(options.calloutTypes).length > 0;
	const skippedNote =
		result.skipped === 0 ? [] : [`${result.skipped} item${result.skipped === 1 ? ' was' : 's were'} left out because an earlier rollup already carried ${result.skipped === 1 ? 'it' : 'them'}.`, ''];
	return [
		'---',
		`rollup-start: ${result.start}`,
		`rollup-end: ${result.end}`,
		'---',
		'',
		`# Rollup: ${result.start} to ${result.end}`,
		'',
		`Open items from ${result.notes.length} daily note${result.notes.length === 1 ? '' : 's'}. Ticking a task here does not change the daily note it came from.`,
		'',
		...skippedNote,
		...(options.collectTasks ? section(app, 'Unfinished tasks', tasks, rollupPath) : []),
		...(wantsQuestions ? section(app, 'Open questions', questions, rollupPath) : []),
	].join('\n');
}

/** Create each missing folder along `folder`. */
export async function ensureFolder(app: App, folder: string): Promise<void> {
	const parts = folder.split('/').filter((part) => part !== '');
	await parts.reduce(async (previous, part) => {
		const parent = await previous;
		const path = parent === '' ? part : `${parent}/${part}`;
		if (app.vault.getAbstractFileByPath(path) === null) await app.vault.createFolder(path);
		return path;
	}, Promise.resolve(''));
}

/** How many numbered names to try for a rollup before giving up. */
const MAX_NUMBERED = 1000;
/** The first numbered name is "Rollup YYYY-MM-DD 2", the unnumbered one being the first. */
const FIRST_NUMBER = 2;

/** "Rollup YYYY-MM-DD.md" in the target folder, numbered if that name is taken, so an earlier review note is never overwritten. */
export function rollupPath(app: App, folder: string, end: string): string {
	const base = normalizePath(folder.trim() === '' ? `Rollup ${end}` : `${folder}/Rollup ${end}`);
	const taken = (path: string) => app.vault.getAbstractFileByPath(path) !== null;
	if (!taken(`${base}.md`)) return `${base}.md`;
	const free = Array.from({ length: MAX_NUMBERED }, (_, index) => `${base} ${index + FIRST_NUMBER}.md`).find((path) => !taken(path));
	if (free === undefined) throw new Error(`Too many rollups named ${base}`);
	return free;
}

/** Record every occurrence the rollup carried, and drop entries older than {@link LEDGER_KEEP_DAYS}. Returns a new ledger. */
export function updateLedger(ledger: CarriedLedger, result: RollupResult): CarriedLedger {
	const cutoff = moment(result.end, DEFAULT_FORMAT).subtract(LEDGER_KEEP_DAYS, 'days').format(DEFAULT_FORMAT);
	const kept = Object.entries(ledger).filter(([, day]) => day >= cutoff);
	const added = result.entries.flatMap((entry) => [entry.latest, ...entry.earlier]).map((occurrence) => [occurrence.key, result.end] as const);
	return Object.fromEntries([...kept, ...added]);
}

/** Write the review note. Returns the new file. */
export async function writeRollup(app: App, result: RollupResult, options: RollupOptions): Promise<TFile> {
	const path = rollupPath(app, options.targetFolder, result.end);
	await ensureFolder(app, path.split('/').slice(0, -1).join('/'));
	return app.vault.create(path, renderRollup(app, result, options, path));
}
