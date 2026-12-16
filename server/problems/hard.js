// Hard problems.

export const buildOrder = {
  id: 'build-order',
  title: 'Build Order',
  difficulty: 'hard',
  minutes: 40,
  tags: ['graphs', 'topological sort', 'heaps'],
  summary: 'Order CI jobs so every job runs after its prerequisites, smallest name first.',
  functionName: { javascript: 'buildOrder', python: 'build_order' },
  statement: `A CI pipeline has named jobs. \`deps\` lists pairs \`[before, after]\`: job \`after\` can only start once job \`before\` has finished.

Return an order to run **every** job so each one comes after all of its prerequisites. Whenever several jobs are ready at the same time, run the one whose name is **alphabetically smallest** first, so the answer is unique.

If the dependencies contain a cycle, no order exists: return an empty list.

### Example

\`\`\`
tasks = ["api", "db", "ui", "auth"]
deps  = [["db", "api"], ["auth", "api"], ["api", "ui"]]
result = ["auth", "db", "api", "ui"]
\`\`\`

\`auth\` and \`db\` are ready at the start; \`auth\` is smaller, so it goes first.

### Constraints

- \`0 <= tasks.length <= 10000\`, names are unique lowercase strings
- \`deps\` only mentions jobs from \`tasks\` and may repeat a pair
- A simple sort of the ready list each step is O(n² log n). Can you do better?`,
  starter: {
    javascript: `/**
 * @param {string[]} tasks
 * @param {string[][]} deps
 * @return {string[]}
 */
function buildOrder(tasks, deps) {
  // Your code here
}
`,
    python: `def build_order(tasks, deps):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [['api', 'db', 'ui', 'auth'], [['db', 'api'], ['auth', 'api'], ['api', 'ui']]], expected: ['auth', 'db', 'api', 'ui'] },
    { args: [['a', 'b'], [['a', 'b'], ['b', 'a']]], expected: [] },
  ],
  hidden: [
    { args: [[], []], expected: [] },
    { args: [['z', 'y', 'x'], []], expected: ['x', 'y', 'z'] },
    {
      args: [['lint', 'test', 'build', 'deploy', 'docs'], [['lint', 'build'], ['test', 'build'], ['build', 'deploy'], ['docs', 'deploy']]],
      expected: ['docs', 'lint', 'test', 'build', 'deploy'],
    },
    { args: [['c', 'b', 'a'], [['c', 'a']]], expected: ['b', 'c', 'a'] },
    { args: [['m', 'n', 'o'], [['m', 'n'], ['n', 'o'], ['o', 'n']]], expected: [] },
    { args: [['p', 'q'], [['p', 'q'], ['p', 'q']]], expected: ['p', 'q'] },
  ],
  solution: {
    javascript: `function buildOrder(tasks, deps) {
  const waitingOn = new Map(tasks.map((t) => [t, 0]));
  const unlocks = new Map(tasks.map((t) => [t, []]));
  for (const [before, after] of deps) {
    unlocks.get(before).push(after);
    waitingOn.set(after, waitingOn.get(after) + 1);
  }
  // A small binary min-heap of ready job names.
  const heap = [];
  const push = (x) => {
    heap.push(x);
    for (let i = heap.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (heap[p] <= heap[i]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l] < heap[m]) m = l;
        if (r < heap.length && heap[r] < heap[m]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (const [t, n] of waitingOn) if (n === 0) push(t);
  const order = [];
  while (heap.length) {
    const job = pop();
    order.push(job);
    for (const next of unlocks.get(job)) {
      waitingOn.set(next, waitingOn.get(next) - 1);
      if (waitingOn.get(next) === 0) push(next);
    }
  }
  return order.length === tasks.length ? order : [];
}
`,
    python: `import heapq

def build_order(tasks, deps):
    waiting_on = {t: 0 for t in tasks}
    unlocks = {t: [] for t in tasks}
    for before, after in deps:
        unlocks[before].append(after)
        waiting_on[after] += 1
    ready = [t for t, n in waiting_on.items() if n == 0]
    heapq.heapify(ready)
    order = []
    while ready:
        job = heapq.heappop(ready)
        order.append(job)
        for nxt in unlocks[job]:
            waiting_on[nxt] -= 1
            if waiting_on[nxt] == 0:
                heapq.heappush(ready, nxt)
    return order if len(order) == len(tasks) else []
`,
  },
};

export const closestWord = {
  id: 'closest-word',
  title: 'Closest Word',
  difficulty: 'hard',
  minutes: 40,
  tags: ['dynamic programming', 'strings'],
  summary: 'Suggest the dictionary word with the smallest edit distance.',
  functionName: { javascript: 'closestWord', python: 'closest_word' },
  statement: `You are building the "did you mean" hint for a search box.

The **edit distance** between two words is the fewest single-character insertions, deletions and substitutions that turn one into the other. For example \`kitchen\` becomes \`kitten\` in 2 edits (drop the \`c\`, change \`h\` to \`t\`).

Return the word in \`dictionary\` with the smallest edit distance to \`word\`. Break ties by returning the alphabetically smallest of the tied words. Return \`""\` for an empty dictionary.

### Example

\`\`\`
word = "kitchen", dictionary = ["kitten", "chicken", "mitten"]
result = "kitten"
\`\`\`

### Constraints

- Words are lowercase, up to 30 letters
- \`0 <= dictionary.length <= 2000\`
- Explain the time and space cost of your distance function.`,
  starter: {
    javascript: `/**
 * @param {string} word
 * @param {string[]} dictionary
 * @return {string}
 */
function closestWord(word, dictionary) {
  // Your code here
}
`,
    python: `def closest_word(word, dictionary):
    # Your code here
    pass
`,
  },
  samples: [
    { args: ['kitchen', ['kitten', 'chicken', 'mitten']], expected: 'kitten' },
    { args: ['cat', ['bat', 'cot', 'cut']], expected: 'bat' },
  ],
  hidden: [
    { args: ['anything', []], expected: '' },
    { args: ['', ['ab', 'a', 'abc']], expected: 'a' },
    { args: ['sunday', ['saturday', 'monday']], expected: 'monday' },
    { args: ['flaw', ['lawn', 'flown']], expected: 'flown' },
    { args: ['same', ['same', 'sane']], expected: 'same' },
    { args: ['abcdef', ['azced', 'abcdxyz']], expected: 'abcdxyz' },
  ],
  solution: {
    javascript: `function closestWord(word, dictionary) {
  const distance = (a, b) => {
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      for (let j = 1; j <= b.length; j++) {
        row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = row;
    }
    return prev[b.length];
  };
  let best = '';
  let bestDistance = Infinity;
  for (const candidate of dictionary) {
    const d = distance(word, candidate);
    if (d < bestDistance || (d === bestDistance && candidate < best)) {
      best = candidate;
      bestDistance = d;
    }
  }
  return best;
}
`,
    python: `def closest_word(word, dictionary):
    def distance(a, b):
        prev = list(range(len(b) + 1))
        for i in range(1, len(a) + 1):
            row = [i]
            for j in range(1, len(b) + 1):
                row.append(min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1])))
            prev = row
        return prev[len(b)]
    if not dictionary:
        return ""
    return min(dictionary, key=lambda w: (distance(word, w), w))
`,
  },
};
