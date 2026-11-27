import type { App } from 'obsidian';
import { TFile } from './obsidian-stub';

export interface FakeVaultOptions {
	/** Core Daily notes options, as Obsidian stores them. Leave out to have the core plugin off. */
	dailyNotes?: { folder?: string; format?: string; template?: string };
	/** Periodic Notes daily settings. Leave out to have Periodic Notes not installed. */
	periodicDaily?: { enabled: boolean; folder?: string; format?: string; template?: string };
}

// The ".md" extension at the end of a path: matches "Daily/2026-11-25.md", rejects "notes.md.bak".
// https://regex101.com/?regex=%5C.md%24&testString=Daily%2F2026-11-25.md
const MD_EXTENSION = /\.md$/;

/** A tiny in-memory vault with just the parts of the API the rollup uses. Links are written as wikilinks. */
export function fakeVault(initial: Record<string, string>, options: FakeVaultOptions = {}) {
	const contents: Record<string, string> = { ...initial };
	const files = new Map(Object.keys(contents).map((path) => [path, new TFile(path)]));
	const folders = new Set<string>();

	const app = {
		vault: {
			getAbstractFileByPath: (path: string) => files.get(path) ?? (folders.has(path) ? { path } : null),
			cachedRead: async (file: TFile) => contents[file.path] ?? '',
			create: async (path: string, text: string) => {
				if (files.has(path)) throw new Error(`File already exists: ${path}`);
				const parent = path.split('/').slice(0, -1).join('/');
				if (parent !== '' && !folders.has(parent)) throw new Error(`no folder ${parent}`);
				contents[path] = text;
				const file = new TFile(path);
				files.set(path, file);
				return file;
			},
			createFolder: async (path: string) => {
				folders.add(path);
			},
		},
		fileManager: {
			generateMarkdownLink: (file: TFile, _sourcePath: string, subpath?: string, alias?: string) =>
				`[[${file.path.replace(MD_EXTENSION, '')}${subpath ?? ''}${alias ? `|${alias}` : ''}]]`,
		},
		internalPlugins: {
			plugins: options.dailyNotes ? { 'daily-notes': { enabled: true, instance: { options: options.dailyNotes } } } : {},
		},
		plugins: {
			plugins: options.periodicDaily ? { 'periodic-notes': { settings: { daily: options.periodicDaily } } } : {},
		},
	};
	return { app: app as unknown as App, contents, files, folders };
}
