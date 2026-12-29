## Output format

Reply with JSON only: one JSON object, with no other text before or after it and no code fences. Use exactly these keys:

```json
{
  "position": "one sentence: justified or not, and why",
  "argument": ["point 1", "point 2", "point 3"],
  "strongest_point_against": { "objection": "...", "answer": "..." },
  "doubt": "one unclear fact or what-if that could change the outcome",
  "closing": "at most 120 words; aim for about 100"
}
```

The `closing` has a hard limit of 120 words. A closing of 121 words or more is rejected, and your whole reply fails. Aim for about 100 words, and keep it to one short paragraph.
