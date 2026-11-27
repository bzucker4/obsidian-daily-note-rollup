import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, parseNote, ParseOptions, splitList } from '../src/parse';

const OPTIONS: ParseOptions = {
	collectTasks: true,
	questionMarks: true,
	questionTags: ['question'],
	calloutTypes: ['question', 'faq', 'help'],
	ignoreQuestions: new Set(),
};

const texts = (source: string, options: ParseOptions = OPTIONS) => parseNote(source, options).map((item) => `${item.kind}:${item.line}:${item.text}`);

test('collects only unchecked tasks, in any list style and inside quotes', () => {
	const note = ['- [ ] call the printer', '- [x] done', '* [-] cancelled', '1. [ ] numbered', '  + [>] moved', '> - [ ] quoted', '- [ ]', '-[ ] not a task'].join('\n');
	assert.deepEqual(texts(note), ['task:1:call the printer', 'task:4:numbered', 'task:6:quoted']);
});

test('collects questions by question mark, tag and callout, and skips headings', () => {
	const note = [
		'## What went well?',
		'- Should I raise prices?',
		'Plain statement.',
		'Follow up with Sam #question',
		'Nested tag #question/work',
		'Not a tag a#question',
		'Bold ending **why?**',
		'> [!question] Which printer',
		'> fits the budget?',
		'After the callout.',
	].join('\n');
	assert.deepEqual(texts(note), [
		'question:2:Should I raise prices?',
		'question:4:Follow up with Sam #question',
		'question:5:Nested tag #question/work',
		'question:7:Bold ending **why?**',
		'question:8:Which printer fits the budget?',
	]);
});

test('a question callout is one item, even when its lines end in question marks', () => {
	const note = ['> [!faq]- Two questions?', '> Why?', '> When?'].join('\n');
	assert.deepEqual(texts(note), ['question:1:Two questions? Why? When?']);
});

test('a task inside a question callout stays a task', () => {
	const note = ['> [!question] Which venue?', '> - [ ] call both venues', '> - [x] done one', '> Budget is tight.'].join('\n');
	assert.deepEqual(texts(note), ['task:2:call both venues', 'question:1:Which venue? Budget is tight.']);
});

test('other callouts are read line by line', () => {
	const note = ['> [!note] Meeting', '> - [ ] send notes', '> Who owns this?'].join('\n');
	assert.deepEqual(texts(note), ['task:2:send notes', 'question:3:Who owns this?']);
});

test('skips frontmatter, code blocks and comments', () => {
	const note = [
		'---',
		'title: why?',
		'---',
		'```js',
		'- [ ] not a task',
		'const q = a ? b : c?',
		'```',
		'~~~~',
		'what?',
		'~~~~',
		'%%',
		'- [ ] hidden task',
		'%%',
		'Visible? %%hidden?%%',
		'- [ ] real task',
	].join('\n');
	assert.deepEqual(texts(note), ['question:14:Visible?', 'task:15:real task']);
});

test('records the nearest heading and an existing block ID, and strips the block ID from the text', () => {
	const [first, second] = parseNote(['# Day', '## Work', '- [ ] ship it ^ship-1', '### Later', 'Ask Sam? ^ask'].join('\n'), OPTIONS);
	assert.deepEqual(
		{ text: first.text, heading: first.heading, blockId: first.blockId },
		{ text: 'ship it', heading: 'Work', blockId: 'ship-1' },
	);
	assert.deepEqual({ text: second.text, heading: second.heading, blockId: second.blockId }, { text: 'Ask Sam?', heading: 'Later', blockId: 'ask' });
});

test('settings turn each kind off', () => {
	const note = ['- [ ] task', 'why?', 'tagged #question', '> [!question] callout'].join('\n');
	assert.deepEqual(texts(note, { ...OPTIONS, collectTasks: false, questionMarks: false, questionTags: [], calloutTypes: [] }), []);
	assert.deepEqual(texts(note, { ...OPTIONS, questionMarks: false }), ['task:1:task', 'question:3:tagged #question', 'question:4:callout']);
});

test('ignored questions, such as template prompts, are left out', () => {
	const ignore = new Set([normalizeText('- What went  WELL?')]);
	assert.deepEqual(texts('What went well?\nWhat went badly?', { ...OPTIONS, ignoreQuestions: ignore }), ['question:2:What went badly?']);
});

test('line numbers count Windows line breaks correctly', () => {
	assert.deepEqual(texts('a\r\nb\r\n- [ ] c'), ['task:3:c']);
});

test('splitList trims, lowercases and drops a leading #', () => {
	assert.deepEqual(splitList(' #Question, faq ,, HELP'), ['question', 'faq', 'help']);
	assert.deepEqual(splitList(''), []);
});
