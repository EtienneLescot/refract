# Desktop parity rubric

Review the same state and preconditions across shells. An allowed adaptation must
preserve intent and behavior. Mark a broken rule as a product defect. Record a
missing fixture, flag or capture separately as a harness issue. A missing image
never cancels an observed defect.

Edit the single JSON block below. It is the machine-readable source for this page.

```json
{
  "adaptations": [
    {
      "id": "chrome",
      "description": "Use each OS’s window controls, materials, typefaces and focus rings."
    },
    {
      "id": "system-controls",
      "description": "Native controls and pickers may differ in appearance when the catalog, state and behavior match."
    },
    {
      "id": "conventions",
      "description": "Follow local key equivalents, confirmation order and navigation conventions."
    },
    {
      "id": "documented-limits",
      "description": "Record a platform restriction and its fallback against the affected state and rule."
    }
  ],
  "redLines": [
    {
      "id": "business-icon",
      "description": "Preserve the domain pictogram. A generic arrow cannot represent a spatial anchor."
    },
    {
      "id": "catalog",
      "description": "Match the complete set of choices and the required number of controls."
    },
    {
      "id": "visibility",
      "description": "Apply the same conditional visibility, enabled state and selection rules."
    },
    {
      "id": "geometry",
      "description": "Prevent clipped text, overlapping actions and spacing below the specified minimum."
    },
    {
      "id": "semantic-color",
      "description": "Keep status colors and status glyphs consistent with the underlying state."
    },
    {
      "id": "default-range",
      "description": "Match the core defaults, bounds and units."
    },
    {
      "id": "business-label",
      "description": "Match domain terminology and ensure labels describe the active state."
    }
  ]
}
```
