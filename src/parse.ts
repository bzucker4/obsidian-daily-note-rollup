/** Reading one daily note's text and finding its open items. Pure functions with no Obsidian APIs. */

export type ItemKind = 'task' | 'question';

export interface FoundItem {
	kind: ItemKind;
	/** The item as written, without its list marker, checkbox or block ID. */
	text: string;
	/** 1-based line number in the source note. */
	line: number;
	/** The nearest heading above the item, if any. */
	heading: string | null;
	/** The line's block ID (without "^"), if it already has one. */
	blockId: string | null;
}

export interface ParseOptions {
	collectTasks: boolean;
	/** Count a line that ends in "?" as an open question. */
	questionMarks: boolean;
	/** Tags that mark a line as a question, lowercase and without "#". Nested tags such as #question/work also match. */
	questionTags: string[];
	/** Callout types whose contents are one question, lowercase. */
	calloutTypes: string[];
	/** Normalized question lines to leave out, such as the prompts in the daily note template. */
	ignoreQuestions: Set<string>;
}

// Code fence opener: matches "```js" and "  ~~~~", rejects "``x" and "text ```".
// https://regex101.com/?regex=%5E%5Cs*(%60%7B3%2C%7D%7C~%7B3%2C%7D)&testString=%60%60%60js
const FENCE = /^\s*(`{3,}|~{3,})/;
// ATX heading: matches "## Work" and "### Notes ##", rejects "#tag" and "####### x".
// https://regex101.com/?regex=%5E%23%7B1%2C6%7D%5Cs%2B(.*%3F)(%3F%3A%5Cs%2B%23%2B)%3F%5Cs*%24&testString=%23%23%20Work
const HEADING = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/;
// Callout header inside a blockquote: matches "> [!question] Why?" and ">[!FAQ]- x", rejects "> plain quote".
// https://regex101.com/?regex=%5E%5Cs*(%3F%3A%3E%5Cs*)%2B%5C%5B!(%5B%5E%5C%5D%5D%2B)%5C%5D%5B%2B-%5D%3F%5Cs*(.*)%24&testString=%3E%20%5B!question%5D%20Why%3F
const CALLOUT = /^\s*(?:>\s*)+\[!([^\]]+)\][+-]?\s*(.*)$/;
// Blockquote markers at the start of a line: matches "> " and ">> ", rejects "a > b".
// https://regex101.com/?regex=%5E%5Cs*(%3F%3A%3E%5Cs%3F)%2B&testString=%3E%3E%20text
const QUOTE = /^\s*(?:>\s?)+/;
// Task line: matches "- [ ] call Sam" and "1. [x] done", rejects "- call Sam" and "-[ ] x".
// https://regex101.com/?regex=%5E%5Cs*(%3F%3A%5B-*%2B%5D%7C%5Cd%2B%5B.)%5D)%5Cs%2B%5C%5B(.)%5C%5D(%3F%3A%5Cs%2B(.*))%3F%24&testString=-%20%5B%20%5D%20call%20Sam
const TASK = /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\](?:\s+(.*))?$/;
// List marker: matches "- ", "* " and "12. ", rejects "-x" and "1.5".
// https://regex101.com/?regex=%5E%5Cs*(%3F%3A%5B-*%2B%5D%7C%5Cd%2B%5B.)%5D)%5Cs%2B&testString=12.%20item
const LIST_MARKER = /^\s*(?:[-*+]|\d+[.)])\s+/;
// Block ID at the end of a line: matches " ^abc-1", rejects "x^abc" and "^ab c".
// https://regex101.com/?regex=%5Cs%5C%5E(%5BA-Za-z0-9-%5D%2B)%5Cs*%24&testString=Ask%20Sam%3F%20%5Eabc-1
const BLOCK_ID = /\s\^([A-Za-z0-9-]+)\s*$/;
// Ends in a question mark, allowing closing markup after it: matches "why?", "**why?**" and "(why?)", rejects "why? no".
// https://regex101.com/?regex=%5C%3F%5B*_%60)%22'%E2%80%9D%E2%80%99%5C%5D%5D*%24&testString=**why%3F**
const ENDS_IN_QUESTION = /\?[*_`)"'”’\]]*$/;
// Tags: matches "#question" and "#q/work" after a space or at the start, rejects "a#b" and "##".
// https://regex101.com/?regex=(%3F%3A%5E%7C%5Cs)%23(%5B%5E%5Cs%23%5D%2B)&testString=%23question%20and%20%23q%2Fwork
const TAG = /(?:^|\s)#([^\s#]+)/g;
// Inline comment: matches "%%hidden%%", rejects a lone "%%".
// https://regex101.com/?regex=%25%25.*%3F%25%25&testString=a%20%25%25hidden%25%25%20b
const INLINE_COMMENT = /%%.*?%%/g;
// Runs of whitespace, for normalizing: matches "  " and a tab, rejects "a".
// https://regex101.com/?regex=%5Cs%2B&testString=a%20%20b%09c
const SPACES = /\s+/g;
// Line break, Unix or Windows: matches "\n" and "\r\n", rejects "\r" alone.
// https://regex101.com/?regex=%5Cr%3F%5Cn&testString=a%0D%0Ab%0Ac
const LINE_BREAK = /\r?\n/;
// A leading "#" on a tag setting: matches "#question", rejects "question".
// https://regex101.com/?regex=%5E%23&testString=%23question
const LEADING_HASH = /^#/;
// Comment marker: matches "%%", rejects "%".
// https://regex101.com/?regex=%25%25&testString=a%20%25%25%20b%20%25
const COMMENT_MARK = /%%/g;
/** "%%" marks come in pairs; an odd count on a line opens or closes a hidden block. */
const PAIR = 2;

/** Lowercase, single-spaced text, used to match the same item across notes and runs. */
export function normalizeText(text: string): string {
	return text.replace(LIST_MARKER, '').replace(BLOCK_ID, '').replace(SPACES, ' ').trim().toLowerCase();
}

/** Split a comma-separated setting into lowercase entries, dropping a leading "#". */
export function splitList(value: string): string[] {
	return value
		.split(',')
		.map((entry) => entry.trim().replace(LEADING_HASH, '').toLowerCase())
		.filter((entry) => entry !== '');
}

function hasQuestionTag(text: string, tags: string[]): boolean {
	if (tags.length === 0) return false;
	return [...text.matchAll(TAG)].some((match) => {
		const tag = match[1].toLowerCase();
		return tags.some((wanted) => tag === wanted || tag.startsWith(`${wanted}/`));
	});
}

function splitBlockId(text: string): { text: string; blockId: string | null } {
	const match = BLOCK_ID.exec(text);
	return match ? { text: text.slice(0, match.index).trimEnd(), blockId: match[1] } : { text: text.trimEnd(), blockId: null };
}

interface Callout {
	line: number;
	parts: string[];
	blockId: string | null;
}

interface ParseState {
	fence: string | null;
	inComment: boolean;
	heading: string | null;
	callout: Callout | null;
	items: FoundItem[];
}

/** The state with `item` added, if there is one. */
const withItem = (state: ParseState, item: FoundItem | null): ParseState => (item === null ? state : { ...state, items: [...state.items, item] });

/** The state with the open question callout, if any, turned into one question. */
function closeCallout(state: ParseState): ParseState {
	const { callout } = state;
	if (callout === null) return state;
	const joined = callout.parts.join(' ').replace(SPACES, ' ').trim();
	const item: FoundItem | null = joined === '' ? null : { kind: 'question', text: joined, line: callout.line, heading: state.heading, blockId: callout.blockId };
	return withItem({ ...state, callout: null }, item);
}

/** The unfinished task on a line, or null. Only an empty checkbox is unfinished: "[x]", "[-]" and the like are done, cancelled or moved. */
function taskItem(match: RegExpExecArray, number: number, heading: string | null, options: ParseOptions): FoundItem | null {
	if (!options.collectTasks || match[1] !== ' ') return null;
	const { text, blockId } = splitBlockId(match[2] ?? '');
	return text.trim() === '' ? null : { kind: 'task', text: text.trim(), line: number, heading, blockId };
}

/** A line inside an open question callout: a task stays a task, anything else joins the question. */
function readCalloutLine(state: ParseState, callout: Callout, inner: string, number: number, options: ParseOptions): ParseState {
	const innerTask = TASK.exec(inner);
	if (innerTask) return withItem(state, taskItem(innerTask, number, state.heading, options));
	const { text, blockId } = splitBlockId(inner);
	return { ...state, callout: { ...callout, parts: [...callout.parts, text], blockId: blockId ?? callout.blockId } };
}

/** A line outside code blocks, comments and question callouts. */
function readContentLine(state: ParseState, line: string, number: number, options: ParseOptions): ParseState {
	const fenceMatch = FENCE.exec(line);
	if (fenceMatch) return { ...state, fence: fenceMatch[1] };

	const headingMatch = HEADING.exec(line);
	if (headingMatch) return { ...state, heading: headingMatch[1].trim() || null };

	const calloutMatch = CALLOUT.exec(line);
	if (calloutMatch && options.calloutTypes.includes(calloutMatch[1].trim().toLowerCase())) {
		const { text, blockId } = splitBlockId(calloutMatch[2]);
		return { ...state, callout: { line: number, parts: [text], blockId } };
	}

	const content = line.replace(QUOTE, '');
	const task = TASK.exec(content);
	if (task) return withItem(state, taskItem(task, number, state.heading, options));

	const { text, blockId } = splitBlockId(content.replace(LIST_MARKER, ''));
	const trimmed = text.trim();
	if (trimmed === '') return state;
	const isQuestion = (options.questionMarks && ENDS_IN_QUESTION.test(trimmed)) || hasQuestionTag(trimmed, options.questionTags);
	if (!isQuestion || options.ignoreQuestions.has(normalizeText(trimmed))) return state;
	return withItem(state, { kind: 'question', text: trimmed, line: number, heading: state.heading, blockId });
}

/** Read one line and return the new parse state. `number` is 1-based. */
function readLine(state: ParseState, raw: string, number: number, options: ParseOptions): ParseState {
	if (state.fence !== null) return raw.trim().startsWith(state.fence) ? { ...state, fence: null } : state;

	// Comments: an odd number of "%%" on a line opens or closes a hidden block.
	const oddComment = (raw.match(COMMENT_MARK) ?? []).length % PAIR === 1;
	if (state.inComment) return oddComment ? { ...state, inComment: false } : state;
	const uncommented = raw.replace(INLINE_COMMENT, '');
	const line = oddComment ? uncommented.slice(0, uncommented.indexOf('%%')) : uncommented;
	const current = oddComment ? { ...closeCallout(state), inComment: true } : state;

	if (current.callout !== null && QUOTE.test(line)) return readCalloutLine(current, current.callout, line.replace(QUOTE, ''), number, options);
	return readContentLine(closeCallout(current), line, number, options);
}

/** Find the unchecked tasks and open questions in one note's text. */
export function parseNote(source: string, options: ParseOptions): FoundItem[] {
	const lines = source.split(LINE_BREAK);
	// Frontmatter is metadata, not note content.
	const frontmatterEnd =
		lines[0]?.trim() === '---' ? lines.findIndex((line, index) => index > 0 && (line.trim() === '---' || line.trim() === '...')) : -1;
	const start = frontmatterEnd + 1;

	const initial: ParseState = { fence: null, inComment: false, heading: null, callout: null, items: [] };
	const state = lines.slice(start).reduce((current, line, offset) => readLine(current, line, start + offset + 1, options), initial);
	return closeCallout(state).items;
}
