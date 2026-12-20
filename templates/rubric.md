# Parity review

Choose the same state and preconditions for each client. Document allowed differences.
Keep missing evidence separate from product defects. Edit this JSON block to match your product.

```json
{
  "adaptations": [
    {
      "id": "chrome",
      "description": "Use the native materials, typography, focus indicators and navigation surfaces of each platform."
    },
    {
      "id": "system-controls",
      "description": "Native controls and pickers may differ in appearance when the catalog, state and behavior match."
    },
    {
      "id": "conventions",
      "description": "Respect local conventions for gestures, keyboard shortcuts, confirmation order and navigation."
    },
    {
      "id": "documented-limits",
      "description": "Record a platform restriction and its fallback against the affected state and rule."
    }
  ],
  "redLines": [
    {
      "id": "business-icon",
      "description": "Preserve the meaning of each domain-specific pictogram."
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
