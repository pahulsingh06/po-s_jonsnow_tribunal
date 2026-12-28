## Output format

Reply with JSON only: one JSON object, with no other text before or after it and no code fences. Use exactly these keys:

```json
{
  "verdict": "JUSTIFIED | NOT JUSTIFIED",
  "main_principle": "...",
  "reasons": ["reason 1", "reason 2"],
  "strongest_objection": { "objection": "...", "answer": "..." },
  "doubt": "the assumption that would most likely flip the verdict"
}
```
