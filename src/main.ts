import { moment, Notice, Plugin } from 'obsidian';
import { dailyNoteConfig, DEFAULT_FORMAT } from './daily-notes';
import { isReminderDue } from './reminder';
import { collectRollup, updateLedger, writeRollup } from './rollup';
import { DailyNoteRollupSettings, DailyNoteRollupSettingTab, DEFAULT_SETTINGS } from './settings';

/** How long a result notice stays up, in milliseconds. */
const RESULT_NOTICE_MS = 8000;
/** How often to check whether the weekly reminder is due, in milliseconds (30 minutes). */
const REMINDER_CHECK_MS = 1_800_000;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default class DailyNoteRollupPlugin extends Plugin {
	settings: DailyNoteRollupSettings = DEFAULT_SETTINGS;
	private reminder: Notice | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();

		this.addCommand({
			id: 'create-rollup',
			name: 'Create rollup of recent daily notes',
			callback: () => void this.createRollup(),
		});

		this.addRibbonIcon('list-checks', 'Create daily note rollup', () => void this.createRollup());
		this.addSettingTab(new DailyNoteRollupSettingTab(this.app, this));

		this.app.workspace.onLayoutReady(() => this.checkReminder());
		this.registerInterval(window.setInterval(() => this.checkReminder(), REMINDER_CHECK_MS));
	}

	onunload(): void {
		this.reminder?.hide();
	}

	async loadSettings(): Promise<void> {
		const saved = (await this.loadData()) as Partial<DailyNoteRollupSettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...saved, carried: { ...(saved?.carried ?? {}) } };
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/** Show the weekly reminder if it is due, once a day. */
	checkReminder(): void {
		const now = moment();
		if (!isReminderDue(now, this.settings.reminderDay, this.settings.lastReminder)) return;
		this.settings.lastReminder = now.format(DEFAULT_FORMAT);
		void this.saveSettings();

		const message = createFragment((fragment) => {
			fragment.createDiv({ text: `Time for your weekly review: collect the open items from the last ${plural(this.settings.days, 'day')} of daily notes?` });
			const buttons = fragment.createDiv({ cls: 'daily-note-rollup-reminder-buttons' });
			buttons.createEl('button', { text: 'Create rollup', cls: 'mod-cta' }).addEventListener('click', () => {
				this.reminder?.hide();
				void this.createRollup();
			});
			buttons.createEl('button', { text: 'Not now' }).addEventListener('click', () => this.reminder?.hide());
		});
		this.reminder?.hide();
		this.reminder = new Notice(message, 0);
	}

	async createRollup(): Promise<void> {
		const config = dailyNoteConfig(this.app, this.settings);
		const end = moment().format(DEFAULT_FORMAT);
		try {
			const result = await collectRollup(this.app, config, this.settings, end, this.settings.carried);

			if (result.notes.length === 0) {
				const where = config.folder === '' ? 'the vault root' : `"${config.folder}"`;
				new Notice(`No daily notes from ${result.start} to ${end} in ${where} named like ${config.format}. Check the daily notes folder and date format in the plugin settings.`, RESULT_NOTICE_MS);
				return;
			}
			if (result.entries.length === 0) {
				const skipped = result.skipped === 0 ? '' : ` ${plural(result.skipped, 'item')} were already carried by an earlier rollup.`;
				new Notice(`Nothing open in ${plural(result.notes.length, 'daily note')} from ${result.start} to ${end}.${skipped}`, RESULT_NOTICE_MS);
				return;
			}

			const file = await writeRollup(this.app, result, this.settings);
			this.settings.carried = updateLedger(this.settings.carried, result);
			await this.saveSettings();

			new Notice(`Rollup created: ${plural(result.entries.length, 'open item')} from ${plural(result.notes.length, 'daily note')}.`, RESULT_NOTICE_MS);
			if (this.settings.openAfterCreate) await this.app.workspace.getLeaf(false).openFile(file);
		} catch (error) {
			console.error('Daily Note Rollup: could not create the rollup', error);
			new Notice(`Could not create the rollup: ${error instanceof Error ? error.message : String(error)}`, RESULT_NOTICE_MS);
		}
	}
}
