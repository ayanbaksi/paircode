// Medium problems.

export const studioBookings = {
  id: 'studio-bookings',
  title: 'Studio Bookings',
  difficulty: 'medium',
  minutes: 25,
  tags: ['intervals', 'sorting'],
  summary: 'Merge overlapping and back-to-back recording-studio bookings into busy blocks.',
  functionName: { javascript: 'mergeBookings', python: 'merge_bookings' },
  statement: `A shared recording studio keeps its bookings as \`[start, end]\` pairs in minutes from opening time. Bookings arrive in no particular order and can overlap.

Return the studio's **busy blocks**: merge every group of bookings that overlap *or touch* (one ends exactly when the next starts) into a single \`[start, end]\`, and return the blocks sorted by start time.

### Example

\`\`\`
bookings = [[60, 90], [0, 30], [20, 45]]
result   = [[0, 45], [60, 90]]
\`\`\`

\`[0, 30]\` and \`[20, 45]\` overlap, so they become \`[0, 45]\`. \`[60, 90]\` stands alone.

### Constraints

- \`0 <= bookings.length <= 10000\`
- \`0 <= start < end <= 1440\`
- Don't assume the input is sorted.`,
  starter: {
    javascript: `/**
 * @param {number[][]} bookings
 * @return {number[][]}
 */
function mergeBookings(bookings) {
  // Your code here
}
`,
    python: `def merge_bookings(bookings):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [[[60, 90], [0, 30], [20, 45]]], expected: [[0, 45], [60, 90]] },
    { args: [[[10, 20], [20, 30], [40, 50]]], expected: [[10, 30], [40, 50]] },
  ],
  hidden: [
    { args: [[]], expected: [] },
    { args: [[[5, 10]]], expected: [[5, 10]] },
    { args: [[[1, 100], [10, 20], [30, 40]]], expected: [[1, 100]] },
    { args: [[[300, 360], [0, 15], [15, 30], [29, 31], [200, 240]]], expected: [[0, 31], [200, 240], [300, 360]] },
    { args: [[[50, 60], [10, 20], [61, 70]]], expected: [[10, 20], [50, 60], [61, 70]] },
  ],
  solution: {
    javascript: `function mergeBookings(bookings) {
  const sorted = bookings.map(([s, e]) => [s, e]).sort((a, b) => a[0] - b[0]);
  const blocks = [];
  for (const [start, end] of sorted) {
    const last = blocks[blocks.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else blocks.push([start, end]);
  }
  return blocks;
}
`,
    python: `def merge_bookings(bookings):
    blocks = []
    for start, end in sorted(bookings):
        if blocks and start <= blocks[-1][1]:
            blocks[-1][1] = max(blocks[-1][1], end)
        else:
            blocks.append([start, end])
    return blocks
`,
  },
};

export const signalTowers = {
  id: 'signal-towers',
  title: 'Signal Towers',
  difficulty: 'medium',
  minutes: 25,
  tags: ['stack', 'arrays'],
  summary: 'For each tower, how far east is the nearest taller one?',
  functionName: { javascript: 'nextTallerDistance', python: 'next_taller_distance' },
  statement: `Radio towers stand in a straight line from west to east. \`heights[i]\` is the height of tower \`i\`.

A tower relays its signal to the nearest tower to its **east** that is **strictly taller**. For every tower, return how many positions away that tower is, or \`0\` if no taller tower stands to its east.

### Example

\`\`\`
heights = [3, 1, 4, 1, 5]
result  = [2, 1, 2, 1, 0]
\`\`\`

Tower 0 (height 3) relays to tower 2 (height 4), two positions away. The last tower has nobody to relay to.

### Constraints

- \`0 <= heights.length <= 100000\`
- An O(n²) scan passes the samples but is too slow for the largest inputs. Can you do it in O(n)?`,
  starter: {
    javascript: `/**
 * @param {number[]} heights
 * @return {number[]}
 */
function nextTallerDistance(heights) {
  // Your code here
}
`,
    python: `def next_taller_distance(heights):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [[3, 1, 4, 1, 5]], expected: [2, 1, 2, 1, 0] },
    { args: [[5, 4, 3]], expected: [0, 0, 0] },
  ],
  hidden: [
    { args: [[]], expected: [] },
    { args: [[7]], expected: [0] },
    { args: [[2, 2, 2, 3]], expected: [3, 2, 1, 0] },
    { args: [[1, 2, 3, 4]], expected: [1, 1, 1, 0] },
    { args: [[6, 1, 2, 1, 7, 3]], expected: [4, 1, 2, 1, 0, 0] },
  ],
  solution: {
    javascript: `function nextTallerDistance(heights) {
  const result = new Array(heights.length).fill(0);
  const waiting = []; // indexes still looking for a taller tower
  for (let i = 0; i < heights.length; i++) {
    while (waiting.length && heights[waiting[waiting.length - 1]] < heights[i]) {
      const j = waiting.pop();
      result[j] = i - j;
    }
    waiting.push(i);
  }
  return result;
}
`,
    python: `def next_taller_distance(heights):
    result = [0] * len(heights)
    waiting = []
    for i, h in enumerate(heights):
        while waiting and heights[waiting[-1]] < h:
            j = waiting.pop()
            result[j] = i - j
        waiting.append(i)
    return result
`,
  },
};

export const ticketBundles = {
  id: 'ticket-bundles',
  title: 'Ticket Bundles',
  difficulty: 'medium',
  minutes: 30,
  tags: ['dynamic programming'],
  summary: 'Buy exactly n festival tickets using the fewest bundles.',
  functionName: { javascript: 'fewestBundles', python: 'fewest_bundles' },
  statement: `A music festival sells tickets only in bundles. \`sizes\` lists the bundle sizes on offer, and each size can be bought any number of times.

Return the **fewest bundles** that add up to **exactly** \`target\` tickets, or \`-1\` if it can't be done. Buying zero tickets takes zero bundles.

### Example

\`\`\`
sizes = [5, 3], target = 11  ->  3
sizes = [4, 6], target = 7   -> -1
\`\`\`

Eleven tickets take three bundles: 5 + 3 + 3. Seven can't be made from 4s and 6s at all. Watch out: always grabbing the biggest bundle first does not always give the fewest.

### Constraints

- \`1 <= sizes.length <= 20\`, every size is from 1 to 500
- \`0 <= target <= 10000\``,
  starter: {
    javascript: `/**
 * @param {number[]} sizes
 * @param {number} target
 * @return {number}
 */
function fewestBundles(sizes, target) {
  // Your code here
}
`,
    python: `def fewest_bundles(sizes, target):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [[5, 3], 11], expected: 3 },
    { args: [[4, 6], 7], expected: -1 },
  ],
  hidden: [
    { args: [[1], 0], expected: 0 },
    { args: [[2, 5, 10], 27], expected: 4 },
    { args: [[7, 3], 1], expected: -1 },
    { args: [[1, 7, 10], 14], expected: 2 },
    { args: [[3], 300], expected: 100 },
    { args: [[25, 10, 1], 30], expected: 3 },
  ],
  solution: {
    javascript: `function fewestBundles(sizes, target) {
  const best = new Array(target + 1).fill(Infinity);
  best[0] = 0;
  for (let t = 1; t <= target; t++) {
    for (const s of sizes) {
      if (s <= t && best[t - s] + 1 < best[t]) best[t] = best[t - s] + 1;
    }
  }
  return best[target] === Infinity ? -1 : best[target];
}
`,
    python: `def fewest_bundles(sizes, target):
    INF = float("inf")
    best = [0] + [INF] * target
    for t in range(1, target + 1):
        for s in sizes:
            if s <= t and best[t - s] + 1 < best[t]:
                best[t] = best[t - s] + 1
    return -1 if best[target] == INF else best[target]
`,
  },
};

export const warehousePath = {
  id: 'warehouse-path',
  title: 'Warehouse Path',
  difficulty: 'medium',
  minutes: 30,
  tags: ['graphs', 'bfs', 'grids'],
  summary: 'Shortest walk for a picking robot through a warehouse floor plan.',
  functionName: { javascript: 'shortestAisle', python: 'shortest_aisle' },
  statement: `A picking robot starts in the top-left cell of a warehouse floor plan and has to reach the bottom-right cell.

The plan is a list of equal-length strings: \`.\` is open floor and \`#\` is a shelf. The robot moves one cell up, down, left or right per step and can't pass through shelves or leave the plan.

Return the **fewest steps** to reach the bottom-right cell, or \`-1\` if it can't get there (including when the start or the goal is a shelf).

### Example

\`\`\`
..#
#..
#..
\`\`\`

The answer is \`4\`: right, down, right, down.

### Constraints

- The plan has 1 to 200 rows and 1 to 200 columns.`,
  starter: {
    javascript: `/**
 * @param {string[]} grid
 * @return {number}
 */
function shortestAisle(grid) {
  // Your code here
}
`,
    python: `def shortest_aisle(grid):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [['..#', '#..', '#..']], expected: 4 },
    { args: [['.#', '#.']], expected: -1 },
  ],
  hidden: [
    { args: [['.']], expected: 0 },
    { args: [['#']], expected: -1 },
    { args: [['....', '###.', '....', '.###', '....']], expected: 13 },
    { args: [['...', '...', '...']], expected: 4 },
    { args: [['..', '.#']], expected: -1 },
  ],
  solution: {
    javascript: `function shortestAisle(grid) {
  const rows = grid.length;
  const cols = grid[0].length;
  if (grid[0][0] === '#' || grid[rows - 1][cols - 1] === '#') return -1;
  const dist = grid.map((row) => new Array(row.length).fill(-1));
  const queue = [[0, 0]];
  dist[0][0] = 0;
  for (let head = 0; head < queue.length; head++) {
    const [r, c] = queue[head];
    if (r === rows - 1 && c === cols - 1) return dist[r][c];
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
      if (grid[nr][nc] === '#' || dist[nr][nc] !== -1) continue;
      dist[nr][nc] = dist[r][c] + 1;
      queue.push([nr, nc]);
    }
  }
  return -1;
}
`,
    python: `from collections import deque

def shortest_aisle(grid):
    rows, cols = len(grid), len(grid[0])
    if grid[0][0] == "#" or grid[-1][-1] == "#":
        return -1
    dist = {(0, 0): 0}
    queue = deque([(0, 0)])
    while queue:
        r, c = queue.popleft()
        if (r, c) == (rows - 1, cols - 1):
            return dist[(r, c)]
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nr, nc = r + dr, c + dc
            if 0 <= nr < rows and 0 <= nc < cols and grid[nr][nc] == "." and (nr, nc) not in dist:
                dist[(nr, nc)] = dist[(r, c)] + 1
                queue.append((nr, nc))
    return -1
`,
  },
};

export const rateLimiter = {
  id: 'rate-limiter',
  title: 'Sliding Rate Limiter',
  difficulty: 'medium',
  minutes: 30,
  tags: ['queues', 'two pointers'],
  summary: 'Decide which API requests a sliding-window limiter lets through.',
  functionName: { javascript: 'acceptedRequests', python: 'accepted_requests' },
  statement: `A small API allows at most \`limit\` accepted requests in any window of \`window\` seconds.

\`times\` lists request arrival times in seconds, in non-decreasing order. Process them in order. A request at time \`t\` is **accepted** if fewer than \`limit\` *accepted* requests arrived in the window \`(t - window, t]\` (after \`t - window\`, up to and including \`t\`). Rejected requests don't count toward later windows.

Return the **indexes** of the accepted requests.

### Example

\`\`\`
times = [1, 2, 3, 4, 5], limit = 2, window = 3
result = [0, 1, 3, 4]
\`\`\`

At \`t = 3\` the window \`(0, 3]\` already holds two accepted requests, so it is rejected. At \`t = 4\` the window is \`(1, 4]\`, which only holds the request at 2.

### Constraints

- \`0 <= times.length <= 100000\`
- \`1 <= limit <= 1000\`, \`1 <= window <= 86400\``,
  starter: {
    javascript: `/**
 * @param {number[]} times
 * @param {number} limit
 * @param {number} window
 * @return {number[]}
 */
function acceptedRequests(times, limit, window) {
  // Your code here
}
`,
    python: `def accepted_requests(times, limit, window):
    # Your code here
    pass
`,
  },
  samples: [
    { args: [[1, 2, 3, 4, 5], 2, 3], expected: [0, 1, 3, 4] },
    { args: [[10, 10, 10, 10], 3, 1], expected: [0, 1, 2] },
  ],
  hidden: [
    { args: [[], 5, 10], expected: [] },
    { args: [[0, 100, 200], 1, 50], expected: [0, 1, 2] },
    { args: [[1, 1, 2, 2, 3, 3], 2, 2], expected: [0, 1, 4, 5] },
    { args: [[5, 6, 7, 8, 9, 10], 1, 2], expected: [0, 2, 4] },
    { args: [[1, 2, 3], 5, 100], expected: [0, 1, 2] },
  ],
  solution: {
    javascript: `function acceptedRequests(times, limit, window) {
  const accepted = [];
  const recent = []; // times of accepted requests, oldest first
  let head = 0;
  times.forEach((t, i) => {
    while (head < recent.length && recent[head] <= t - window) head++;
    if (recent.length - head < limit) {
      recent.push(t);
      accepted.push(i);
    }
  });
  return accepted;
}
`,
    python: `from collections import deque

def accepted_requests(times, limit, window):
    accepted, recent = [], deque()
    for i, t in enumerate(times):
        while recent and recent[0] <= t - window:
            recent.popleft()
        if len(recent) < limit:
            recent.append(t)
            accepted.append(i)
    return accepted
`,
  },
};
