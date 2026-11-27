import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import { DailyNoteOverrides, dailyNoteConfig, DEFAULT_FORMAT } from './daily-notes';
import { ReminderDay, WEEKDAYS } from './reminder';
import { CarriedLedger, RollupOptions } from './rollup';
import type DailyNoteRollupPlugin from './main';

export interface DailyNoteRollupSettings extends RollupOptions, DailyNoteOverrides {
	openAfterCreate: boolean;
	reminderDay: ReminderDay;
	/** The day the reminder was last shown, as YYYY-MM-DD. */
	lastReminder: string;
	carried: CarriedLedger;
}

/** A week: the rollup covers today and the six days before it. */
const DEFAULT_DAYS = 7;

export const DEFAULT_SETTINGS: DailyNoteRollupSettings = {
	dailyFolder: '',
	dailyFormat: '',
	days: DEFAULT_DAYS,
	collectTasks: true,
	questionMarks: true,
	questionTags: '#question',
	calloutTypes: 'question, faq, help',
	skipTemplateQuestions: true,
	targetFolder: 'Reviews',
	skipCarried: true,
	openAfterCreate: true,
	reminderDay: 'off',
	lastReminder: '',
	carried: {},
};

/** The longest period the setting accepts, in days. */
const MAX_DAYS = 366;

export class DailyNoteRollupSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly plugin: DailyNoteRollupPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const settings = this.plugin.settings;
		const save = () => this.plugin.saveSettings();
		const config = dailyNoteConfig(this.app, settings);

		new Setting(containerEl).setName('Daily notes').setHeading();

		new Setting(containerEl)
			.setName('Daily notes folder')
			.setDesc(`Leave blank to use the folder from Periodic Notes or the core Daily notes plugin. In use now: "${config.folder || '/'}" (from ${config.source}).`)
			.addText((text) =>
				text
					.setPlaceholder('Journal/Daily')
					.setValue(settings.dailyFolder)
					.onChange(async (value) => {
						settings.dailyFolder = value.trim();
						await save();
					}),
			);

		new Setting(containerEl)
			.setName('Date format')
			.setDesc(`Moment.js format of the note names. Leave blank to use Periodic Notes or Daily notes. In use now: ${config.format}.`)
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_FORMAT)
					.setValue(settings.dailyFormat)
					.onChange(async (value) => {
						settings.dailyFormat = value.trim();
						await save();
					}),
			);

		new Setting(containerEl)
			.setName('Days to include')
			.setDesc('The rollup covers today and the days before it, this many in all.')
			.addText((text) =>
				text
					.setPlaceholder(String(DEFAULT_SETTINGS.days))
					.setValue(String(settings.days))
					.onChange(async (value) => {
						const days = Number.parseInt(value, 10);
						if (Number.isFinite(days) && days >= 1 && days <= MAX_DAYS) {
							settings.days = days;
							await save();
						}
					}),
			);

		new Setting(containerEl).setName('What to collect').setHeading();

		new Setting(containerEl)
			.setName('Unchecked tasks')
			.setDesc('Lines like "- [ ] call the printer". Done, cancelled and moved tasks are left out.')
			.addToggle((toggle) =>
				toggle.setValue(settings.collectTasks).onChange(async (value) => {
					settings.collectTasks = value;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName('Lines ending in a question mark')
			.setDesc('Headings are left out.')
			.addToggle((toggle) =>
				toggle.setValue(settings.questionMarks).onChange(async (value) => {
					settings.questionMarks = value;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName('Question tags')
			.setDesc('Comma-separated. A line with one of these tags is an open question. Nested tags such as #question/work count too.')
			.addText((text) =>
				text
					.setPlaceholder('#question')
					.setValue(settings.questionTags)
					.onChange(async (value) => {
						settings.questionTags = value;
						await save();
					}),
			);

		new Setting(containerEl)
			.setName('Question callouts')
			.setDesc('Comma-separated callout types. The title and text of a callout like "> [!question]" become one open question.')
			.addText((text) =>
				text
					.setPlaceholder('question, faq, help')
					.setValue(settings.calloutTypes)
					.onChange(async (value) => {
						settings.calloutTypes = value;
						await save();
					}),
			);

		new Setting(containerEl)
			.setName('Skip questions from the template')
			.setDesc(
				config.template === ''
					? 'Leave out prompts such as "What went well?" that your daily note template adds every day. No template is set in Periodic Notes or Daily notes.'
					: `Leave out prompts such as "What went well?" that your daily note template (${config.template}) adds every day.`,
			)
			.addToggle((toggle) =>
				toggle.setValue(settings.skipTemplateQuestions).onChange(async (value) => {
					settings.skipTemplateQuestions = value;
					await save();
				}),
			);

		new Setting(containerEl).setName('Review note').setHeading();

		new Setting(containerEl)
			.setName('Folder')
			.setDesc('Review notes are named "Rollup" and the last day, for example "Rollup 2026-11-27". An existing note is never overwritten.')
			.addText((text) =>
				text
					.setPlaceholder(DEFAULT_SETTINGS.targetFolder)
					.setValue(settings.targetFolder)
					.onChange(async (value) => {
						settings.targetFolder = value.trim();
						await save();
					}),
			);

		new Setting(containerEl)
			.setName('Open the note after creating it')
			.addToggle((toggle) =>
				toggle.setValue(settings.openAfterCreate).onChange(async (value) => {
					settings.openAfterCreate = value;
					await save();
				}),
			);

		new Setting(containerEl)
			.setName('Skip items already carried')
			.setDesc('Leave out items an earlier rollup already included, so overlapping rollups do not repeat them. An item counts as the same when its note and text match.')
			.addToggle((toggle) =>
				toggle.setValue(settings.skipCarried).onChange(async (value) => {
					settings.skipCarried = value;
					await save();
				}),
			);

		const carriedCount = Object.keys(settings.carried).length;
		new Setting(containerEl)
			.setName('Forget carried items')
			.setDesc(`The plugin remembers ${carriedCount} carried item${carriedCount === 1 ? '' : 's'} from the last 180 days. Forgetting them lets the next rollup include them again.`)
			.addButton((button) =>
				button.setButtonText('Forget').onClick(async () => {
					settings.carried = {};
					await save();
					new Notice('Carried items forgotten.');
					this.display();
				}),
			);

		new Setting(containerEl).setName('Reminder').setHeading();

		new Setting(containerEl)
			.setName('Weekly reminder')
			.setDesc('On this day, a notice offers to create the rollup. It shows once that day, when Obsidian is open.')
			.addDropdown((dropdown) => {
				WEEKDAYS.forEach(({ value, label }) => dropdown.addOption(value, label));
				dropdown.setValue(settings.reminderDay).onChange(async (value) => {
					settings.reminderDay = WEEKDAYS.find((day) => day.value === value)?.value ?? 'off';
					await save();
					this.plugin.checkReminder();
				});
			});
	}
}
