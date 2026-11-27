import { moment } from 'obsidian';
import { DEFAULT_FORMAT } from './daily-notes';

/** Reminder day setting: "off", or a weekday from "0" (Sunday) to "6" (Saturday), as moment numbers them. */
export type ReminderDay = 'off' | '0' | '1' | '2' | '3' | '4' | '5' | '6';

export const WEEKDAYS: ReadonlyArray<{ value: ReminderDay; label: string }> = [
	{ value: 'off', label: 'Off' },
	{ value: '1', label: 'Monday' },
	{ value: '2', label: 'Tuesday' },
	{ value: '3', label: 'Wednesday' },
	{ value: '4', label: 'Thursday' },
	{ value: '5', label: 'Friday' },
	{ value: '6', label: 'Saturday' },
	{ value: '0', label: 'Sunday' },
];

/** Whether to show the reminder now: it is the chosen weekday and the reminder has not been shown today. */
export function isReminderDue(now: moment.Moment, day: ReminderDay, lastShown: string): boolean {
	return day !== 'off' && String(now.day()) === day && lastShown !== now.format(DEFAULT_FORMAT);
}
