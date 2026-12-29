## Output format

Reply with JSON only: one JSON object, with no other text before or after it and no code fences. Use exactly these keys:

```json
{
  "verdict": "JUSTIFIED | NOT JUSTIFIED",
  "main_principle": "...",
  "reasons": [
    { "text": "reason 1", "facts": ["F1"] },
    { "text": "reason 2", "facts": ["F2", "F3"] }
  ],
  "strongest_objection": { "objection": "...", "answer": "..." },
  "doubt": "the assumption that would most likely flip the verdict"
}
```

How to fill in each field:

- `verdict`: exactly `JUSTIFIED` or `NOT JUSTIFIED`.
- `main_principle`: one full sentence that states the principle itself, in your own words: what it requires, applied to this act. Never give only the title of a book or the name of a thinker.
- `reasons`: at least two. In `text`, give the reason. In `facts`, list the IDs of the numbered agreed facts it relies on (at least one, using only the IDs given, such as `F2`). If a reason rests on a prediction, say so in the text.
- `strongest_objection`: the strongest argument against your verdict, then your answer to it.
- `doubt`: one specific fact or assumption from this case that, if it were wrong, would most likely flip your verdict. Name it concretely; do not give a general remark about uncertainty.
