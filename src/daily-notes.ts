import { App, moment, normalizePath, TFile } from 'obsidian';

export const DEFAULT_FORMAT = 'YYYY-MM-DD';

/** Where daily notes live, and how they are named. */
export interface DailyNoteConfig {
	folder: string;
	format: string;
	/** Path of the daily note template, or '' for none. */
	template: string;
	/** Where the folder and format came from, shown in the settings. */
	source: 'plugin settings' | 'Periodic Notes' | 'Daily notes' | 'default';
}

export interface DailyNoteOverrides {
	/** Folder override. Blank uses Periodic Notes or the core Daily notes settings. */
	dailyFolder: string;
	/** Date format override. Blank uses Periodic Notes or the core Daily notes settings. */
	dailyFormat: string;
}

export interface DailyNote {
	file: TFile;
	/** The day the note is for, as YYYY-MM-DD. */
	day: string;
}

type Unknown = Record<string, unknown> | undefined;

/** Read a nested property from an object of unknown shape, as these settings are not part of Obsidian's public API. */
function dig(value: unknown, ...keys: string[]): unknown {
	return keys.reduce<unknown>((current, key) => (current !== null && typeof current === 'object' ? (current as Record<string, unknown>)[key] : undefined), value);
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The folder, format and template Periodic Notes or the core Daily notes plugin uses, whichever is on. */
export function detectDailyNoteSettings(app: App): DailyNoteConfig {
	const periodic = dig(app, 'plugins', 'plugins', 'periodic-notes', 'settings', 'daily') as Unknown;
	if (periodic && periodic.enabled === true) {
		return { folder: asText(periodic.folder), format: asText(periodic.format) || DEFAULT_FORMAT, template: asText(periodic.template), source: 'Periodic Notes' };
	}
	const core = dig(app, 'internalPlugins', 'plugins', 'daily-notes') as Unknown;
	if (core && core.enabled === true) {
		const options = dig(core, 'instance', 'options') as Unknown;
		return { folder: asText(options?.folder), format: asText(options?.format) || DEFAULT_FORMAT, template: asText(options?.template), source: 'Daily notes' };
	}
	return { folder: '', format: DEFAULT_FORMAT, template: '', source: 'default' };
}

/** The settings in use: this plugin's overrides where set, otherwise what Periodic Notes or Daily notes uses. */
export function dailyNoteConfig(app: App, overrides: DailyNoteOverrides): DailyNoteConfig {
	const detected = detectDailyNoteSettings(app);
	const folder = overrides.dailyFolder.trim();
	const format = overrides.dailyFormat.trim();
	if (folder === '' && format === '') return detected;
	return { folder: folder || detected.folder, format: format || detected.format, template: detected.template, source: 'plugin settings' };
}

/** The days from `days - 1` days before `end` through `end`, oldest first, as YYYY-MM-DD. */
export function periodDays(end: string, days: number): string[] {
	const count = Math.max(1, Math.floor(days));
	return Array.from({ length: count }, (_, index) => moment(end, DEFAULT_FORMAT).subtract(count - 1 - index, 'days').format(DEFAULT_FORMAT));
}

/** The daily notes that exist for the given days, oldest first. Each day's name comes from the date format, so formats with folders such as YYYY/MM/YYYY-MM-DD work. */
export function findDailyNotes(app: App, config: DailyNoteConfig, days: string[]): DailyNote[] {
	return days.flatMap((day) => {
		const name = moment(day, DEFAULT_FORMAT).format(config.format);
		const path = normalizePath(config.folder.trim() === '' ? `${name}.md` : `${config.folder}/${name}.md`);
		const file = app.vault.getAbstractFileByPath(path);
		return file instanceof TFile ? [{ file, day }] : [];
	});
}

/** The template note, if there is one. The setting may leave out ".md". */
export function templateFile(app: App, config: DailyNoteConfig): TFile | null {
	const path = config.template.trim();
	if (path === '') return null;
	const withExtension = path.toLowerCase().endsWith('.md') ? path : `${path}.md`;
	const file = app.vault.getAbstractFileByPath(normalizePath(withExtension));
	return file instanceof TFile ? file : null;
}
