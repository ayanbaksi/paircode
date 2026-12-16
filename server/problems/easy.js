// Easy problems. Each one carries its own reference solutions, which the test suite
// runs against every sample and hidden test to prove the tests are right.

export const quietStreak = {
  id: 'quiet-streak',
  title: 'Quiet Streak',
  difficulty: 'easy',
  minutes: 15,
  tags: ['arrays', 'scanning'],
  summary: 'Find the longest run of sensor readings at or below a noise limit.',
  functionName: { javascript: 'longestQuietStreak', python: 'longest_quiet_streak' },
  statement: `A sound sensor in a reading room logs one reading per minute. The room is *quiet* for a minute when that minute's reading is **at or below** \`limit\`.

Return the length of the longest run of **consecutive** quiet minutes. If no minute is quiet, return \`0\`.

### Example

\`\`\`
readings = [40, 52, 38, 39, 41, 60, 35], limit = 45
\`\`\`

The quiet runs are \`[40]\`, \`[38, 39, 41]\` and \`[35]\`, so the answer is \`3\`.

### Constraints

- \`0 <= readings.length <= 100000\`
- Readings and \`limit\` are whole numbers from 0 to 200.
- Aim for one pass over the readings.`,
  starter: {
    javascript: `/**
 * @param {number[]} readings
 * @param {number} limit
 * @return {number}
 */
function longestQuietStreak(readings, limit) {
  // Your code here
}
`,
    python: `def longest_quiet_streak(readings, limit):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [[40, 52, 38, 39, 41, 60, 35], 45], expected: 3 },
    { args: [[70, 80, 90], 50], expected: 0 },
  ],
  hidden: [
    { args: [[], 10], expected: 0 },
    { args: [[5, 5, 5, 5], 5], expected: 4 },
    { args: [[50, 10, 20, 30, 99, 1, 2, 3, 4, 100], 30], expected: 4 },
    { args: [[31, 30, 29], 30], expected: 2 },
    { args: [[0], 0], expected: 1 },
  ],
  solution: {
    javascript: `function longestQuietStreak(readings, limit) {
  let best = 0;
  let run = 0;
  for (const r of readings) {
    run = r <= limit ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}
`,
    python: `def longest_quiet_streak(readings, limit):
    best = run = 0
    for r in readings:
        run = run + 1 if r <= limit else 0
        best = max(best, run)
    return best
`,
  },
};

export const shelfCodes = {
  id: 'shelf-codes',
  title: 'Shelf Codes',
  difficulty: 'easy',
  minutes: 20,
  tags: ['sorting', 'strings'],
  summary: 'Sort library shelf codes by their letters, then by their number as a number.',
  functionName: { javascript: 'sortShelfCodes', python: 'sort_shelf_codes' },
  statement: `A community library labels its shelves with codes such as \`B12\` or \`gh05\`: one to three letters followed by one to four digits.

Volunteers typed the codes in a mix of upper and lower case. Return the codes sorted the way a person would walk the aisles:

1. By the letter part, alphabetically and **ignoring case** (\`G\` comes before \`GH\`).
2. Then by the digits read as a **number**, so \`A3\` comes before \`A10\` and \`A007\` counts as 7.
3. Codes that are still tied keep their original order.

Return the codes exactly as they were written.

### Example

\`\`\`
codes = ["B12", "A3", "B2", "A10"]
result = ["A3", "A10", "B2", "B12"]
\`\`\`

### Constraints

- \`0 <= codes.length <= 10000\`
- Every code matches \`[A-Za-z]{1,3}[0-9]{1,4}\`.`,
  starter: {
    javascript: `/**
 * @param {string[]} codes
 * @return {string[]}
 */
function sortShelfCodes(codes) {
  // Your code here
}
`,
    python: `def sort_shelf_codes(codes):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [['B12', 'A3', 'B2', 'A10']], expected: ['A3', 'A10', 'B2', 'B12'] },
    { args: [['gh5', 'G40', 'gh05', 'c1']], expected: ['c1', 'G40', 'gh5', 'gh05'] },
  ],
  hidden: [
    { args: [[]], expected: [] },
    { args: [['Z1']], expected: ['Z1'] },
    { args: [['A100', 'A20', 'A3', 'A1000']], expected: ['A3', 'A20', 'A100', 'A1000'] },
    { args: [['ab2', 'AA9', 'b1', 'Ab1']], expected: ['AA9', 'Ab1', 'ab2', 'b1'] },
    { args: [['X09', 'x9', 'X10']], expected: ['X09', 'x9', 'X10'] },
  ],
  solution: {
    javascript: `function sortShelfCodes(codes) {
  const key = (code) => {
    const [, letters, digits] = /^([A-Za-z]+)(\\d+)$/.exec(code);
    return { letters: letters.toUpperCase(), n: Number(digits) };
  };
  return codes
    .map((code, i) => ({ code, i, ...key(code) }))
    .sort((a, b) => (a.letters < b.letters ? -1 : a.letters > b.letters ? 1 : a.n - b.n || a.i - b.i))
    .map((x) => x.code);
}
`,
    python: `import re

def sort_shelf_codes(codes):
    def key(code):
        letters, digits = re.fullmatch(r"([A-Za-z]+)(\\d+)", code).groups()
        return (letters.upper(), int(digits))
    return sorted(codes, key=key)
`,
  },
};

export const returningVisitor = {
  id: 'returning-visitor',
  title: 'Returning Visitor',
  difficulty: 'easy',
  minutes: 10,
  tags: ['hashing'],
  summary: 'Find the first arrival in a door log that has been seen before.',
  functionName: { javascript: 'firstReturningVisitor', python: 'first_returning_visitor' },
  statement: `A museum's door log lists the pass ID of each visitor in the order they walked in.

Return the **index** of the first entry whose pass ID already appeared earlier in the log. If nobody came back, return \`-1\`.

IDs are case-sensitive: \`"A"\` and \`"a"\` are different passes.

### Example

\`\`\`
ids = ["ana", "raj", "li", "raj", "ana"]
\`\`\`

\`"raj"\` at index 3 is the first repeat (the second \`"ana"\` comes later), so the answer is \`3\`.

### Constraints

- \`0 <= ids.length <= 100000\`
- Try to beat O(n²).`,
  starter: {
    javascript: `/**
 * @param {string[]} ids
 * @return {number}
 */
function firstReturningVisitor(ids) {
  // Your code here
}
`,
    python: `def first_returning_visitor(ids):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [['ana', 'raj', 'li', 'raj', 'ana']], expected: 3 },
    { args: [['u1', 'u2', 'u3']], expected: -1 },
  ],
  hidden: [
    { args: [[]], expected: -1 },
    { args: [['x', 'x']], expected: 1 },
    { args: [['a', 'b', 'c', 'd', 'e', 'a']], expected: 5 },
    { args: [['k', 'm', 'm', 'k']], expected: 2 },
    { args: [['A', 'a', 'B', 'b']], expected: -1 },
  ],
  solution: {
    javascript: `function firstReturningVisitor(ids) {
  const seen = new Set();
  for (let i = 0; i < ids.length; i++) {
    if (seen.has(ids[i])) return i;
    seen.add(ids[i]);
  }
  return -1;
}
`,
    python: `def first_returning_visitor(ids):
    seen = set()
    for i, pass_id in enumerate(ids):
        if pass_id in seen:
            return i
        seen.add(pass_id)
    return -1
`,
  },
};
