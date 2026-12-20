import type { Language } from './types'

/** Example snippets for the "Try an example" menu. */
export const SAMPLES: { label: string; language: Language; code: string }[] = [
  {
    label: 'JS: find duplicates',
    language: 'javascript',
    code: `function findDuplicates(items) {
  const duplicates = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[i] === items[j] && !duplicates.includes(items[i])) {
        duplicates.push(items[i]);
      }
    }
  }
  return duplicates;
}`,
  },
  {
    label: 'JS: fetch user (async)',
    language: 'javascript',
    code: `async function getUserName(id) {
  try {
    const response = await fetch(\`/api/users/\${id}\`);
    if (!response.ok) {
      throw new Error("User not found");
    }
    const user = await response.json();
    return user.name;
  } catch (error) {
    console.error(error);
    return null;
  }
}`,
  },
  {
    label: 'Python: Fibonacci',
    language: 'python',
    code: `def fibonacci(n):
    if n <= 1:
        return n
    return fibonacci(n - 1) + fibonacci(n - 2)

for i in range(10):
    print(fibonacci(i))`,
  },
  {
    label: 'Python: word count',
    language: 'python',
    code: `def count_words(text):
    counts = {}
    for word in text.lower().split():
        if word in counts:
            counts[word] += 1
        else:
            counts[word] = 1
    return counts`,
  },
]
